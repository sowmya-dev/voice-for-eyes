"""speaker-labels: each finished sentence says which voice spoke it, and no voice leaves memory."""
import asyncio
import base64
import builtins
import json
import logging
import time
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app import main, speech, voices

client = TestClient(main.app)
ORIGIN = {"origin": "http://testserver"}
ID = "&voices=abcdefgh12345678"
SECOND = 32000  # bytes of 16 kHz PCM16
FRAME = 3200


def person(n: int, seconds: float = 2) -> bytes:
    """Stands in for n's voice: the stand-in model below reads who it is from the first byte."""
    return bytes([n, 0]) * int(seconds * SECOND / 2)


@pytest.fixture(autouse=True)
def stand_in_model(monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "k")
    voices.book.clear()
    voices.model.cache_clear()
    monkeypatch.setattr(speech, "model", lambda: object())
    monkeypatch.setattr(voices, "signature", lambda pcm: np.eye(8)[pcm[0]])
    yield
    voices.book.clear()
    voices.model.cache_clear()


def stream(monkeypatch, sentences, query=ID):
    """Sends the sentences as audio and returns what Sarvam was asked and the finals the app gets."""
    audio = b"".join(sentences)
    frames = [audio[i:i + FRAME] for i in range(0, len(audio), FRAME)]
    asked = {}

    class Sarvam:
        def __init__(self):
            self.count, self.all_heard = 0, asyncio.Event()

        async def send_realtime_audio_input(self, message):
            self.count += 1
            if self.count == len(frames):
                self.all_heard.set()

        async def __aiter__(self):
            yield {"event": "session.begin"}
            await self.all_heard.wait()
            start = 0.0
            for i, sentence in enumerate(sentences):
                end = start + len(sentence) / SECOND
                yield {"event": "transcript.final", "utterance_idx": i, "text": f"sentence {i}", "start_s": start, "end_s": end}
                start = end

    class Connection:
        async def __aenter__(self):
            return Sarvam()

        async def __aexit__(self, *_):
            return False

    def connect(key, **options):
        asked.update(options)
        return Connection()

    monkeypatch.setattr(speech, "connect_sarvam", connect)
    with client.websocket_connect(f"/ws/stt?language_code=en-IN{query}", headers=ORIGIN) as socket:
        socket.receive_json()
        for frame in frames:
            socket.send_text(json.dumps({"event": "audio_input", "audio": base64.b64encode(frame).decode()}))
        return asked, [socket.receive_json() for _ in sentences]


def labels(finals):
    return [final.get("speaker") for final in finals]


def test_same_voice_gets_the_same_label(monkeypatch):
    asked, finals = stream(monkeypatch, [person(1), person(1)])
    assert asked["return_timestamps"] == "true"
    assert labels(finals) == ["1", "1"]


def test_another_voice_gets_another_label(monkeypatch):
    assert labels(stream(monkeypatch, [person(1), person(2), person(1)])[1]) == ["1", "2", "1"]


def test_a_sentence_too_short_to_judge_has_no_label(monkeypatch):
    examined = []  # labelling swallows errors, so a raising stand-in would prove nothing
    monkeypatch.setattr(voices, "signature", lambda pcm: examined.append(pcm) or np.eye(8)[1])
    assert labels(stream(monkeypatch, [person(1, 1.4)])[1]) == [None]
    assert not examined


def test_the_label_is_kept_across_a_reconnect(monkeypatch):
    assert labels(stream(monkeypatch, [person(1), person(2)])[1]) == ["1", "2"]
    assert labels(stream(monkeypatch, [person(2)])[1]) == ["2"]


def test_without_an_id_no_voice_is_examined(monkeypatch):
    def never(*_):
        raise AssertionError("must not be called")

    monkeypatch.setattr(voices, "signature", never)
    monkeypatch.setattr(speech, "model", never)
    for query in ("", "&voices=short", "&voices=has%20a%20space%20in%20it%20here"):
        asked, finals = stream(monkeypatch, [person(1)], query)
        assert "return_timestamps" not in asked and "speaker" not in finals[0]


def test_the_contract_describes_the_id_and_the_label():
    contract = (Path(__file__).parents[2] / "docs/api/contract.md").read_text(encoding="utf-8")
    assert "voices=" in contract and '"speaker"?' in contract


def test_nothing_is_written_or_logged(monkeypatch, caplog):
    real_open = builtins.open

    def reading_only(file, mode="r", *args, **kwargs):
        assert not set(mode) & set("wax+"), f"wrote {file}"
        return real_open(file, mode, *args, **kwargs)

    monkeypatch.setattr(builtins, "open", reading_only)
    caplog.set_level(logging.DEBUG, logger="voai")
    assert labels(stream(monkeypatch, [person(1)])[1]) == ["1"]
    logged = caplog.text
    assert base64.b64encode(person(1))[:40].decode() not in logged and "0., 1." not in logged and ID[8:] not in logged


def match(voice_id, n):
    return voices.match(voice_id, np.eye(8)[n])


def test_an_idle_id_is_forgotten(monkeypatch):
    async def run():
        monkeypatch.setattr(voices, "IDLE_S", 0.05)
        match("a", 1)
        await asyncio.sleep(0.03)
        match("a", 1)  # used again: the ten minutes start over
        await asyncio.sleep(0.03)
        assert "a" in voices.book
        await asyncio.sleep(0.05)
        assert "a" not in voices.book

    asyncio.run(run())


def test_four_voices_to_an_id_and_a_hundred_ids(monkeypatch):
    async def run():
        assert [match("a", n) for n in (1, 2, 3, 4, 5, 1)] == ["1", "2", "3", "4", None, "1"]
        for i in range(99):
            match(f"id{i}", 1)
        match("a", 1)  # used again, so id0 is now the oldest
        match("one more", 1)
        assert len(voices.book) == 100 and "a" in voices.book and "id0" not in voices.book

    asyncio.run(run())


def test_a_voice_is_matched_by_how_close_it_is():
    async def run():
        def at(cosine):
            return np.array([cosine, (1 - cosine ** 2) ** 0.5])

        assert voices.match("a", at(1.0)) == "1"
        assert voices.match("a", at(0.62)) == "1"
        assert voices.match("a", at(-0.5)) == "2"

    asyncio.run(run())


def test_timestamps_still_find_the_audio_after_the_first_minute_is_dropped():
    recent = voices.Recent()
    for second in range(61):
        recent.add(bytes([second, 0]) * (SECOND // 2))
    assert recent.between(60.0, 61.0) == bytes([60, 0]) * (SECOND // 2)
    assert recent.between(0.0, 1.0) == b""
    assert len(recent.audio) == 60 * SECOND


def test_a_model_that_fails_leaves_the_sentence_as_it_came(monkeypatch):
    def broken(pcm):
        raise RuntimeError("no")

    monkeypatch.setattr(voices, "signature", broken)
    final = stream(monkeypatch, [person(1)])[1][0]
    assert final["text"] == "sentence 0" and "speaker" not in final


def test_a_model_that_is_slow_is_not_waited_for(monkeypatch):
    def slow(pcm):
        time.sleep(0.3)
        return np.eye(8)[1]

    monkeypatch.setattr(voices, "signature", slow)
    monkeypatch.setattr(voices, "LABEL_TIMEOUT_S", 0.05)
    final = stream(monkeypatch, [person(1)])[1][0]
    assert final["text"] == "sentence 0" and "speaker" not in final and not voices.book


def test_without_a_model_speech_works_as_before(monkeypatch, tmp_path):
    monkeypatch.setattr(voices, "MODEL_PATH", tmp_path / "none.onnx")
    monkeypatch.setattr(speech, "model", voices.model)
    asked, finals = stream(monkeypatch, [person(1)])
    assert "return_timestamps" not in asked and finals[0]["text"] == "sentence 0" and "speaker" not in finals[0]


# ---------- found by the stress test of 2026-12-12 ----------
def test_only_the_start_of_a_long_sentence_is_examined(monkeypatch):
    lengths = []
    monkeypatch.setattr(voices, "signature", lambda pcm: lengths.append(len(pcm)) or np.eye(8)[1])
    assert labels(stream(monkeypatch, [person(1, 20)])[1]) == ["1"]
    assert lengths == [5 * SECOND]


@pytest.mark.parametrize("start", [float("nan"), float("inf"), "soon", [1], {}])
def test_a_timestamp_that_makes_no_sense_only_loses_the_label(monkeypatch, start):
    real = speech.Recent.between
    monkeypatch.setattr(speech.Recent, "between", lambda self, _, end_s: real(self, start, end_s))
    final = stream(monkeypatch, [person(1)])[1][0]
    assert final["text"] == "sentence 0" and "speaker" not in final


def test_an_odd_byte_does_not_put_the_audio_out_of_step():
    recent = voices.Recent()
    recent.add(b"\x07")
    recent.add(person(3, 1))
    assert recent.between(0, 1) == person(3, 1)


def test_the_id_is_not_written_to_the_server_log(caplog):
    logger = logging.getLogger("uvicorn.error")
    caplog.set_level(logging.INFO, logger="uvicorn.error")
    logger.info('%s - "WebSocket %s" [accepted]', "1.2.3.4", "/ws/stt?language_code=auto&voices=abcdefgh12345678")
    assert "abcdefgh" not in caplog.text and "language_code=auto" in caplog.text


def test_messages_are_limited_and_the_web_server_keeps_the_id_out_of_its_log():
    root = Path(__file__).parents[2]
    command = (root / "backend/Dockerfile").read_text().split("CMD [")[-1]
    assert '"--ws-max-size", "131072"' in command and '"--ws-max-queue", "8"' in command
    assert '"--ws-per-message-deflate", "false"' in command
    location = (root / "nginx.conf").read_text().split("location /ws/")[1].split("}")[0]
    assert "access_log off;" in location
