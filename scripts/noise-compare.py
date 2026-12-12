"""Transcribes a recording with and without the noise filter, to decide whether DENOISE should be on.

    backend/.venv/bin/python scripts/noise-compare.py recording.wav --model gtcrn_simple.onnx [--language hi-IN]

The recording is a 16 kHz, 16-bit, mono WAV. The model is the one in backend/Dockerfile. Needs SARVAM_API_KEY
in the environment, sends the recording to Sarvam and is billed as two transcriptions.
"""
import argparse
import asyncio
import base64
import os
import sys
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from app import noise, speech  # noqa: E402

FRAME = 1600  # samples: 100 ms, as the apps send it
PACE_S = 0.1  # sent as fast as it was spoken
WAIT_S = 5.0  # for the last transcript


async def transcribe(key: str, language: str, frames: list) -> str:
    from sarvamai import RealtimeAudioInput, RealtimeEnd

    heard = []
    async with speech.connect_sarvam(key, **speech.stt_options(language)) as upstream:
        async def receive():
            async for message in upstream:
                if isinstance(message, bytes):
                    continue
                data = message if isinstance(message, dict) else message.dict()
                if data.get("event") == "transcript.final":
                    heard.append(data.get("text", ""))
                elif data.get("event") == "error":
                    print("Sarvam:", data.get("message"), file=sys.stderr)

        receiving = asyncio.create_task(receive())
        for frame in frames:
            await upstream.send_realtime_audio_input(RealtimeAudioInput(audio=frame))
            await asyncio.sleep(PACE_S)
        await upstream.send_realtime_end(RealtimeEnd())
        await asyncio.wait([receiving], timeout=WAIT_S)
        receiving.cancel()
    return " ".join(heard)


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("recording")
    parser.add_argument("--model", default=str(noise.MODEL_PATH))
    parser.add_argument("--language", default="auto")
    args = parser.parse_args(argv)
    key = os.environ.get("SARVAM_API_KEY", "").strip()
    if not key:
        raise SystemExit("Set SARVAM_API_KEY.")
    with wave.open(args.recording, "rb") as recording:
        if (recording.getframerate(), recording.getsampwidth(), recording.getnchannels()) != (16000, 2, 1):
            raise SystemExit("The recording must be 16 kHz, 16-bit, mono.")
        frames = [base64.b64encode(pcm).decode() for pcm in iter(lambda: recording.readframes(FRAME), b"")]
    noise.MODEL_PATH = Path(args.model)
    os.environ["DENOISE"] = "on"
    clean = noise.new_filter()
    if not clean:
        raise SystemExit("The filter could not be loaded: check --model and that sherpa-onnx is installed.")
    filtered = [sent for frame in frames if (sent := clean(frame))]
    if rest := clean.flush():
        filtered.append(rest)
    async def both():  # one event loop: the Sarvam client is shared
        for name, audio in (("as recorded:", frames), ("filtered:   ", filtered)):
            print(name, await transcribe(key, args.language, audio))

    asyncio.run(both())


if __name__ == "__main__":
    main()
