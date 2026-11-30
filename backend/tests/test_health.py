"""service-health-checks: Service health checks, Health check settings, App follows service health."""
import asyncio
import logging
import time

import httpx
import pytest
from fastapi.testclient import TestClient

from app import config, health, main, ocr, strips, tts

KEYS = {"roboflow": "ROBOFLOW_PRIVATE_API_KEY", "google": "GOOGLE_CLOUD_VISION_API_KEY", "sarvam": "SARVAM_API_KEY"}
SECRET = "secret-key-7731"


@pytest.fixture(autouse=True)
def clean(monkeypatch, caplog):
    for name in [*KEYS.values(), "ROBOFLOW_MODEL_ID", "TEXT_READER", "POCKET_DETECTOR", "CONVERSATION",
                 "HEALTH_CHECK_POLICY", "HEALTH_CHECK_TIMEOUT_S"]:
        monkeypatch.delenv(name, raising=False)
    for service in health.SERVICES:
        monkeypatch.setitem(health.health, service, {"state": "unchecked"})
    config.warned.clear()
    tts.tts_calls.clear()
    ocr.ocr_calls.clear()
    caplog.set_level(logging.INFO, logger="voai")


def fakes(monkeypatch, behaviour=None):
    """Each check counts its calls and does what `behaviour` says for that service (nothing means it works)."""
    calls = {s: 0 for s in health.SERVICES}
    behaviour = behaviour or {}

    def make(service):
        async def check(key):
            calls[service] += 1
            assert key == SECRET
            await behaviour.get(service, lambda: asyncio.sleep(0))()
        return check

    for service in health.SERVICES:
        monkeypatch.setitem(health.CHECKS, service, make(service))
    return calls


def all_keys(monkeypatch):
    for name in KEYS.values():
        monkeypatch.setenv(name, SECRET)


def wait_for_round(timeout=3.0):
    end = time.monotonic() + timeout
    while any(state == "unchecked" for state in health.states().values()) and time.monotonic() < end:
        time.sleep(0.01)


# ---------- Service health checks ----------
def test_start_up_not_blocked(monkeypatch):
    all_keys(monkeypatch)
    monkeypatch.setenv("HEALTH_CHECK_TIMEOUT_S", "5")
    fakes(monkeypatch, {"sarvam": lambda: asyncio.sleep(5)})
    started = time.monotonic()
    with TestClient(main.app) as client:
        reply = client.get("/api/status")
        assert reply.status_code == 200 and time.monotonic() - started < 2
        assert reply.json()["health"]["sarvam"] == "unchecked"


def test_checked_once_at_start(monkeypatch):
    all_keys(monkeypatch)
    calls = fakes(monkeypatch)
    with TestClient(main.app) as client:
        wait_for_round()
        for _ in range(5):
            client.get("/api/status")
        assert calls == {"roboflow": 1, "google": 1, "sarvam": 1}
        assert client.get("/api/status").json()["health"] == {"roboflow": "ok", "google": "ok", "sarvam": "ok"}


def test_key_not_set(monkeypatch):
    calls = fakes(monkeypatch)
    asyncio.run(health.run_checks())
    assert health.states() == {"roboflow": "not_set", "google": "not_set", "sarvam": "not_set"}
    assert calls == {"roboflow": 0, "google": 0, "sarvam": 0}


def test_service_working(monkeypatch, caplog):
    all_keys(monkeypatch)
    fakes(monkeypatch)
    asyncio.run(health.run_checks())
    assert health.health["google"]["state"] == "ok" and isinstance(health.health["google"]["ms"], int)
    assert any(r.levelno == logging.INFO and "health service=google state=ok" in r.getMessage() for r in caplog.records)


def test_service_down(monkeypatch, caplog):
    all_keys(monkeypatch)
    monkeypatch.setenv("HEALTH_CHECK_TIMEOUT_S", "0.05")

    async def refused():
        raise httpx.HTTPStatusError("no", request=httpx.Request("GET", "https://x"), response=httpx.Response(401))

    async def broken():
        raise ConnectionError("down")

    fakes(monkeypatch, {"roboflow": refused, "google": lambda: asyncio.sleep(1), "sarvam": broken})
    asyncio.run(health.run_checks())
    assert {s: (health.health[s]["state"], health.health[s]["code"]) for s in health.SERVICES} == {
        "roboflow": ("down", "http_401"), "google": ("down", "timeout"), "sarvam": ("down", "ConnectionError")}
    warnings = [r.getMessage() for r in caplog.records if r.levelno == logging.WARNING]
    assert sum("state=down" in w for w in warnings) == 3
    assert TestClient(main.app).get("/api/status").status_code == 200, "the app keeps running"


def test_no_key_in_the_log(monkeypatch, caplog):
    all_keys(monkeypatch)

    async def refused():
        raise httpx.HTTPStatusError("no", request=httpx.Request("GET", f"https://api.roboflow.com/?api_key={SECRET}"),
                                    response=httpx.Response(403))

    fakes(monkeypatch, {"roboflow": refused})
    asyncio.run(health.run_checks())
    assert SECRET not in caplog.text and "api_key" not in caplog.text


def test_google_check_reads_one_tiny_image_with_the_key_in_a_header(monkeypatch):
    seen = {}

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, json, headers):
            seen.update(url=url, body=json, headers=headers)
            return httpx.Response(200, json={"responses": [{}]}, request=httpx.Request("POST", url))

    monkeypatch.setattr(health.httpx, "AsyncClient", FakeClient)
    asyncio.run(health.check_google(SECRET))
    assert seen["url"] == ocr.VISION_URL and seen["headers"] == {"X-Goog-Api-Key": SECRET}
    assert seen["body"]["requests"][0]["image"]["content"] == health.BLANK_PNG and SECRET not in seen["url"]


# ---------- Health check settings ----------
def test_keys_only_policy(monkeypatch):
    monkeypatch.setenv("HEALTH_CHECK_POLICY", "keys")
    monkeypatch.setenv("SARVAM_API_KEY", SECRET)
    calls = fakes(monkeypatch)
    asyncio.run(health.run_checks())
    assert health.states() == {"roboflow": "not_set", "google": "not_set", "sarvam": "unchecked"}
    assert sum(calls.values()) == 0


def test_checks_off(monkeypatch, caplog):
    monkeypatch.setenv("HEALTH_CHECK_POLICY", "off")
    all_keys(monkeypatch)
    calls = fakes(monkeypatch)
    asyncio.run(health.run_checks())
    assert sum(calls.values()) == 0 and set(health.states().values()) == {"unchecked"}
    assert "health checks off" in caplog.text
    monkeypatch.setenv("GOOGLE_CLOUD_VISION_API_KEY", SECRET)
    assert TestClient(main.app).get("/api/status").json()["textReader"] == "google", "used as it is today"


def test_invalid_setting(monkeypatch, caplog):
    monkeypatch.setenv("HEALTH_CHECK_POLICY", "sometimes")
    monkeypatch.setenv("HEALTH_CHECK_TIMEOUT_S", "soon")
    monkeypatch.setenv("SARVAM_API_KEY", SECRET)
    calls = fakes(monkeypatch)
    asyncio.run(health.run_checks())
    asyncio.run(health.run_checks())
    assert calls["sarvam"] == 2, "live, the default, was used"
    assert health.timeout_s() == 10.0
    warnings = [r.getMessage() for r in caplog.records if r.levelno == logging.WARNING]
    assert sum("HEALTH_CHECK_POLICY=sometimes" in w for w in warnings) == 1
    assert sum("HEALTH_CHECK_TIMEOUT_S=soon" in w for w in warnings) == 1


# ---------- App follows service health ----------
def test_status_reports_health(monkeypatch):
    all_keys(monkeypatch)
    monkeypatch.setitem(health.health, "google", {"state": "down", "code": "http_403"})
    reply = TestClient(main.app).get("/api/status")
    assert reply.json()["health"] == {"roboflow": "unchecked", "google": "down", "sarvam": "unchecked"}
    assert SECRET not in reply.text


def test_cloud_vision_down(monkeypatch):
    monkeypatch.setenv("GOOGLE_CLOUD_VISION_API_KEY", SECRET)
    monkeypatch.setitem(health.health, "google", {"state": "down"})

    async def never(*args):
        raise AssertionError("Google must not be called")

    monkeypatch.setattr(ocr, "ask_vision", never)
    client = TestClient(main.app)
    assert client.get("/api/status").json()["textReader"] == "device"
    assert client.post("/api/ocr", json={"images": ["aGk="]}).json() == {"error": "down"}


def test_roboflow_down(monkeypatch):
    monkeypatch.setenv("ROBOFLOW_PRIVATE_API_KEY", SECRET)
    monkeypatch.setenv("ROBOFLOW_MODEL_ID", "a/1")
    client = TestClient(main.app)
    assert client.get("/api/status").json()["visionFallback"] is True
    monkeypatch.setitem(health.health, "roboflow", {"state": "down"})
    monkeypatch.setattr(strips, "infer_strip", lambda *a: (_ for _ in ()).throw(AssertionError("Roboflow must not be called")))
    assert client.get("/api/status").json()["visionFallback"] is False
    assert client.post("/api/vision/fallback", json={"imageJpeg": "aGk="}).json() == {"error": "down"}
    monkeypatch.setenv("POCKET_DETECTOR", "sam3")
    assert client.get("/api/status").json()["visionFallback"] is False


def test_sarvam_down(monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", SECRET)
    monkeypatch.setitem(health.health, "sarvam", {"state": "down"})

    async def never(*args):
        raise AssertionError("Sarvam must not be called")

    monkeypatch.setattr(tts, "ask_sarvam_tts", never)
    client = TestClient(main.app)
    status = client.get("/api/status").json()
    assert status["voice"] is False and status["agent"] is False
    assert client.post("/api/tts", json={"text": "hello", "lang": "en"}).json() == {"error": "unavailable"}
    assert client.post("/api/agent", json={"mode": "decide", "lang": "en", "text": "hi"}).json() == {"error": "down"}


def test_not_checked_yet(monkeypatch):
    all_keys(monkeypatch)
    monkeypatch.setenv("ROBOFLOW_MODEL_ID", "a/1")
    status = TestClient(main.app).get("/api/status").json()
    assert (status["voice"], status["agent"], status["visionFallback"], status["textReader"]) == (True, True, True, "google")
