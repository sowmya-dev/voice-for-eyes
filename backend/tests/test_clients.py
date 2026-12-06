"""shared-clients-and-timeouts: One client per service for the app's life, Label read time limit."""
import asyncio
import logging

import httpx
import pytest
from fastapi.testclient import TestClient

from app import agent, config, main, speech
from app.clients import HttpClient, SarvamClient, close_all


@pytest.fixture(autouse=True)
def clean(monkeypatch, caplog):
    for name in ["SARVAM_API_KEY", "CONVERSATION", "AGENT_LABEL_TIMEOUT_S"]:
        monkeypatch.delenv(name, raising=False)
    agent.agent_calls.clear()
    config.warned.clear()
    caplog.set_level(logging.INFO, logger="voai")


# ---------- One client per service for the app's life ----------
def test_calls_share_one_client():
    assert HttpClient.get() is HttpClient.get()
    first = SarvamClient.get("key-a")
    assert SarvamClient.get("key-a") is first and SarvamClient.get() is first
    # Sarvam's client runs on the shared pool, so it opens no pool of its own.
    assert first._client_wrapper.httpx_client.httpx_client is HttpClient.get()


def test_a_second_call_opens_no_new_connection():
    opened = []

    def handler(request):
        opened.append(request.url.path)
        return httpx.Response(200, json={})

    HttpClient.use(httpx.AsyncClient(transport=httpx.MockTransport(handler)))

    async def twice():
        await HttpClient.get().post("https://example.test/a", json={})
        await HttpClient.get().post("https://example.test/b", json={})

    asyncio.run(twice())
    assert opened == ["/a", "/b"] and HttpClient.get() is HttpClient.get()


def test_built_on_first_use(monkeypatch):
    built = []
    monkeypatch.setattr(HttpClient, "build", classmethod(lambda cls: built.append(1) or object()))
    with TestClient(main.app) as client:  # the app starts with no keys and builds nothing
        assert client.get("/api/status").status_code == 200
        assert built == [] and HttpClient._instance is None
    HttpClient.get()
    HttpClient.get()
    assert built == [1]


def test_closed_at_shutdown():
    closed = []

    class Pool:
        async def aclose(self):
            closed.append("pool")

    HttpClient.use(Pool())
    with TestClient(main.app):
        pass
    assert closed == ["pool"] and HttpClient._instance is None
    asyncio.run(close_all())  # closing again, with nothing built, is harmless


def test_replaced_in_a_test_then_restored():
    double = object()
    HttpClient.use(double)
    assert HttpClient.get() is double
    HttpClient.reset()
    fresh = HttpClient.get()
    assert fresh is not double and isinstance(fresh, httpx.AsyncClient)


def test_the_speech_stream_is_opened_per_session_on_the_shared_client():
    first = SarvamClient.get("key-a")
    one = speech.connect_sarvam("key-a", language_code="en-IN", model="saaras:v4")
    two = speech.connect_sarvam("key-a", language_code="en-IN", model="saaras:v4")
    assert one is not two  # a stream belongs to its session
    assert SarvamClient.get("key-a") is first


def test_a_changed_key_builds_a_new_sarvam_client():
    assert SarvamClient.get("key-a") is not SarvamClient.get("key-b")


# ---------- Label read time limit ----------
def timeouts(monkeypatch, seen):
    class Pool:
        async def post(self, url, headers, json, timeout):
            seen.append(timeout)
            return httpx.Response(200, json={"choices": [{"message": {"content": "{}"}}]}, request=httpx.Request("POST", url))

    HttpClient.use(Pool())


def test_label_read_has_its_own_limit(monkeypatch):
    seen = []
    timeouts(monkeypatch, seen)
    asyncio.run(agent.ask_sarvam("k", [], schema={"type": "object"}))
    asyncio.run(agent.ask_sarvam("k", []))
    assert seen == [agent.LABEL_TIMEOUT_S, agent.AGENT_TIMEOUT_S] and agent.AGENT_TIMEOUT_S == 4.0
    monkeypatch.setenv("AGENT_LABEL_TIMEOUT_S", "15")
    asyncio.run(agent.ask_sarvam("k", [], schema={"type": "object"}))
    assert seen[-1] == 15.0


def test_a_bad_label_limit_is_the_default_and_warned_once(monkeypatch, caplog):
    monkeypatch.setenv("AGENT_LABEL_TIMEOUT_S", "soon")
    assert agent.time_limit(True) == agent.time_limit(True) == agent.LABEL_TIMEOUT_S
    assert sum("AGENT_LABEL_TIMEOUT_S=soon" in m for m in caplog.messages) == 1


LABEL = {"mode": "label", "lang": "en", "lines": [{"text": "Dolo 650", "score": 0.9}]}


def label_request(monkeypatch, failure):
    monkeypatch.setenv("SARVAM_API_KEY", "k")

    async def fail(*args, **kwargs):
        raise failure

    monkeypatch.setattr(agent, "ask_sarvam", fail)
    return TestClient(main.app).post("/api/agent", json=LABEL)


def test_a_label_timeout_is_recorded_and_falls_back(monkeypatch, caplog):
    reply = label_request(monkeypatch, httpx.ReadTimeout("slow"))
    assert reply.json() == {"error": "unavailable"}
    assert [m for m in caplog.messages if "agent label timeout after 10s" in m]


def test_another_failure_is_not_called_a_timeout(monkeypatch, caplog):
    label_request(monkeypatch, httpx.ConnectError("down"))
    assert not [m for m in caplog.messages if "timeout" in m] and [m for m in caplog.messages if "agent label failed" in m]


# ---------- Recheck of a service found down ----------
from app import health  # noqa: E402


def recheck_setup(monkeypatch, behaviour):
    """Sarvam is down at start; `behaviour` says what each later check does. Returns the list of checked services."""
    checked = []
    for name in ["SARVAM_API_KEY", "GOOGLE_CLOUD_VISION_API_KEY", "ROBOFLOW_PRIVATE_API_KEY", "HEALTH_CHECK_POLICY"]:
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("SARVAM_API_KEY", "k")
    monkeypatch.setenv("GOOGLE_CLOUD_VISION_API_KEY", "k")
    for service in health.SERVICES:
        monkeypatch.setitem(health.health, service, {"state": "unchecked"})
    monkeypatch.setitem(health.health, "sarvam", {"state": "down", "code": "timeout"})
    monkeypatch.setitem(health.health, "google", {"state": "ok"})

    def make(service):
        async def check(key):
            checked.append(service)
            await behaviour(service)
        return check

    for service in health.SERVICES:
        monkeypatch.setitem(health.CHECKS, service, make(service))
    return checked


async def passes(service):
    return None


async def fails(service):
    raise RuntimeError("still down")


def run_for(seconds):
    async def go():
        task = asyncio.create_task(health.recheck_loop())
        await asyncio.sleep(seconds)
        if task.done():
            task.result()  # a loop that stopped early must have stopped cleanly
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)

    return asyncio.run(go())


def test_no_recheck_by_default(monkeypatch):
    checked = recheck_setup(monkeypatch, passes)
    monkeypatch.delenv("HEALTH_RECHECK_MINUTES", raising=False)
    run_for(0.1)
    assert checked == [] and health.is_down("sarvam")


@pytest.mark.parametrize("value", ["0", "-3", "soon"])
def test_a_bad_interval_means_no_recheck(monkeypatch, caplog, value):
    checked = recheck_setup(monkeypatch, passes)
    monkeypatch.setenv("HEALTH_RECHECK_MINUTES", value)
    run_for(0.1)
    assert checked == [] and health.is_down("sarvam")
    assert [m for m in caplog.messages if f"HEALTH_RECHECK_MINUTES={value}" in m]


def test_only_the_service_that_is_down_is_checked_again_and_used_once_it_passes(monkeypatch, caplog):
    checked = recheck_setup(monkeypatch, passes)
    monkeypatch.setenv("HEALTH_RECHECK_MINUTES", "0.001")  # 60 ms
    run_for(0.2)
    assert set(checked) == {"sarvam"}  # google was up: not checked
    assert health.states()["sarvam"] == "ok" and not health.is_down("sarvam")
    assert [m for m in caplog.messages if "health service=sarvam state=ok" in m and "recheck=true" in m]
    assert main.status()["voice"] is True  # the app uses it from the next request


def test_a_service_still_down_stays_down_with_one_line_per_round(monkeypatch, caplog):
    recheck_setup(monkeypatch, fails)
    monkeypatch.setenv("HEALTH_RECHECK_MINUTES", "0.001")
    run_for(0.1)  # one round at 60 ms
    assert health.is_down("sarvam")
    lines = [m for m in caplog.messages if "health service=sarvam state=down" in m and "recheck=true" in m]
    assert len(lines) == 1


def test_the_wait_is_cancelled_at_shutdown(monkeypatch):
    recheck_setup(monkeypatch, passes)
    monkeypatch.setenv("HEALTH_RECHECK_MINUTES", "60")
    ended = []
    real = health.recheck_loop

    async def watched():
        try:
            await real()
        except asyncio.CancelledError:
            ended.append("cancelled")
            raise

    monkeypatch.setattr(health, "recheck_loop", watched)
    with TestClient(main.app) as client:
        client.get("/api/status")  # the loop is now waiting out its 60 minutes
    assert ended == ["cancelled"]


# ---------- assistant-structure: Services as small classes ----------
def test_calls_go_through_the_service_classes(monkeypatch):
    from app import cloud, ocr

    seen = []

    class Fake:
        async def post(self, key, body, timeout=10.0):
            seen.append((key, timeout))
            return httpx.Response(200, json={"choices": [{"message": {"content": "{}"}}], "responses": []}, request=httpx.Request("POST", "https://x"))

    for module, name in ((agent, "SARVAM_CHAT"), (ocr, "VISION"), (cloud, "OPENROUTER")):
        monkeypatch.setattr(module, name, Fake())
    asyncio.run(agent.ask_sarvam("k1", []))
    asyncio.run(ocr.ask_vision("k2", ["img"]))
    asyncio.run(cloud.ask_openrouter("k3", "m", []))
    assert [key for key, _ in seen] == ["k1", "k2", "k3"]


def test_the_service_classes_post_with_their_own_key_header_on_the_shared_client():
    from app.clients import RestService

    seen = {}

    class Pool:
        async def post(self, url, json, headers, timeout):
            seen.update(url=url, headers=headers, timeout=timeout)
            return httpx.Response(200, json={})

    HttpClient.use(Pool())
    asyncio.run(RestService("https://example.test/x", lambda key: {"X-Key": key}).post("k", {}, timeout=3))
    assert seen == {"url": "https://example.test/x", "headers": {"X-Key": "k"}, "timeout": 3}


def test_one_text_reader_choice(monkeypatch):
    from app import ocr

    monkeypatch.setenv("GOOGLE_CLOUD_VISION_API_KEY", "k")
    assert ocr.text_reader() == "google"
    monkeypatch.setattr(ocr, "configured_reader", lambda: "device")  # the one place the choice is made
    assert ocr.text_reader() == "device"
    assert asyncio.run(ocr.read_label(ocr.OcrRequest(images=["a"]))) == {"error": "off"}
