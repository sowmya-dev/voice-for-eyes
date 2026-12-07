"""log-streams: Log streams, Call names, Streams in sinks (the report is in test_log_report.py)."""
import logging
import re

import pytest
from fastapi.testclient import TestClient

from app import config, guard, health, logs, main, tts

client = TestClient(main.app)
SITE = {"origin": "http://testserver"}


class Lines(logging.Handler):
    """Collects each line as the Docker log would show it: time, level, [stream], call, message."""

    def __init__(self):
        super().__init__()
        self.setFormatter(config.Stream("[%(stream)s] %(call)s %(message)s"))
        self.lines = []

    def emit(self, record):
        self.lines.append(self.format(record))


@pytest.fixture
def lines(monkeypatch):
    for name in ["SARVAM_API_KEY", "LOG_SINKS"]:
        monkeypatch.delenv(name, raising=False)
    for service in health.SERVICES:
        monkeypatch.setitem(health.health, service, {"state": "unchecked"})
    guard.cloud_calls.clear()
    tts.tts_calls.clear()
    logs.log_batches.clear()  # test_logging's rate-limit test leaves it full, and /api/log would answer 429
    handler = Lines()
    config.log.addHandler(handler)
    config.log.setLevel(logging.INFO)
    yield handler.lines
    config.log.removeHandler(handler)


def numbers(lines, pattern):
    return [m[1] for line in lines if (m := re.search(pattern, line))]


# ---------- Log streams ----------
def test_service_call_in_the_flow_stream(monkeypatch, lines):
    async def fake(key, text, language_code, pace):
        return ["UklGRgAAAAA="]
    monkeypatch.setenv("SARVAM_API_KEY", "k")
    monkeypatch.setattr(tts, "ask_sarvam_tts", fake)
    client.post("/api/tts", json={"text": "Take one.", "lang": "en"})
    assert any(l.startswith("[flow]") and "http POST /api/tts 200" in l for l in lines)
    assert any(l.startswith("[flow]") and "flow=tts" in l for l in lines)


def test_status_poll_in_the_system_stream(lines):
    client.get("/api/status")
    assert any(l.startswith("[system] status#") and "http GET /api/status 200" in l for l in lines)
    assert not any(l.startswith("[flow]") for l in lines)


def test_browser_entry_in_the_app_stream(lines):
    client.post("/api/log", json={"entries": [{"at": 1, "turnId": 3, "stage": "label", "outcome": "ok"}]}, headers=SITE)
    assert any(l.startswith("[app] label@turn3 browser {") for l in lines)


def test_health_check_in_the_system_stream(lines):
    health.record("sarvam", {"state": "ok", "ms": 5})
    assert any(l.startswith("[system] health-sarvam#") and "health service=sarvam" in l for l in lines)


# ---------- Call names ----------
def test_both_lines_of_a_call_share_its_name(monkeypatch, lines):
    async def fake(key, text, language_code, pace):
        return ["UklGRgAAAAA="]
    monkeypatch.setenv("SARVAM_API_KEY", "k")
    monkeypatch.setattr(tts, "ask_sarvam_tts", fake)
    client.post("/api/tts", json={"text": "Take one.", "lang": "en"})
    assert len(set(numbers(lines, r"(speak#\d+)"))) == 1 and len(numbers(lines, r"(speak#\d+)")) == 2


def test_agent_modes_have_their_names(lines):
    for mode, name in [("decide", "understand"), ("word", "wording"), ("label", "label-model")]:
        client.post("/api/agent", json={"mode": mode, "lang": "en"})
        assert any(re.match(rf"\[flow\] {name}#\d+ (flow=agent|http POST /api/agent)", l) for l in lines), (mode, lines)
    # the http line and the flow line of one agent call agree
    assert len(set(numbers(lines, r"((?:understand|wording|label-model)#\d+)"))) == 3


def test_browser_entry_without_a_turn_is_named_for_its_stage(lines):
    client.post("/api/log", json={"entries": [{"at": 1, "stage": "camera", "outcome": "ok"}]}, headers=SITE)
    assert any(l.startswith("[app] camera browser {") for l in lines)


def test_numbers_rise(lines):
    client.get("/api/status")
    client.get("/api/status")
    first, second = [int(n) for n in numbers(lines, r"status#(\d+)")]
    assert second > first


# ---------- Streams in sinks ----------
def test_syslog_tag_per_stream(monkeypatch):
    monkeypatch.setenv("LOG_SYSLOG_ADDRESS", "127.0.0.1:5514")
    handler = config.syslog_sink()
    flow_record = logging.LogRecord("voai.flow", logging.INFO, "", 0, "flow=tts {}", None, None)
    app_record = logging.LogRecord("voai.app", logging.INFO, "", 0, "browser {}", None, None)
    system_record = logging.LogRecord("voai", logging.INFO, "", 0, "health", None, None)
    assert handler.formatter.format(flow_record).startswith("voai-flow: ")
    assert handler.formatter.format(app_record).startswith("voai-app: ")
    assert handler.formatter.format(system_record).startswith("voai-system: ")
    handler.close()
