"""/api/tts: speaks a reply with Sarvam text-to-speech."""
import base64
import io
import wave
from collections import OrderedDict, deque

from fastapi import APIRouter
from pydantic import BaseModel, Field

from . import health
from .clients import SarvamClient
from .config import Language, env, flow, log, size_of
from .guard import too_many_calls
from .metrics import meter, note

router = APIRouter()

TTS_CALLS_PER_MINUTE = 90
tts_calls: deque = deque()
TTS_CACHE_BYTES = 32_000_000  # audio kept in memory only, by (text, lang, pace); least recently used goes first
tts_cache: OrderedDict = OrderedDict()


class TtsRequest(BaseModel):
    text: str = Field(min_length=1, max_length=2500)
    lang: Language
    pace: float = Field(default=1.0, ge=0.5, le=2.0)


async def ask_sarvam_tts(key: str, text: str, language_code: str, pace: float) -> list[str]:
    reply = await SarvamClient.get(key).text_to_speech.convert(
        # These settings passed a round-trip check of tablet strengths; bulbul:v4-flash did not.
        text=text, language_code=language_code, model="bulbul:v3", speaker=env("TTS_SPEAKER", "shubh"), enable_preprocessing=True, pace=pace,
        # Above the service's 0.6 the voice varies more, as a person's does; strengths were checked at 0.8.
        temperature=float(env("TTS_TEMPERATURE", "0.8")),
        speech_sample_rate=24000, request_options={"timeout_in_seconds": 8, "max_retries": 0})
    return list(reply.audios)


def join_wav(parts: list[str]) -> str:
    """Sarvam may return a long reply in several WAV parts. They are joined into one."""
    if len(parts) == 1:
        return parts[0]
    out = io.BytesIO()
    with wave.open(out, "wb") as joined:
        for index, part in enumerate(parts):
            with wave.open(io.BytesIO(base64.b64decode(part))) as piece:
                if index == 0:
                    joined.setparams(piece.getparams())
                joined.writeframes(piece.readframes(piece.getnframes()))
    return base64.b64encode(out.getvalue()).decode()


@router.post("/api/tts")
async def speak(request: TtsRequest):
    # The reply text can name a medicine and its printed dosage. It is logged (platform-and-privacy decision 13).
    m = meter("sarvam-tts")
    kept = (request.text, request.lang, request.pace) in tts_cache
    result = await speak_reply(request)
    flow("tts", meter=m, lang=request.lang, pace=request.pace, text=request.text, cached=kept and "audio" in result,
         **({"audio_bytes": size_of(result["audio"])} if "audio" in result else result))
    return result


async def speak_reply(request: TtsRequest) -> dict:
    key = env("SARVAM_API_KEY")
    if not key:
        return {"error": "key_not_set"}
    if health.is_down("sarvam"):
        return {"error": "unavailable"}  # the browser speaks with a voice on the device
    cache_key = (request.text, request.lang, request.pace)
    if cache_key in tts_cache:
        tts_cache.move_to_end(cache_key)
        return {"audio": tts_cache[cache_key]}
    if too_many_calls(tts_calls, TTS_CALLS_PER_MINUTE):
        return {"error": "rate_limited"}
    try:
        parts = await ask_sarvam_tts(key, request.text, f"{request.lang}-IN", request.pace)
        note(characters=len(request.text))
        audio = join_wav(parts)
        tts_cache[cache_key] = audio
        while sum(len(a) for a in tts_cache.values()) > TTS_CACHE_BYTES and len(tts_cache) > 1:
            tts_cache.popitem(last=False)
        return {"audio": audio}
    except Exception as error:  # the browser falls back to a voice on the device
        log.warning("speech synthesis failed: %s", type(error).__name__)
        return {"error": "rate_limited" if getattr(error, "status_code", None) == 429 else "unavailable"}
