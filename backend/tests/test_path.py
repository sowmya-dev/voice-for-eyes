"""path-objects: /api/path finds objects in one photo with Cloud Vision. Cloud Vision is never called for real."""
import asyncio
import logging
import time

import pytest
from fastapi.testclient import TestClient

from app import health, main, ocr, path

client = TestClient(main.app)
PHOTO = "aGVsbG8gcGF0aA=="  # "hello path", standing in for a JPEG


def thing(name, score, x0, y0, x1, y1):
    corners = [{"x": x0, "y": y0}, {"x": x1, "y": y0}, {"x": x1, "y": y1}, {"x": x0, "y": y1}]
    for c in corners:  # Cloud Vision leaves out coordinates that are 0
        for k in [k for k, v in c.items() if v == 0]:
            del c[k]
    return {"name": name, "score": score, "boundingPoly": {"normalizedVertices": corners}}


ROOM = {"localizedObjectAnnotations": [thing("Table", 0.71, 0.5, 0.4, 0.9, 0.8), thing("Chair", 0.92, 0, 0.5, 0.3, 0.95),
                                       thing("Chair", 0.88, 0.6, 0.55, 0.8, 0.9), thing("Lamp", 0.3, 0.1, 0.1, 0.2, 0.2)]}


class Reply:
    def __init__(self, body, status=200):
        self.body, self.status_code = body, status

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(f"status {self.status_code}")

    def json(self):
        return self.body


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    for name in ["GOOGLE_CLOUD_VISION_API_KEY", "PATH_CHECK", "PATH_CALLS_PER_DAY"]:
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setitem(health.health, "google", {"state": "unchecked"})
    path.path_calls.clear()
    path.day.update(date="", count=0)
    ocr.ocr_calls.clear()


def vision(monkeypatch, response=ROOM, status=200, delay=0.0, error=None):
    monkeypatch.setenv("GOOGLE_CLOUD_VISION_API_KEY", "secret-vision-key")
    sent = []

    async def post(key, body, timeout=10.0):
        sent.append((key, body, timeout))
        if delay:
            await asyncio.sleep(delay)
        if error:
            raise error
        return Reply({"responses": [response]}, status)

    monkeypatch.setattr(path.VISION, "post", post)
    return sent


def ask():
    return client.post("/api/path", json={"imageJpeg": PHOTO}).json()


def test_chairs_found(monkeypatch):
    sent = vision(monkeypatch)
    reply = ask()
    assert [o["name"] for o in reply["objects"]] == ["Chair", "Chair", "Table"]
    assert all(o["score"] >= 0.5 for o in reply["objects"])
    assert all(0 <= v <= 1 for o in reply["objects"] for v in o["box"].values())
    assert reply["objects"][0]["box"] == {"x": 0, "y": 0.5, "w": 0.3, "h": 0.45}  # its missing x of 0 counts as 0
    key, body, _ = sent[0]
    assert key == "secret-vision-key" and body["requests"][0]["features"] == [{"type": "OBJECT_LOCALIZATION", "maxResults": 20}]
    assert "secret" not in str(reply)


def test_nothing_found(monkeypatch):
    vision(monkeypatch, response={})
    assert ask() == {"objects": []}


def test_low_scores_dropped(monkeypatch):
    vision(monkeypatch)
    assert "Lamp" not in [o["name"] for o in ask()["objects"]]


def test_at_most_twenty_best_first():
    many = {"localizedObjectAnnotations": [thing("Box", 0.5 + i / 100, 0.1, 0.1, 0.2, 0.2) for i in range(30)]}
    found = path.objects_from(many)
    assert len(found) == 20 and found[0]["score"] == 0.79 and found == sorted(found, key=lambda o: -o["score"])


def test_no_key():
    assert ask() == {"error": "key_not_set"}


def test_switched_off(monkeypatch):
    sent = vision(monkeypatch)
    monkeypatch.setenv("PATH_CHECK", "off")
    assert ask() == {"error": "off"} and not sent


def test_service_down(monkeypatch):
    sent = vision(monkeypatch)
    monkeypatch.setitem(health.health, "google", {"state": "down"})
    assert ask() == {"error": "down"} and not sent


def test_slow_or_failing(monkeypatch):
    vision(monkeypatch, error=RuntimeError("connection reset"))
    assert ask() == {"error": "unavailable"}
    vision(monkeypatch, status=500)
    assert ask() == {"error": "unavailable"}
    vision(monkeypatch, response={"error": {"code": 7, "message": "denied"}})
    assert ask() == {"error": "unavailable"}
    monkeypatch.setattr(path, "PATH_TIMEOUT_S", 0.2)
    vision(monkeypatch, delay=1.0)
    started = time.monotonic()
    assert ask() == {"error": "unavailable"} and time.monotonic() - started < 0.7


def test_photo_too_large(monkeypatch):
    sent = vision(monkeypatch)
    reply = client.post("/api/path", json={"imageJpeg": "a" * (path.MAX_PATH_IMAGE_CHARS + 1)}).json()
    assert reply == {"error": "too_large"} and not sent


def test_per_minute(monkeypatch):
    sent = vision(monkeypatch)
    replies = [ask() for _ in range(path.PATH_CALLS_PER_MINUTE + 1)]
    assert "objects" in replies[0] and replies[-1] == {"error": "rate_limited"}
    assert len(sent) == path.PATH_CALLS_PER_MINUTE


def test_per_day(monkeypatch):
    sent = vision(monkeypatch)
    monkeypatch.setenv("PATH_CALLS_PER_DAY", "3")
    assert [("objects" in ask()) for _ in range(4)] == [True, True, True, False]
    assert ask() == {"error": "rate_limited"} and len(sent) == 3
    path.day["date"] = "2000-01-01"  # the next day (UTC) starts again
    assert "objects" in ask()


def test_other_routes_unaffected(monkeypatch):
    vision(monkeypatch)
    for _ in range(path.PATH_CALLS_PER_MINUTE + 1):
        ask()
    asked = []

    async def read(key, images):
        asked.append(images)
        return [{}]

    monkeypatch.setattr(ocr, "ask_vision", read)
    assert "pages" in client.post("/api/ocr", json={"images": ["aGk="]}).json() and asked


def test_logged(monkeypatch, caplog):
    vision(monkeypatch)
    with caplog.at_level(logging.INFO, logger="voai.flow"):
        ask()
    line = next(r.getMessage() for r in caplog.records if "flow=path" in r.getMessage())
    assert '["Chair", 0.92]' in line and '"image_bytes": 12' in line and '"images": 1' in line and '"cost"' in line


def test_photo_kept_out(monkeypatch, caplog):
    vision(monkeypatch)
    with caplog.at_level(logging.DEBUG):
        ask()
        vision(monkeypatch, error=RuntimeError("down"))
        ask()
        client.post("/api/path", json={"imageJpeg": PHOTO + "x"})
    assert caplog.records and PHOTO[:12] not in caplog.text


def test_label_reading_unchanged(monkeypatch):
    vision(monkeypatch)
    ask()
    assert ocr.VISION is path.VISION and ocr.VISION_TIMEOUT_S == 10 and ocr.OCR_CALLS_PER_MINUTE == 20
