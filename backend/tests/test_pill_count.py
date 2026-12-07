"""pill-count-flow: Pocket confidence bar and Count log. The scenario names are the test names' first words.
Roboflow is never called: the model and the SDK client are faked."""
import json
import logging
import sys
import types

import pytest
from fastapi.testclient import TestClient

from app import guard, health, main, strips

client = TestClient(main.app)
KEYS = ["ROBOFLOW_PRIVATE_API_KEY", "ROBOFLOW_MODEL_ID", "ROBOFLOW_CLASS_MAP", "POCKET_DETECTOR", "POCKET_CONFIDENCE", "ROBOFLOW_WORKSPACE_ID"]
SECRET = "secret-key-9921"


@pytest.fixture(autouse=True)
def clean(monkeypatch, caplog):
    for name in KEYS:
        monkeypatch.delenv(name, raising=False)
    for service in health.SERVICES:
        monkeypatch.setitem(health.health, service, {"state": "unchecked"})
    strips.warned.clear()
    guard.cloud_calls.clear()
    caplog.set_level(logging.INFO, logger="voai")


def pocket(name, confidence, x=10):
    return {"class": name, "x": x, "y": 80, "width": 10, "height": 10, "confidence": confidence}


def answers(monkeypatch, predictions):
    monkeypatch.setenv("ROBOFLOW_PRIVATE_API_KEY", SECRET)
    monkeypatch.setenv("ROBOFLOW_MODEL_ID", "a/1")
    monkeypatch.setattr(strips, "infer_strip", lambda image, model_id: {"predictions": predictions})


def check(caplog):
    """The reply of one strip check, and the one log line it wrote, as data."""
    reply = client.post("/api/vision/fallback", json={"imageJpeg": "aGk="}).json()
    line = [r.getMessage() for r in caplog.records if r.getMessage().startswith("flow=strip")][-1]
    return reply, json.loads(line.split(" ", 1)[1]), line


# ---------- Pocket confidence bar ----------
def test_pill_above_the_bar_is_counted_with_its_confidence():
    found = strips.to_strip_result([pocket("pill_present", 0.75)], pocket_bar=strips.pocket_bar())
    assert found["count"] == 1 and found["full"][0]["confidence"] == 0.75


def test_pill_below_the_bar_is_dropped():
    found = strips.to_strip_result([pocket("pill_present", 0.55)], pocket_bar=strips.pocket_bar())
    assert strips.pocket_bar() == 0.7 and found["full"] == [] and "count" not in found
    assert found["dropped"] == [["pill_present", 0.55]]


def test_bar_set_in_settings(monkeypatch):
    monkeypatch.setenv("POCKET_CONFIDENCE", "0.5")
    found = strips.to_strip_result([pocket("pill_present", 0.55)], pocket_bar=strips.pocket_bar())
    assert strips.pocket_bar() == 0.5 and found["count"] == 1


@pytest.mark.parametrize("value", ["high", "0.01", "1.5"])
def test_setting_not_a_number_uses_the_default_and_warns_once(monkeypatch, caplog, value):
    monkeypatch.setenv("POCKET_CONFIDENCE", value)
    assert strips.pocket_bar() == 0.7 and strips.pocket_bar() == 0.7
    assert len([r for r in caplog.records if "POCKET_CONFIDENCE" in r.getMessage()]) == 1


def test_roboflow_asked_from_a_low_floor(monkeypatch):
    seen = []

    class Client:
        def __init__(self, **_):
            pass

        def configure(self, configuration):
            seen.append(configuration.confidence_threshold)

        def infer(self, image, model_id):
            return {"predictions": [pocket("pill_present", 0.55)]}

    # A stand-in module: importing the real SDK takes 20 s. Its names were checked against the installed one on 2026-12-06.
    fake = types.SimpleNamespace(InferenceHTTPClient=Client, InferenceConfiguration=lambda confidence_threshold: types.SimpleNamespace(confidence_threshold=confidence_threshold))
    monkeypatch.setitem(sys.modules, "inference_sdk", fake)
    assert strips.infer_strip("aGk=", "a/1") == {"predictions": [pocket("pill_present", 0.55)]}
    assert seen == [0.2]
    monkeypatch.setenv("POCKET_CONFIDENCE", "0.1")
    strips.infer_strip("aGk=", "a/1")
    assert seen[-1] == 0.1, "a bar under the floor is asked for as it is"


def test_other_classes_keep_their_bar(monkeypatch):
    monkeypatch.setenv("POCKET_CONFIDENCE", "0.5")
    found = strips.to_strip_result([pocket("full_cavity", 0.55), pocket("pill_present", 0.55)], pocket_bar=strips.pocket_bar())
    assert (len(found["full"]), found["count"]) == (1, 1), "only the pill_present pocket passes at 0.5; full_cavity needs 0.7"


# ---------- Count log ----------
def test_accepted_pockets_logged(monkeypatch, caplog):
    answers(monkeypatch, [pocket("pill_present", c, x) for x, c in enumerate([0.91, 0.88, 0.82, 0.75])]
            + [pocket("no", 0.9, 20 + x) for x in range(6)])
    reply, fields, _ = check(caplog)
    assert reply["count"] == 4 and len(reply["empty"]) == 6
    assert fields["bar"] == 0.7 and fields["detector"] == "roboflow" and fields["model"] == "a/1"
    assert [k for k in fields["kept"] if k[0] == "pill_present"] == [["pill_present", c] for c in (0.91, 0.88, 0.82, 0.75)]
    assert "kept" not in reply and "dropped" not in reply and "model" not in reply, "the log, not the reply"


def test_dropped_pockets_logged(monkeypatch, caplog):
    answers(monkeypatch, [pocket("pill_present", 0.9), pocket("pill_present", 0.31, 30), pocket("expiry", 0.2, 40)])
    _, fields, _ = check(caplog)
    assert fields["dropped"] == [["pill_present", 0.31]], "label-text classes are not logged"


def test_service_error_logged(monkeypatch, caplog):
    monkeypatch.setenv("ROBOFLOW_PRIVATE_API_KEY", SECRET)
    monkeypatch.setenv("ROBOFLOW_MODEL_ID", "a/1")
    monkeypatch.setattr(strips, "infer_strip", lambda *a: (_ for _ in ()).throw(RuntimeError("down")))
    reply, fields, _ = check(caplog)
    assert reply == {"error": "unavailable"} and fields["why"] == "unavailable" and fields["kept"] == [] and fields["dropped"] == []


def test_every_reason_is_logged(monkeypatch, caplog):
    assert client.post("/api/vision/fallback", json={"imageJpeg": "aGk="}).json() == {"error": "key_not_set"}
    answers(monkeypatch, [])
    _, fields, _ = check(caplog)
    assert fields["why"] == "nothing_found"
    first = [r.getMessage() for r in caplog.records if r.getMessage().startswith("flow=strip")][0]
    assert json.loads(first.split(" ", 1)[1])["why"] == "not_set", "the key-less call is logged first"


def test_nothing_in_the_log_but_numbers(monkeypatch, caplog):
    answers(monkeypatch, [pocket("pill_present", 0.9)])
    image = "QUJD" * 300
    client.post("/api/vision/fallback", json={"imageJpeg": image})
    assert image not in caplog.text and SECRET not in caplog.text
    [line] = [r.getMessage() for r in caplog.records if r.getMessage().startswith("flow=strip")]
    assert '"image_bytes": 900' in line
