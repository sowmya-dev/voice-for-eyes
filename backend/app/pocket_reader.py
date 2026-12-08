"""The `vlm` pocket detector (vision-model-pill-count): a vision model on OpenRouter reads the strip pocket by pocket.
Only the prepared photo and a fixed instruction are sent. A count is given only when every check passes."""
import base64
import json
import time

from fastapi.concurrency import run_in_threadpool

from . import strip_prep
from .cloud import OPENROUTER
from .config import env, log
from .metrics import note

# Paid Gemini 3 Flash first, the free models after it (design decision 2). The id ends in -preview: it is a setting, not code.
DEFAULT_MODELS = ["google/gemini-3-flash-preview", "google/gemma-4-31b-it:free", "nvidia/nemotron-3.5-super-vl:free"]
MODEL_SECONDS, DEADLINE_SECONDS = 12.0, 13.0  # the browser waits 15 s
PROMPT = (
    "You count tablets in a medicine blister strip for a blind person. Answer with one JSON object and nothing else, in this form: "
    '{"side": "clear"|"foil"|"none", "strips": int, "grid": ["PPEU", "PPPP"]}. '
    "side is clear when tablets can be seen through the plastic, foil when only the foil back is seen, none when there is no strip. "
    "grid has one string per row of tablet pockets, from the top, and one letter per pocket, from the left: P when a tablet or capsule is inside it, "
    "E when it is torn, pushed in or clearly has nothing inside, U when you are not sure (never guess). Every row has the same number of letters. "
    "Small blank bumps that never held a tablet are not pockets. If only the foil back can be seen, report side foil."
)
LETTERS = {"P": "pill", "E": "empty", "U": "unclear"}
APPROX_MAX_UNSURE = 2  # shortcut: a fixed limit; with more unsure pockets the "at least" would say too little, so no number


def vlm_problem() -> str | None:
    return None if env("OPENROUTER_API_KEY") else "key_not_set"


def vlm_models() -> list[str]:
    return [m.strip() for m in env("POCKET_VLM_MODELS").split(",") if m.strip()] or DEFAULT_MODELS


def find_json(text: str):
    """The first balanced {...} in the reply that is valid JSON: a code block or a lead-in sentence is allowed."""
    start = (text or "").find("{")
    while start != -1:
        depth = 0
        for i in range(start, len(text)):
            depth += (text[i] == "{") - (text[i] == "}")
            if depth == 0:
                try:
                    found = json.loads(text[start: i + 1])
                    if isinstance(found, dict):
                        return found
                except ValueError:
                    pass
                break
        start = text.find("{", start + 1)
    return None


def from_grid(a: dict | None) -> dict | None:
    """The short answer form (one string of P, E, U letters per row) read into the pocket list the checks work on.
    A letter outside P, E, U becomes a status no check accepts (bad_answer); a short row leaves rows x columns unmet (inconsistent)."""
    if not isinstance(a, dict) or "grid" not in a:
        return a
    grid = a["grid"]
    if not isinstance(grid, list) or not all(isinstance(r, str) for r in grid):
        return {**a, "pockets": None}
    return {**{k: v for k, v in a.items() if k != "grid"}, "rows": len(grid), "cols": max(map(len, grid), default=0),
            "pockets": [{"row": r, "col": c, "status": LETTERS.get(letter, letter)} for r, row in enumerate(grid, 1) for c, letter in enumerate(row, 1)]}


def check_answer(a: dict) -> str | None:
    """Why this answer gives no count (design decision 4), or None. bad_answer: the object is not in the form asked for."""
    try:
        if a["side"] not in ("clear", "foil", "none") or not all(isinstance(a[k], int) for k in ("strips", "rows", "cols")) or not isinstance(a["pockets"], list):
            return "bad_answer"
        keys = [(p["row"], p["col"]) for p in a["pockets"]]
        if any(p["status"] not in ("pill", "empty", "unclear") for p in a["pockets"]):
            return "bad_answer"
    except (KeyError, TypeError):
        return "bad_answer"
    if a["side"] != "clear":
        return "foil"
    if a["strips"] != 1:
        return "strips"
    if len(keys) != a["rows"] * a["cols"] or len(set(keys)) != len(keys) or any(not (1 <= r <= a["rows"] and 1 <= c <= a["cols"]) for r, c in keys):
        return "inconsistent"
    if any(p["status"] == "unclear" for p in a["pockets"]):
        return "unclear"
    return None


def to_result(a: dict, reason: str | None) -> dict:
    """The common detector result. A refused reading carries no count and no pocket, but still says how many strips were seen."""
    if reason:
        refused = {"strip": None, "full": [], "empty": [], "strips": a.get("strips", 0) if isinstance(a.get("strips"), int) else 0, "problem": reason}
        unsure = sum(p["status"] == "unclear" for p in a["pockets"]) if reason == "unclear" else 0
        pills = sum(p["status"] == "pill" for p in a["pockets"]) if reason == "unclear" else 0
        if reason == "unclear" and pills and unsure <= APPROX_MAX_UNSURE:  # never a count: the browser says "at least"
            refused["approx"] = {"pills": pills, "empty": sum(p["status"] == "empty" for p in a["pockets"]), "unsure": unsure}
        return refused
    cell = lambda p: {"row": p["row"], "col": p["col"]}
    full = [cell(p) for p in a["pockets"] if p["status"] == "pill"]
    return {"strip": None, "full": full, "empty": [cell(p) for p in a["pockets"] if p["status"] == "empty"], "count": len(full), "emptyKnown": True, "strips": 1}


def numbers(a: dict | None) -> dict:
    """The reading's numbers for the log: never the model's own text."""
    pockets = a.get("pockets") if isinstance(a, dict) and isinstance(a.get("pockets"), list) else []
    count = lambda status: sum(isinstance(p, dict) and p.get("status") == status for p in pockets)
    ints = lambda k: a.get(k) if isinstance(a, dict) and isinstance(a.get(k), int) else None
    return {"side": a.get("side") if isinstance(a, dict) and a.get("side") in ("clear", "foil", "none") else None,
            "strips": ints("strips"), "rows": ints("rows"), "cols": ints("cols"),
            "pills": count("pill"), "empty": count("empty"), "unclear": count("unclear")}


async def ask_model(key: str, model: str, image_b64: str, timeout: float) -> tuple[int, str | None]:
    """One chat-completions call at temperature 0: the status, and the reply text when it is 200."""
    body = {"model": model, "temperature": 0, "max_tokens": 1024, "messages": [
        {"role": "system", "content": PROMPT},
        {"role": "user", "content": [{"type": "text", "text": "Read this strip."},
                                     {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{image_b64}"}}]}]}
    response = await OPENROUTER.post(key, body, timeout=timeout)
    if response.status_code != 200:
        return response.status_code, None
    data = response.json()
    usage = data.get("usage") or {}
    note(tokens_in=usage.get("prompt_tokens"), tokens_out=usage.get("completion_tokens"), cost=usage.get("cost"))
    return 200, ((data.get("choices") or [{}])[0].get("message") or {}).get("content")


async def read_pockets(image: str) -> dict:
    """Pocket detector adapter: a base64 JPEG in, the common result out, plus `reading` (numbers and reason) for the log."""
    started = time.monotonic()
    try:
        prepared = await run_in_threadpool(strip_prep.prepare, base64.b64decode(image))
    except Exception as error:  # not a picture: nothing to ask
        log.warning("strip preparation failed: %s", type(error).__name__)
        return {"error": "unavailable"}
    reading = {"cropped": prepared["cropped"], "sharpness": prepared["sharpness"], **numbers(None)}
    if prepared["blurry"]:
        return {"strip": None, "full": [], "empty": [], "strips": 0, "problem": "blurry", "reading": {**reading, "why": "blurry", "model": None}}
    picture = base64.b64encode(prepared["jpeg"]).decode()
    key, limited, unusable = env("OPENROUTER_API_KEY"), False, False
    for model in vlm_models():
        left = DEADLINE_SECONDS - (time.monotonic() - started)
        if left <= 0:
            break  # a later model is tried only while time remains
        try:
            code, text = await ask_model(key, model, picture, min(MODEL_SECONDS, left))
        except Exception as error:  # a model failing must not stop the next
            log.warning("pocket reading failed for one model: %s", type(error).__name__)
            continue
        limited = limited or code == 429
        answer = from_grid(find_json(text)) if code == 200 else None
        if code == 200 and (answer is None or check_answer(answer) == "bad_answer"):
            unusable = True  # no usable form: the next model
            continue
        if answer is None:
            continue
        why = check_answer(answer)
        # A refusal is final: a second model never overrules a model that read the strip and was unsure.
        return {**to_result(answer, why), "reading": {**reading, **numbers(answer), "why": why, "model": model}}
    if unusable:
        return {"strip": None, "full": [], "empty": [], "strips": 0, "problem": "bad_answer", "reading": {**reading, "why": "bad_answer", "model": None}}
    return {"error": "rate_limited" if limited else "unavailable"}
