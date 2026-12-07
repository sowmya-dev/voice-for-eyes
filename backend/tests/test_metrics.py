"""flow-metrics: call metric, call cost, results per class, log sinks."""
import json
import logging

import pytest
from fastapi.testclient import TestClient

from app import config, guard, health, main, strips, tts
from app.metrics import RATES, meter, note

client = TestClient(main.app)


@pytest.fixture(autouse=True)
def clean(monkeypatch, caplog):
    for name in ["SARVAM_API_KEY", "ROBOFLOW_PRIVATE_API_KEY", "POCKET_DETECTOR", "LOG_SINKS", "LOG_SYSLOG_ADDRESS"]:
        monkeypatch.delenv(name, raising=False)
    for service in health.SERVICES:
        monkeypatch.setitem(health.health, service, {"state": "unchecked"})
    guard.cloud_calls.clear()
    tts.tts_calls.clear()
    caplog.set_level(logging.INFO, logger="voai")


def flow_of(caplog, name):
    [line] = [r.getMessage() for r in caplog.records if r.getMessage().startswith(f"flow={name} ")]
    return json.loads(line.split(" ", 1)[1])


def fake_tts(monkeypatch):
    async def fake(key, text, language_code, pace):
        return ["UklGRgAAAAA="]
    monkeypatch.setenv("SARVAM_API_KEY", "secret-key-4410")
    monkeypatch.setattr(tts, "ask_sarvam_tts", fake)


# ---------- Call metric ----------
def test_time_and_outcome_on_every_call(monkeypatch, caplog):
    fake_tts(monkeypatch)
    client.post("/api/tts", json={"text": "Take one.", "lang": "en"})
    line = flow_of(caplog, "tts")
    assert line["outcome"] == "ok" and isinstance(line["ms"], int)


def test_error_code_on_a_failure(caplog):
    client.post("/api/tts", json={"text": "Take one.", "lang": "en"})  # no key set
    line = flow_of(caplog, "tts")
    assert line["outcome"] == "error" and line["error"]


def test_no_secrets_in_the_line(monkeypatch, caplog):
    fake_tts(monkeypatch)
    client.post("/api/tts", json={"text": "Take one.", "lang": "en"})
    assert "secret-key-4410" not in caplog.text and "UklGRgAAAAA=" not in flow_of(caplog, "tts").values()


# ---------- Call cost ----------
def test_cost_from_a_rate(monkeypatch, caplog):
    fake_tts(monkeypatch)
    client.post("/api/tts", json={"text": "x" * 500, "lang": "en"})
    line = flow_of(caplog, "tts")
    price, per = RATES["sarvam-tts"]["units"]["characters"]
    assert line["characters"] == 500 and line["cost"] == pytest.approx(500 * price / per)
    assert line["cost_source"] == "rate" and line["currency"] == RATES["sarvam-tts"]["currency"]


def test_cost_reported_by_the_provider():
    m = meter("openrouter")
    note(tokens_in=10, tokens_out=5, cost=0.0007)
    fields = m.fields()
    assert fields["cost"] == 0.0007 and fields["cost_source"] == "reported" and fields["tokens_in"] == 10


def test_unverified_rate():
    m = meter("sarvam-chat")
    note(tokens_in=1000, tokens_out=1000)
    assert m.fields()["cost_source"] == "rate_unverified"


def test_cached_voice_costs_nothing(monkeypatch, caplog):
    fake_tts(monkeypatch)
    client.post("/api/tts", json={"text": "Take one.", "lang": "en"})
    caplog.clear()
    client.post("/api/tts", json={"text": "Take one.", "lang": "en"})
    line = flow_of(caplog, "tts")
    assert line["cached"] is True and "characters" not in line and "cost" not in line


def test_service_without_a_rate():
    m = meter("nobody")
    note(images=2)
    fields = m.fields()
    assert fields["images"] == 2 and fields["cost_source"] == "none" and "cost" not in fields


def test_note_outside_a_meter_does_nothing():
    from app import metrics
    metrics._current.set(None)
    note(images=1)  # no error


# ---------- Results per class ----------
def test_strip_counts_per_class(monkeypatch, caplog):
    async def fake(request):
        return {"strip": {"x": 1}, "full": [1] * 4, "empty": [1] * 6, "count": 4}
    monkeypatch.setattr(strips, "find_pockets", fake)
    client.post("/api/vision/fallback", json={"imageJpeg": "aGk="}, headers={"origin": "http://testserver"})
    line = flow_of(caplog, "strip")
    assert line["full"] == 4 and line["empty"] == 6 and line["count"] == 4


# ---------- Log sinks ----------
@pytest.fixture
def handlers():
    before = list(config.log.handlers)
    yield
    for handler in config.log.handlers[len(before):]:
        config.log.removeHandler(handler)


def test_docker_by_default(handlers):
    assert config.add_sinks() == []


def test_syslog_added(monkeypatch, handlers):
    monkeypatch.setenv("LOG_SINKS", "docker,syslog")
    monkeypatch.setenv("LOG_SYSLOG_ADDRESS", "127.0.0.1:5514")
    [handler] = config.add_sinks()
    assert handler.address == ("127.0.0.1", 5514)


def test_unknown_sink_warns_once(monkeypatch, caplog, handlers):
    monkeypatch.setenv("LOG_SINKS", "docker,carrier")
    config.warned.discard(("LOG_SINKS", "carrier"))
    config.add_sinks()
    config.add_sinks()
    assert caplog.text.count("carrier") == 1


def test_sink_failure_never_fails_a_call(monkeypatch, caplog, handlers):
    def broken():
        raise OSError("no route")
    monkeypatch.setitem(config.SINKS, "syslog", broken)
    monkeypatch.setenv("LOG_SINKS", "syslog")
    assert config.add_sinks() == []
    assert "log sink syslog failed" in caplog.text
