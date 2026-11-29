"""platform-and-privacy: Logging. Every flow reaches the Docker log (stdout) with its text; no images, audio or keys."""
import logging

import pytest
from fastapi.testclient import TestClient

from app import guard, health, logs, main, strips, tts

client = TestClient(main.app)
ORIGIN = {"origin": "http://testserver"}
SECRET = "secret-key-4410"
ENTRY = {"at": 1764400000000, "turnId": 3, "stage": "turn", "durationMs": 812, "outcome": "ok",
         "detail": {"heard": "When does Dolo 650 expire?", "lang": "en"}}


@pytest.fixture(autouse=True)
def clean(monkeypatch, caplog):
    for name in ["SARVAM_API_KEY", "ROBOFLOW_PRIVATE_API_KEY", "ROBOFLOW_MODEL_ID", "POCKET_DETECTOR", "ROBOFLOW_CLASS_MAP"]:
        monkeypatch.delenv(name, raising=False)
    for service in health.SERVICES:
        monkeypatch.setitem(health.health, service, {"state": "unchecked"})
    logs.log_batches.clear()
    guard.cloud_calls.clear()
    tts.tts_calls.clear()
    caplog.set_level(logging.INFO, logger="voai")


def lines(caplog, start):
    return [r.getMessage() for r in caplog.records if r.getMessage().startswith(start)]


# ---------- Server flow logged ----------
def test_server_flow_logged(monkeypatch, caplog):
    monkeypatch.setenv("SARVAM_API_KEY", SECRET)

    async def fake(key, text, language_code, pace):
        return ["UklGRgAAAAA="]

    monkeypatch.setattr(tts, "ask_sarvam_tts", fake)
    client.post("/api/tts", json={"text": "Dolo 650 expires in May 2030.", "lang": "en"})
    assert lines(caplog, "http POST /api/tts 200")
    [flow] = lines(caplog, "flow=tts")
    assert "Dolo 650 expires in May 2030." in flow and '"audio_bytes": 9' in flow
    assert "UklGRgAAAAA=" not in caplog.text and SECRET not in caplog.text


def test_every_api_request_gets_a_line_with_status_and_duration(caplog):
    client.get("/api/status")
    client.post("/api/vision/fallback", json={"imageJpeg": "aGk="}, headers={"origin": "http://elsewhere.example"})
    assert lines(caplog, "http GET /api/status 200")
    assert lines(caplog, "http POST /api/vision/fallback 403"), "refused requests are logged too"
    assert all(line.endswith("ms") for line in lines(caplog, "http "))


# ---------- No images, audio or keys ----------
def test_no_images_audio_or_keys(monkeypatch, caplog):
    monkeypatch.setenv("ROBOFLOW_PRIVATE_API_KEY", SECRET)
    monkeypatch.setenv("ROBOFLOW_MODEL_ID", "a/1")
    image = "QUJD" * 300  # 900 bytes
    monkeypatch.setattr(strips, "infer_strip", lambda img, model_id: {"predictions": [
        {"class": "pill_present", "x": 10, "y": 10, "width": 4, "height": 4, "confidence": 0.9}]})
    client.post("/api/vision/fallback", json={"imageJpeg": image})
    [flow] = lines(caplog, "flow=strip")
    assert '"image_bytes": 900' in flow and '"count": 1' in flow
    assert image not in caplog.text and SECRET not in caplog.text


# ---------- Browser flow logged / Log request refused ----------
def test_browser_flow_logged(caplog):
    reply = client.post("/api/log", json={"entries": [ENTRY, {**ENTRY, "stage": "camera", "outcome": "error", "code": "NotAllowedError"}]}, headers=ORIGIN)
    assert reply.status_code == 204
    browser = lines(caplog, "browser ")
    assert len(browser) == 2 and "When does Dolo 650 expire?" in browser[0] and '"stage": "camera"' in browser[1]


def test_log_request_refused(caplog):
    too_many = client.post("/api/log", json={"entries": [ENTRY] * 51}, headers=ORIGIN)
    too_long = client.post("/api/log", json={"entries": [{**ENTRY, "detail": {"heard": "x" * 4000}}]}, headers=ORIGIN)
    elsewhere = client.post("/api/log", json={"entries": [ENTRY]}, headers={"origin": "http://elsewhere.example"})
    empty = client.post("/api/log", json={"entries": []}, headers=ORIGIN)
    assert (too_many.status_code, too_long.status_code, elsewhere.status_code, empty.status_code) == (422, 422, 403, 422)
    assert not lines(caplog, "browser ")


def test_log_flood_refused(caplog):
    codes = [client.post("/api/log", json={"entries": [ENTRY]}, headers=ORIGIN).status_code for _ in range(logs.LOG_BATCHES_PER_MINUTE + 1)]
    assert codes[-1] == 429 and codes.count(204) == logs.LOG_BATCHES_PER_MINUTE
    assert len(lines(caplog, "browser ")) == logs.LOG_BATCHES_PER_MINUTE
