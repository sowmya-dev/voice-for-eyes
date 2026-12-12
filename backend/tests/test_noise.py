"""noise-filter: off unless asked for, never in the way, and never between a voice and its label."""
import asyncio
import base64
import importlib.util
import json
import wave
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app import main, noise, speech, voices

ROOT = Path(__file__).parents[2]
client = TestClient(main.app)
ORIGIN = {"origin": "http://testserver"}
FRAME = np.full(1600, 1000, np.int16).tobytes()  # 100 ms
TAIL = np.full(10, 0.25, np.float32)


class Halving:
    """Stands in for the model: half as loud, with a little left over at the end."""

    def run(self, samples, rate):
        return SimpleNamespace(samples=samples * 0.5)

    def flush(self):
        return SimpleNamespace(samples=TAIL)


@pytest.fixture(autouse=True)
def settings(monkeypatch, tmp_path):
    monkeypatch.setenv("SARVAM_API_KEY", "k")
    monkeypatch.delenv("DENOISE", raising=False)
    monkeypatch.setattr(noise, "denoiser", Halving)
    (tmp_path / "there.onnx").write_bytes(b"")  # the stand-in never reads it
    monkeypatch.setattr(noise, "MODEL_PATH", tmp_path / "there.onnx")
    monkeypatch.setattr(noise, "active", set())


class Sarvam:
    """Keeps what it was sent; one transcript once the audio has ended."""

    def __init__(self):
        self.sent, self.ended = [], asyncio.Event()

    async def send_realtime_audio_input(self, message):
        self.sent.append(base64.b64decode(message.audio))

    async def send_realtime_end(self, message):
        self.sent.append("end")
        self.ended.set()

    async def __aiter__(self):
        yield {"event": "session.begin"}
        await self.ended.wait()
        yield {"event": "transcript.final", "text": "heard", "start_s": 0.0, "end_s": 2.0}


def connect_to(monkeypatch, *streams):
    waiting = list(streams)

    class Connection:
        async def __aenter__(self):
            return waiting.pop(0)

        async def __aexit__(self, *_):
            return False

    monkeypatch.setattr(speech, "connect_sarvam", lambda key, **options: Connection())


def relay(monkeypatch, frames, query=""):
    sarvam = Sarvam()
    connect_to(monkeypatch, sarvam)
    with client.websocket_connect(f"/ws/stt?language_code=en-IN{query}", headers=ORIGIN) as socket:
        socket.receive_json()
        for frame in frames:
            socket.send_text(json.dumps({"event": "audio_input", "audio": base64.b64encode(frame).decode()}))
        socket.send_text(json.dumps({"event": "end"}))
        socket.receive_json()
    return sarvam.sent


def test_without_the_setting_audio_goes_as_it_came(monkeypatch):
    assert relay(monkeypatch, [FRAME]) == [FRAME, "end"]


def test_with_the_setting_the_filtered_audio_is_sent(monkeypatch):
    monkeypatch.setenv("DENOISE", "on")
    sent = relay(monkeypatch, [FRAME, FRAME])
    assert [np.frombuffer(frame, np.int16)[0] for frame in sent[:2]] == [499, 499]
    assert len(sent[2]) == 2 * len(TAIL) and sent[3] == "end"


def test_voices_are_matched_on_the_audio_as_it_came(monkeypatch):
    monkeypatch.setenv("DENOISE", "on")
    examined = []
    monkeypatch.setattr(speech, "model", lambda: object())
    monkeypatch.setattr(voices, "signature", lambda pcm: examined.append(pcm) or np.eye(8)[1])
    voices.book.clear()
    sent = relay(monkeypatch, [FRAME] * 20, "&voices=abcdefgh12345678")
    voices.book.clear()
    assert examined == [FRAME * 20] and sent[0] != FRAME


def test_a_filter_that_fails_sends_the_audio_as_it_came(monkeypatch):
    ran = []

    class Broken(Halving):
        def run(self, samples, rate):
            ran.append(1)
            raise RuntimeError("no")

    monkeypatch.setenv("DENOISE", "on")
    monkeypatch.setattr(noise, "denoiser", Broken)
    assert relay(monkeypatch, [FRAME, FRAME]) == [FRAME, FRAME, "end"]
    assert ran == [1]  # tried once, then left alone


def test_without_a_model_the_audio_goes_as_it_came(monkeypatch, tmp_path):
    monkeypatch.setenv("DENOISE", "on")
    monkeypatch.setattr(noise, "MODEL_PATH", tmp_path / "none.onnx")
    assert relay(monkeypatch, [FRAME]) == [FRAME, "end"]


def test_the_setting_is_described():
    example = (ROOT / ".env.example").read_text(encoding="utf-8")
    assert "\nDENOISE=\n" in example and "noise-compare.py" in example


def test_the_script_prints_both_transcripts(monkeypatch, tmp_path, capsys):
    spec = importlib.util.spec_from_file_location("noise_compare", ROOT / "scripts/noise-compare.py")
    script = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(script)
    recording = tmp_path / "r.wav"
    with wave.open(str(recording), "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(16000)
        out.writeframes(FRAME * 2)
    plain, filtered = Sarvam(), Sarvam()
    connect_to(monkeypatch, plain, filtered)
    monkeypatch.setattr(script, "PACE_S", 0)
    script.main([str(recording), "--model", str(tmp_path / "there.onnx")])
    printed = capsys.readouterr().out
    assert "as recorded: heard" in printed and "filtered:    heard" in printed
    assert plain.sent == [FRAME, FRAME, "end"] and filtered.sent[0] != FRAME


# ---------- found by the stress test of 2026-12-12 ----------
def test_a_closed_stream_lets_its_filter_go(monkeypatch):
    monkeypatch.setenv("DENOISE", "on")
    relay(monkeypatch, [FRAME])
    assert not noise.active


def test_only_so_many_streams_are_filtered_at_once(monkeypatch):
    monkeypatch.setenv("DENOISE", "on")
    monkeypatch.setattr(noise, "MAX_FILTERS", 1)
    first = noise.new_filter()
    assert first and noise.new_filter() is None
    first.close()
    assert noise.new_filter()


def test_an_odd_byte_does_not_turn_the_filter_off(monkeypatch):
    monkeypatch.setenv("DENOISE", "on")
    sent = relay(monkeypatch, [FRAME + b"\x07", FRAME])
    assert [np.frombuffer(frame, np.int16)[0] for frame in sent[:2]] == [499, 499]
