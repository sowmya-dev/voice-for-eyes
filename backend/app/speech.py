"""/ws/stt: relays microphone audio to Sarvam realtime speech-to-text."""
import asyncio
import base64
import re
import time

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from .clients import SarvamClient
from .config import LANGUAGE_NAMES, UNDERSTOOD, begin_call, env, flow, log
from .guard import from_another_site
from .metrics import meter, note
from .noise import Filter, new_filter
from .voices import Recent, label, model

router = APIRouter()

STT_LANGUAGES = {"auto", *(f"{code}-IN" for code in UNDERSTOOD)}
BASE_LANGUAGES = STT_LANGUAGES - {"auto"}
TEMPLATED = {f"{code}-IN" for code in LANGUAGE_NAMES}  # the app has reply text for these
LID_TIMEOUT_S = 2.0  # language identification and transliteration together, before giving up
MAX_AUDIO_CHARS = 64_000  # one base64 audio frame
VOICES_ID = re.compile(r"[A-Za-z0-9_-]{16,64}")  # the id an app sends to have speakers told apart


def connect_sarvam(key: str, **options):
    return SarvamClient.get(key).speech_to_text_realtime_streaming.connect(**options)  # one stream per session


def stt_options(language_code: str) -> dict:
    """The stream settings in the contract; scripts/noise-compare.py listens with the same ones."""
    return {"language_code": language_code, "model": "saaras:v4", "mode": "codemix", "stream_type": "balanced",
            "endpointing": "vad", "encoding": "linear16", "sample_rate": "16000",
            "threshold": env("STT_THRESHOLD", "0.5"), "silence_duration_ms": env("STT_SILENCE_MS", "600")}


def settle_seconds() -> float:
    """How long the words may stand unchanged before the sentence is ended for them; 0 turns that off."""
    return float(env("STT_SETTLE_MS", "1600")) / 1000


class Words:
    """When the words of the sentence being heard last changed."""

    def __init__(self):
        self.text, self.since = "", 0.0

    def heard(self, text: str) -> None:
        if text != self.text:
            self.text, self.since = text, time.monotonic()

    def stalled(self, after: float) -> bool:
        return after > 0 and bool(self.text) and time.monotonic() - self.since >= after


class Upstream:
    """The recognition stream the audio goes to now. A newer one is opened before the older one is ended."""

    def __init__(self, connect):
        self.connect, self.now, self.open_contexts = connect, None, []

    async def open(self):
        context = self.connect()
        self.now = await context.__aenter__()
        self.open_contexts.append(context)

    async def close_oldest(self):
        await self.open_contexts.pop(0).__aexit__(None, None, None)

    async def __aenter__(self):
        await self.open()
        return self

    async def __aexit__(self, *_):
        while self.open_contexts:
            await self.close_oldest()

    async def send_realtime_audio_input(self, message):
        await self.now.send_realtime_audio_input(message)

    async def send_realtime_end(self, message):
        await self.now.send_realtime_end(message)


async def fatal(socket: WebSocket, code: str, message: str) -> None:
    await socket.send_json({"event": "error", "code": code, "is_fatal": True, "message": message})
    await socket.close()


async def from_browser(socket: WebSocket, upstream, recent: Recent | None = None, clean: Filter | None = None) -> None:
    from sarvamai import RealtimeAudioInput, RealtimeEnd

    while True:
        message = await socket.receive_json()
        if message.get("event") == "audio_input":
            audio = message.get("audio")
            if isinstance(audio, str) and 0 < len(audio) <= MAX_AUDIO_CHARS:
                if recent:
                    try:
                        recent.add(base64.b64decode(audio, validate=True))
                    except ValueError:
                        pass  # not base64: Sarvam is left to refuse it
                if clean:  # after `recent`: voices are matched on the audio as it came
                    audio = await asyncio.to_thread(clean, audio)
                if audio:  # the filter may hold a little back
                    await upstream.send_realtime_audio_input(RealtimeAudioInput(audio=audio))
        elif message.get("event") == "end":
            if clean and (rest := clean.flush()):
                await upstream.send_realtime_audio_input(RealtimeAudioInput(audio=rest))
            await upstream.send_realtime_end(RealtimeEnd())
            return


async def identify_base_language(key: str, text: str) -> dict:
    """Automatic recognition writes Telugu, Hindi and Kannada speech in English letters and labels it en-IN,
    so the base language is identified from the words, and English letters are turned into that language's script."""
    text_api = SarvamClient.get(key).text
    found = await text_api.identify_language(input=text)
    if found.language_code not in BASE_LANGUAGES:
        return {}  # not a language the app understands: the session language stays
    if found.language_code not in TEMPLATED:
        return {"base_language": found.language_code}  # understood, answered in Hindi: its words are left as they are
    if found.language_code != "en-IN" and found.script_code == "Latn":
        text = (await text_api.transliterate(input=text, source_language_code="en-IN",
                                             target_language_code=found.language_code)).transliterated_text
    return {"base_language": found.language_code, "text": text}


async def to_browser(socket: WebSocket, upstream, identify=None, who=None, words: Words | None = None) -> None:
    async for message in upstream:
        if isinstance(message, bytes):
            continue
        data = message if isinstance(message, dict) else message.dict()
        if words and data.get("event") == "transcript.partial":
            words.heard(str(data.get("text", "")).strip())
        elif words and data.get("event") == "transcript.final":
            words.heard("")
        if identify and data.get("event") == "transcript.final" and str(data.get("text", "")).strip():
            try:
                data = {**data, **await asyncio.wait_for(identify(data["text"]), LID_TIMEOUT_S)}
            except Exception as error:  # too slow or failed: the transcript goes on as it came
                log.warning("language identification failed: %s", type(error).__name__)
        if who and data.get("event") == "transcript.final" and str(data.get("text", "")).strip():
            speaker = await who(data)
            if speaker:
                data = {**data, "speaker": speaker}
        if data.get("event") == "transcript.final":
            flow("stt", text=data.get("text"), base_language=data.get("base_language"), language_code=data.get("language_code"))
        await socket.send_json(data)


async def transcripts(socket: WebSocket, upstream: Upstream, identify=None, who=None, recent: Recent | None = None) -> None:
    """Passes transcripts on until the service closes. Where other people keep talking, the service never hears a
    silence: a sentence whose words stop changing is ended by ending its stream, after a new one has taken over."""
    from sarvamai import RealtimeEnd

    settle = settle_seconds()
    while True:
        words, stream = Words(), upstream.now
        reading = asyncio.create_task(to_browser(socket, stream, identify, who, words))
        try:
            while not reading.done() and not words.stalled(settle):
                await asyncio.wait([reading], timeout=0.2)
            if reading.done():
                return reading.result()
            await upstream.open()
            if recent:
                recent.restart()  # the new stream counts its seconds from here
            await stream.send_realtime_end(RealtimeEnd())  # the old one now sends what it heard
            await asyncio.wait([reading], timeout=3)
        finally:
            reading.cancel()
            await asyncio.gather(reading, return_exceptions=True)
        await upstream.close_oldest()


@router.websocket("/ws/stt")
async def speech(socket: WebSocket, language_code: str = "auto", voices: str = ""):
    if from_another_site(socket.headers) or language_code not in STT_LANGUAGES:
        await socket.close(code=1008)
        return
    await socket.accept()
    started = time.monotonic()
    m = meter("sarvam-stt")
    begin_call("listen")
    failed = None
    key = env("SARVAM_API_KEY")
    if not key:
        await fatal(socket, "key_not_set", "The speech key is not set.")
        return
    options = stt_options(language_code)
    # Voices are examined only when the app asks and the model is there.
    recent = Recent() if VOICES_ID.fullmatch(voices) and await asyncio.to_thread(model) else None
    who = None
    if recent:
        options["return_timestamps"] = "true"

        async def who(data):
            try:
                pcm = recent.between(data["start_s"], data["end_s"])
            except (KeyError, TypeError, ValueError, OverflowError):
                return None  # no timestamps, or none that make sense
            return await label(voices, pcm)

    clean = None
    try:
        async with Upstream(lambda: connect_sarvam(key, **options)) as upstream:
            log.info("speech stream open")
            # Only automatic recognition needs the base language worked out from the words.
            identify = (lambda text: identify_base_language(key, text)) if language_code == "auto" else None
            clean = new_filter()
            tasks = [asyncio.create_task(from_browser(socket, upstream, recent, clean)),
                     asyncio.create_task(transcripts(socket, upstream, identify, who, recent))]
            done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            # After a browser "end", give Sarvam a moment to send the last transcript.
            if tasks[0] in done and tasks[0].exception() is None and pending:
                done_late, pending = await asyncio.wait(pending, timeout=3)
                done |= done_late
            for task in pending:
                task.cancel()
            await asyncio.gather(*pending, return_exceptions=True)
            for task in done:
                task.result()
        await socket.close()
    except WebSocketDisconnect:
        pass
    except Exception as error:
        refused = failed = "invalid_subscription_key" if getattr(error, "status_code", None) in (401, 403) else "unavailable"
        log.warning("speech stream failed: %s", type(error).__name__)
        try:
            await fatal(socket, refused, "Voice input is unavailable.")
        except (RuntimeError, WebSocketDisconnect):
            pass  # the browser has already gone
    finally:
        if clean:
            clean.close()  # its memory is large and must not wait for the garbage collector
        note(seconds=round(time.monotonic() - started, 1))
        flow("stt-stream", meter=m, language_code=language_code, outcome="error" if failed else "ok", **({"error": failed} if failed else {}))
