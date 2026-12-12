"""Filters background noise from the speech sent to be recognised, when DENOISE=on (noise-filter)."""
import base64
from pathlib import Path

import numpy as np

from .config import env, log
from .voices import RATE

MODEL_PATH = Path(__file__).resolve().parent.parent / "models" / "denoise.onnx"  # GTCRN, fetched by the Dockerfile


def denoiser():
    import sherpa_onnx

    model = sherpa_onnx.OfflineSpeechDenoiserModelConfig(
        gtcrn=sherpa_onnx.OfflineSpeechDenoiserGtcrnModelConfig(model=str(MODEL_PATH)), num_threads=1)
    return sherpa_onnx.OnlineSpeechDenoiser(sherpa_onnx.OnlineSpeechDenoiserConfig(model=model))


def encode(result) -> str:
    samples = np.clip(np.asarray(result.samples, dtype=np.float32), -1, 1)
    return base64.b64encode((samples * 32767).astype(np.int16).tobytes()).decode()


class Filter:
    """One stream's filter: base64 PCM16 in and out. After a failure the audio passes as it came."""

    def __init__(self, stream):
        self.stream = stream

    def __call__(self, audio: str) -> str:
        if self.stream is None:
            return audio
        try:
            samples = np.frombuffer(base64.b64decode(audio, validate=True), np.int16).astype(np.float32) / 32768
            return encode(self.stream.run(samples, RATE))
        except Exception as error:
            log.warning("noise filter failed: %s", type(error).__name__)
            self.stream = None
            return audio

    def flush(self) -> str:
        """What the filter still holds when the audio ends."""
        try:
            return encode(self.stream.flush()) if self.stream else ""
        except Exception as error:
            log.warning("noise filter failed: %s", type(error).__name__)
            return ""


def new_filter() -> Filter | None:
    if env("DENOISE").lower() != "on":
        return None
    try:
        if not MODEL_PATH.is_file():  # sherpa-onnx can end the process on a missing model
            raise FileNotFoundError(MODEL_PATH)
        return Filter(denoiser())
    except Exception as error:
        log.warning("noise filter is off: %s", type(error).__name__)
        return None
