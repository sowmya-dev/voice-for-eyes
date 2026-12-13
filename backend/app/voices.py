"""Tells speakers apart by their voice. Signatures are kept in memory only, never written or logged (speaker-labels)."""
import asyncio
from functools import lru_cache
from pathlib import Path

import numpy as np

from .config import log

MODEL_PATH = Path(__file__).resolve().parent.parent / "models" / "voice.onnx"  # fetched by the Dockerfile
RATE = 16000
KEEP_BYTES = 60 * RATE * 2  # 16-bit audio
MIN_BYTES = int(1.5 * RATE) * 2  # a shorter sentence cannot be judged
MAX_BYTES = 5 * RATE * 2  # the start of a long sentence is enough, and more would take too long
# shortcut: tried on computer voices only, tune with real ones
SAME_VOICE = 0.6  # cosine
MAX_VOICES = 4
MAX_IDS = 100
IDLE_S = 600
LABEL_TIMEOUT_S = 0.5

book: dict = {}  # id -> (a summed signature per voice, the timer that forgets the id); least recently used first


class Recent:
    """The last minute of one stream's audio, found again by Sarvam's start_s and end_s."""

    def __init__(self):
        self.audio, self.dropped = bytearray(), 0

    def restart(self) -> None:
        """A new stream took over: its times start at nought."""
        self.__init__()

    def add(self, pcm: bytes) -> None:
        self.audio += pcm[:len(pcm) // 2 * 2]  # whole samples, or everything after would be out of step
        extra = len(self.audio) - KEEP_BYTES
        if extra > 0:
            del self.audio[:extra]
            self.dropped += extra

    def between(self, start_s: float, end_s: float) -> bytes:
        start, end = (max(int(at * RATE) * 2 - self.dropped, 0) for at in (start_s, end_s))
        return bytes(self.audio[start:end])


@lru_cache(maxsize=1)
def model():
    """The voice model, or None when it cannot be loaded."""
    if not MODEL_PATH.is_file():
        log.warning("no voice model: speakers are not labelled")
        return None
    try:
        import sherpa_onnx

        return sherpa_onnx.SpeakerEmbeddingExtractor(
            sherpa_onnx.SpeakerEmbeddingExtractorConfig(model=str(MODEL_PATH), num_threads=1))
    except Exception as error:
        log.warning("the voice model did not load: %s", type(error).__name__)
        return None


def signature(pcm: bytes) -> np.ndarray:
    extractor = model()
    stream = extractor.create_stream()
    stream.accept_waveform(RATE, np.frombuffer(pcm, np.int16).astype(np.float32) / 32768)
    stream.input_finished()
    return np.array(extractor.compute(stream))


def match(voice_id: str, found: np.ndarray) -> str | None:
    """The label "1" to "4" of this voice among the id's voices, or None for a fifth."""
    known, timer = book.pop(voice_id, (None, None))
    if timer:
        timer.cancel()
    else:
        known = []
        if len(book) >= MAX_IDS:
            book.pop(next(iter(book)))[1].cancel()
    found = found / np.linalg.norm(found)
    scores = [float(found @ (total / np.linalg.norm(total))) for total in known]
    best = max(range(len(scores)), key=scores.__getitem__, default=None)
    if best is not None and scores[best] >= SAME_VOICE:
        known[best] = known[best] + found
    elif len(known) < MAX_VOICES:
        known.append(found)
        best = len(known) - 1
    else:
        best = None
    book[voice_id] = (known, asyncio.get_running_loop().call_later(IDLE_S, book.pop, voice_id, None))
    return None if best is None else str(best + 1)


async def label(voice_id: str, pcm: bytes) -> str | None:
    """Never in the way: a failure or a slow model means no label."""
    if len(pcm) < MIN_BYTES:
        return None
    try:
        found = await asyncio.wait_for(asyncio.to_thread(signature, pcm[:MAX_BYTES]), LABEL_TIMEOUT_S)
        return match(voice_id, found)
    except Exception as error:
        log.warning("voice labelling failed: %s", type(error).__name__)
        return None
