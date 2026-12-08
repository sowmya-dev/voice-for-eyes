"""/api/cloud: surroundings and general questions through OpenRouter free models."""
import re
from typing import Literal

import httpx
from fastapi import APIRouter
from pydantic import BaseModel, Field

from .clients import RestService
from .config import LANGUAGE_NAMES, MAX_IMAGE_CHARS, Language, env, flow, log, size_of
from .guard import too_many_calls
from .metrics import meter, note

router = APIRouter()

OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
OPENROUTER = RestService(OPENROUTER_URL, lambda key: {"Authorization": f"Bearer {key}"})
DEFAULT_MODELS = ["google/gemma-4-31b-it:free", "nvidia/nemotron-3.5-super-vl:free", "openrouter/free"]
# Medicine and dosage questions never go to the cloud. The browser's isMedicalAdvice (safety.js) checks the answers; both
# hold the same core words (web/test/shared.test.js checks that), and each adds a few of its own.
MEDICAL = re.compile(r"\b(dos(e|age)|tablets?|capsules?|pills?|medicines?|medication|drug|\d+\s*mg|expir\w*|paracetamol)\b|गोली|दवा|खुराक|మాత్ర|మందు|ಮಾತ್ರೆ|ಔಷಧ|ওষুধ|ট্যাবলেট|દવા|ગોળી|മരുന്ന്|ഗുളിക|औषध|गोळी|ଔଷଧ|ବଟିକା|ਦਵਾਈ|ਗੋਲੀ|மருந்து|மாத்திரை|ডোজ|ડોઝ|ഡോസ്|डोस|ଡୋଜ୍|ਖੁਰਾਕ|டோஸ்", re.I)


class Turn(BaseModel):
    question: str = Field(max_length=500)
    answer: str = Field(max_length=2000)


class CloudRequest(BaseModel):
    task: Literal["general", "scene"]
    lang: Language
    text: str = Field(min_length=1, max_length=500)
    imageJpeg: str | None = Field(default=None, max_length=MAX_IMAGE_CHARS)
    history: list[Turn] = Field(default_factory=list, max_length=4)


async def ask_openrouter(key: str, model: str, messages: list) -> tuple[int, str | None]:
    response = await OPENROUTER.post(key, {"model": model, "messages": messages, "max_tokens": 600}, timeout=20)
    if response.status_code != 200:
        return response.status_code, None
    data = response.json()
    usage = data.get("usage") or {}
    note(tokens_in=usage.get("prompt_tokens"), tokens_out=usage.get("completion_tokens"), cost=usage.get("cost"))
    choices = data.get("choices") or [{}]
    return 200, (choices[0].get("message") or {}).get("content")


def build_messages(request: CloudRequest) -> list:
    system = ("You help a blind person. Answer in at most two short plain sentences, in "
              f"{LANGUAGE_NAMES[request.lang]}. For surroundings, describe only what is visible and where it is. "
              "Never give any information or advice about medicines, doses or whether something is safe to take.")
    messages = [{"role": "system", "content": system}]
    for turn in request.history:
        messages += [{"role": "user", "content": turn.question}, {"role": "assistant", "content": turn.answer}]
    content = request.text
    if request.task == "scene" and request.imageJpeg:
        content = [{"type": "text", "text": request.text},
                   {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{request.imageJpeg}"}}]
    return messages + [{"role": "user", "content": content}]


@router.post("/api/cloud")
async def cloud(request: CloudRequest):
    m = meter("openrouter")
    result = await ask_cloud(request)
    flow("cloud", meter=m, task=request.task, lang=request.lang, text=request.text, history=len(request.history),
         image_bytes=size_of(request.imageJpeg), reply=result.get("text"), model=result.get("model"), error=result.get("error"))
    return result


async def ask_cloud(request: CloudRequest) -> dict:
    key = env("OPENROUTER_API_KEY")
    if not key:
        return {"error": "key_not_set"}
    if MEDICAL.search(request.text):
        return {"error": "blocked"}
    if too_many_calls():
        return {"error": "rate_limited"}
    models = [m.strip() for m in env("OPENROUTER_MODELS").split(",") if m.strip()] or DEFAULT_MODELS
    limited = False
    for model in models:
        try:
            code, text = await ask_openrouter(key, model, build_messages(request))
        except httpx.HTTPError as error:
            log.warning("cloud %s failed: %s", model, type(error).__name__)
            continue
        if code == 200 and text and text.strip():
            return {"text": text.strip(), "model": model}
        limited = limited or code == 429
        log.warning("cloud %s returned %s", model, code)
    return {"error": "rate_limited" if limited else "unavailable"}
