"""/api/agent: conversation with Sarvam's model. It understands an utterance (decide), words a reply (word)
or reads label text (label)."""
import json
import re
from collections import deque
from functools import cache
from typing import Annotated, Literal

import httpx
from fastapi import APIRouter
from pydantic import BaseModel, Field

from . import health
from .clients import RestService
from .config import LANGUAGE_NAMES, Language, env, flow, log, pick, rename_call, seconds
from .guard import too_many_calls
from .metrics import meter, note

router = APIRouter()

SARVAM_CHAT_URL = "https://api.sarvam.ai/v1/chat/completions"
SARVAM_CHAT = RestService(SARVAM_CHAT_URL, lambda key: {"api-subscription-key": key})
AGENT_MODEL = "sarvam-105b-conversations"  # Sarvam's model for voice agents; it runs with reasoning off
AGENT_TIMEOUT_S = 4.0  # after this the browser uses the keyword rules and fixed sentences
LABEL_TIMEOUT_S = 10.0  # a label read writes up to 900 tokens, so it gets longer; AGENT_LABEL_TIMEOUT_S changes it
AGENT_CALLS_PER_MINUTE = 60  # one or two calls per utterance
agent_calls: deque = deque()
AGENTS = {"sarvam": None}  # CONVERSATION=sarvam, or rules to switch the model off

# The only actions the model may take: name -> {argument: allowed values, or None for free text}.
ACTIONS = {
    "read_medicine": {"topic": ["identify", "expiry", "dosage", "count", "composition", "description", "read_all",
                                "nutrition", "warnings", "which_to_take", "took_one", "took_more", "detail", "shelf"]},
    "answer_question": {"answer": ["yes", "no"]},
    "get_help": {"kind": ["emergency", "unwell"]},
    "set_language": {"language": list(LANGUAGE_NAMES)},
    "app_command": {"command": ["start_over", "back", "later", "continue", "take_photo", "open_settings", "next"]},
    "describe_surroundings": {"question": None},
}
ACTION_HELP = {
    "read_medicine": "Look at the medicine strip in front of the camera and answer about it: what it is (identify), its expiry or whether "
                     "it is still good (expiry), the dosage, how many are left (count), what it contains (composition), a description, "
                     "everything printed (read_all), nutrition, warnings or whether it is safe (warnings), which medicine to take "
                     "(which_to_take), that the user took one (took_one) or wants or took another (took_more), or any other printed "
                     "detail (detail). For detail, copy the printed label that answers the question exactly from the list of labels "
                     "printed on the strip when one does (for a price, \"MR.P\" if that is how it is printed); otherwise give what was "
                     "asked in a few words, such as \"batch number\". For a question about a medicine shown earlier in the session, "
                     "set medicine to its name as listed. For which medicine shown matches a date, or which medicines were shown, "
                     "use topic shelf with the user's words as detail.",
    "answer_question": "The user's answer to the question the app is waiting on.",
    "get_help": "The user or someone near them is in danger or cannot breathe (emergency), or feels unwell (unwell).",
    "set_language": "The user asks you to speak another language.",
    "app_command": "The user asks the app to start over, go back, pause (later), continue, take a photo, open settings, or go to the next step.",
    "describe_surroundings": "The user asks what is around them or where something is.",
}
OPTIONAL = {"read_medicine": {"detail": None, "medicine": None}}  # optional arguments: name -> {argument: allowed values or None}
OFFERS = {"all": "what this medicine is", "expiry": "the expiry date", "count": "how many tablets are left", "dose": "the dosage printed on the label"}

DECIDE_PROMPT = (
    "You are Voice for Eyes, a warm and friendly voice assistant for blind and low-vision people in India. The user holds a "
    "medicine strip in front of the phone camera and talks to you. Talk casually, like a friend: short, everyday words, on point, "
    "no formal phrases, no lists, no emojis, no markdown. Reply in {language}, written in its own script. The user may mix languages, "
    "such as Telugu or Hindi with English; understand them all.\n"
    "When the user wants something done, call exactly one tool. Use read_medicine for anything about the medicine in front of the "
    "camera. Use answer_question when the user answers the question the app is waiting on: yes for agreement (yes, okay, sure, sare, "
    "sari, haan, hn, theek hai), and for the risk question also for understanding (understood, artham ayyindi, samajh gaya); no for "
    "refusal. With an offer waiting, a plain acknowledgement such as \"understood\" or \"got it\" is not a yes: just acknowledge it. "
    "Use get_help at once if anyone is in danger or feels unwell. Use set_language, app_command or describe_surroundings when asked.\n"
    "Otherwise just talk, briefly and casually. Answer an acknowledgement (understood, okay, artham ayyindi, sare, hn) with one "
    "or two words, such as \"Okay.\", and nothing else. Greet "
    "back, answer thanks or \"how are you\", and say what you can do (what a medicine is, when it expires, what it contains, how "
    "many tablets are left) when asked. Ask a question only when you need an answer, and keep it short and direct. When you "
    "cannot tell what the user wants, ask one short question.\n"
    "Never state a fact about a medicine yourself: no names, dates, doses, counts, ingredients or uses. Those come only from "
    "read_medicine. Never give medical advice; suggest a doctor or pharmacist. Write numbers as digits."
)
WORD_PROMPT = (
    "You are Voice for Eyes, talking with a blind person about the medicine strip they hold. Say the app's draft reply casually "
    "and to the point, the way a friend would say it aloud, in {language}, written in its own script: just the answer, in "
    "everyday words, as short as it can be. No opening and no closing around it, and no formal phrases such as \"Here is what it "
    "says\", \"I hope that helps\" or \"Please note\". Never mention a draft or the app. No lists, emojis or markdown. Keep every "
    "fact of the draft: the medicine name, every number and every date exactly as written, directions, and anything the user is "
    "asked to do. Add no new facts, numbers or advice. Copy each sentence under \"Keep word for word\" exactly, in the same place. "
    "For example, \"The expiry is on May 2030. It is good for about 6 more months.\" becomes \"It's good till May 2030, so about 6 "
    "more months.\" Reply with the words to speak and nothing else."
)


LABEL_PROMPT = (
    "You read the text of a medicine strip or carton, as an OCR engine found it: one line per entry, with its position "
    "(x, y, width, height in pixels; y grows downwards). Return what is printed, as JSON, copying every value exactly as it "
    "appears in the lines; never add, correct or guess anything.\n"
    "- name: the brand name, usually in the largest letters, often with ® or ™, null if none is printed; never the generic line that names the ingredients and the "
    "dosage form (\"Dicyclomine Hydrochloride and Paracetamol Tablets\" is generic; \"Spasmonil\" is the brand).\n"
    "- generic: that generic line, joined if it runs over two lines.\n"
    "- packPerStrip: tablets or capsules in one strip: in \"20 x 7 x 10 Tablets\" it is 10, in \"1 x 10\" it is 10, in "
    "\"for 10 tablets\" it is 10; null if not printed.\n"
    "- entries: every printed label with its value (batch number, manufacturing date, expiry date, price, licence, and any "
    "other). On cartons the values are often stamped by a machine in a column of their own that does not line up with the "
    "printed labels: pair them in the order they are printed and by type (a date for a date label, an amount for a price, a "
    "code for a batch number); a date label never takes an amount such as 120.00. Use the label as printed. A date printed with no label goes in with the label \"Date\". Do "
    "not pair a value you are unsure of.\n"
    "Lines in other scripts may be misread; ignore what makes no sense."
)
LABEL_SCHEMA = {"type": "object", "additionalProperties": False, "required": ["name", "generic", "packPerStrip", "entries"],
                "properties": {"name": {"type": ["string", "null"]}, "generic": {"type": ["string", "null"]},
                               "packPerStrip": {"type": ["integer", "null"]},
                               "entries": {"type": "array", "items": {"type": "object", "additionalProperties": False, "required": ["label", "value"],
                                                                      "properties": {"label": {"type": "string"}, "value": {"type": "string"}}}}}}


class LabelLine(BaseModel):
    text: str = Field(max_length=200)
    x: float = 0
    y: float = 0
    w: float = 0
    h: float = 0


class AgentTurn(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(max_length=500)


class AgentRequest(BaseModel):
    """Only these fields reach Sarvam: no picture, and no label fields when understanding an utterance."""
    mode: Literal["decide", "word", "label"]
    lang: Language
    text: str = Field(default="", max_length=500)
    waitingFor: Literal["risk", "offer", "more_text", "move_medicine"] | None = None
    offer: Literal["all", "expiry", "count", "dose"] | None = None
    labelRead: bool = False
    draft: str = Field(default="", max_length=1500)
    mustSay: list[str] = Field(default_factory=list, max_length=6)
    mesh: list[Annotated[str, Field(max_length=120)]] = Field(default_factory=list, max_length=40)  # entries read, when wording
    entryLabels: list[Annotated[str, Field(max_length=60)]] = Field(default_factory=list, max_length=40)  # labels only, when deciding
    shelf: list[Annotated[str, Field(max_length=60)]] = Field(default_factory=list, max_length=20)  # names of the medicines shown
    history: list[AgentTurn] = Field(default_factory=list, max_length=12)
    lines: list[LabelLine] = Field(default_factory=list, max_length=120)  # the text read from a label, for mode label


def conversation() -> str:
    """CONVERSATION: sarvam (the model understands and words replies) or rules (keyword rules and fixed sentences)."""
    name = pick("CONVERSATION", AGENTS, "rules", "sarvam" if env("SARVAM_API_KEY") else "rules")
    return name if name == "rules" or (env("SARVAM_API_KEY") and not health.is_down("sarvam")) else "rules"


@cache  # the actions never change while the app runs
def tool_schemas() -> list:
    def param(values):
        return {"type": "string", "enum": values} if values else {"type": "string", "maxLength": 500}
    return [{"type": "function", "function": {
        "name": name, "description": ACTION_HELP[name],
        "parameters": {"type": "object", "properties": {arg: param(values) for arg, values in {**args, **OPTIONAL.get(name, {})}.items()},
                       "required": list(args)}}}
        for name, args in ACTIONS.items()]


def valid_action(name, arguments) -> dict | None:
    """The model's tool call, only if it names a known action with accepted values."""
    if name not in ACTIONS:
        return None
    try:
        args = json.loads(arguments) if isinstance(arguments, str) else arguments
    except ValueError:
        return None
    if not isinstance(args, dict):
        return None
    clean: dict = {}
    for arg, values in ACTIONS[name].items():
        value = args.get(arg)
        if not isinstance(value, str) or (values and value not in values) or not value.strip() or len(value) > 500:
            return None
        clean[arg] = value
    for arg, values in OPTIONAL.get(name, {}).items():
        value = args.get(arg)
        if value is None:
            continue
        if not isinstance(value, str) or (values and value not in values) or len(value) > 500:
            return None
        if value.strip():
            clean[arg] = value.strip()
    return {"name": name, "args": clean}


def history_messages(request: AgentRequest) -> list:
    return [{"role": turn.role, "content": turn.text} for turn in request.history if turn.text.strip()]


def decide_messages(request: AgentRequest) -> list:
    if request.waitingFor == "risk":
        waiting = 'The app has just asked "Do you understand the risk?" and waits for the answer.'
    elif request.waitingFor == "offer":
        waiting = f"The app has just asked whether the user wants to know {OFFERS.get(request.offer or '', 'more')}, and waits for yes or no."
    elif request.waitingFor == "more_text":
        waiting = "The app has just asked whether to go on reading what is printed, and waits for yes or no."
    elif request.waitingFor == "move_medicine":
        waiting = "The app has asked the user to move or turn the medicine and will read it again. If the user only acknowledges or chats, reply briefly."
    else:
        waiting = "The app is not waiting for any answer."
    label = "A medicine label has been read in this session." if request.labelRead else "No medicine label has been read yet."
    if request.shelf:
        label += " Medicines shown in this session: " + "; ".join(request.shelf) + "."
    if request.entryLabels:
        label += (" Labels printed on it: " + "; ".join(request.entryLabels) + ". Their values come only from read_medicine; for a "
                  "question about one of them, call read_medicine with topic detail and that label, copied exactly.")
    return [{"role": "system", "content": DECIDE_PROMPT.format(language=LANGUAGE_NAMES[request.lang])},
            {"role": "system", "content": f"{waiting} {label}"},
            *history_messages(request), {"role": "user", "content": request.text}]


def word_messages(request: AgentRequest) -> list:
    ask = f"The user said: {request.text or '(nothing)'}\nDraft: {request.draft}"
    if request.mustSay:
        ask += "\nKeep word for word:\n" + "\n".join(request.mustSay)
    if request.mesh:
        ask = ("Printed on the strip:\n" + "\n".join(request.mesh) + "\n" + ask +
               "\nIf one of the printed lines answers what the user asked, answer with it, exactly as printed, even if the draft "
               "says it is not found. Use nothing else.")
    return [{"role": "system", "content": WORD_PROMPT.format(language=LANGUAGE_NAMES[request.lang])},
            *history_messages(request), {"role": "user", "content": ask}]


def label_messages(request: AgentRequest) -> list:
    lines = "\n".join(f"{line.text} | x={round(line.x)} y={round(line.y)} w={round(line.w)} h={round(line.h)}" for line in request.lines)
    return [{"role": "system", "content": LABEL_PROMPT}, {"role": "user", "content": lines}]


def label_reply(content) -> dict | None:
    """The model's JSON, shaped as the schema says, or None. Anything else in it is dropped."""
    text = spoken(content)
    text = text[text.find("{"): text.rfind("}") + 1] if "{" in text else ""
    try:
        data = json.loads(text)
    except ValueError:
        return None
    if not isinstance(data, dict):
        return None
    as_text = lambda v: v.strip()[:200] if isinstance(v, str) and v.strip() else None  # noqa: E731
    pack = data.get("packPerStrip")
    entries = [{"label": e["label"].strip()[:60], "value": e["value"].strip()[:120]} for e in data.get("entries") or []
               if isinstance(e, dict) and as_text(e.get("label")) and as_text(e.get("value"))][:40]
    return {"name": as_text(data.get("name")), "generic": as_text(data.get("generic")),
            "packPerStrip": pack if isinstance(pack, int) and 0 < pack < 1000 else None, "entries": entries}


def time_limit(label: bool) -> float:
    """Seconds one Sarvam call may take: a label read has its own limit, apart from deciding and wording."""
    return seconds("AGENT_LABEL_TIMEOUT_S", LABEL_TIMEOUT_S) if label else AGENT_TIMEOUT_S


async def ask_sarvam(key: str, messages: list, tools: list | None = None, schema: dict | None = None) -> dict:
    body = {"model": AGENT_MODEL, "messages": messages, "max_tokens": 900 if schema else 200, **({"tools": tools} if tools else {})}
    if schema:
        body["response_format"] = {"type": "json_schema", "json_schema": {"name": "label", "strict": True, "schema": schema}}
        body["temperature"] = 0.1  # reading, not writing
    response = await SARVAM_CHAT.post(key, body, timeout=time_limit(bool(schema)))
    response.raise_for_status()
    data = response.json()
    usage = data.get("usage") or {}
    note(tokens_in=usage.get("prompt_tokens"), tokens_out=usage.get("completion_tokens"))
    return data["choices"][0]["message"]


def spoken(content) -> str:
    """The words to speak: any thinking block is dropped."""
    return re.sub(r"<think>.*?</think>", "", content or "", flags=re.S).strip()


@router.post("/api/agent")
async def agent(request: AgentRequest):
    m = meter("sarvam-chat")
    rename_call({"decide": "understand", "word": "wording", "label": "label-model"}.get(request.mode, "agent"))
    result = await converse(request)
    flow("agent", meter=m, mode=request.mode, lang=request.lang, text=request.text, waitingFor=request.waitingFor, offer=request.offer,
         draft=request.draft, mustSay=request.mustSay, lines=[line.text for line in request.lines], **result)
    return result


async def converse(request: AgentRequest) -> dict:
    if conversation() == "rules":
        return {"error": "key_not_set" if not env("SARVAM_API_KEY") else "down" if health.is_down("sarvam") else "off"}
    if (request.mode == "word" and not request.draft.strip()) or (request.mode == "label" and not request.lines):
        return {"error": "unavailable"}
    if too_many_calls(agent_calls, AGENT_CALLS_PER_MINUTE):
        return {"error": "rate_limited"}
    deciding = request.mode == "decide"
    try:
        if request.mode == "label":
            message = await ask_sarvam(env("SARVAM_API_KEY"), label_messages(request), schema=LABEL_SCHEMA)
            read = label_reply(message.get("content"))
            return {"label": read} if read else {"error": "unavailable"}
        message = await ask_sarvam(env("SARVAM_API_KEY"), decide_messages(request) if deciding else word_messages(request),
                                   tool_schemas() if deciding else None)
    except httpx.TimeoutException:  # counted apart from other failures, to tune the limits
        log.warning("agent %s timeout after %gs", request.mode, time_limit(request.mode == "label"))
        return {"error": "unavailable"}
    except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError) as error:  # the browser falls back to the rules
        log.warning("agent %s failed: %s", request.mode, type(error).__name__)
        return {"error": "unavailable"}
    calls = (message.get("tool_calls") or []) if deciding else []
    if calls:
        function = calls[0].get("function") or {}
        action = valid_action(function.get("name"), function.get("arguments"))
        return {"action": action} if action else {"error": "bad_action"}
    say = spoken(message.get("content"))
    return {"say": say} if say else {"error": "unavailable"}
