"""vision-model-pill-count: the vlm pocket detector, the colour strip preparation and the reading log. No live calls."""
import base64
import json
import logging
from pathlib import Path

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app import guard, main, pocket_reader, strip_prep, strips

client = TestClient(main.app)
KEYS = ["OPENROUTER_API_KEY", "POCKET_DETECTOR", "POCKET_VLM_MODELS", "STRIP_MIN_SHARPNESS", "ROBOFLOW_PRIVATE_API_KEY", "ROBOFLOW_MODEL_ID"]


@pytest.fixture(autouse=True)
def clean(monkeypatch, caplog):
    for name in KEYS:
        monkeypatch.delenv(name, raising=False)
    guard.cloud_calls.clear()
    caplog.set_level(logging.INFO, logger="voai")


# ---------- pictures ----------
def texture(w=640, h=480, seed=1):
    rng = np.random.default_rng(seed)
    return cv2.GaussianBlur(rng.integers(60, 200, (h, w, 3), dtype=np.uint8), (0, 0), 1.2)


def strip_on_table(angle=0, w=1280, h=720, size=(800, 380)):
    """A green strip with a few pockets, on a plain table, turned by `angle`."""
    img = np.full((h, w, 3), 205, np.uint8)
    cv2.rectangle(img, (0, 0), (w - 1, h - 1), (210, 210, 210), -1)
    box = cv2.boxPoints(((w / 2, h / 2), size, angle)).astype(np.int32)
    cv2.fillPoly(img, [box], (40, 170, 60))
    for i in range(5):  # pockets: dark rings give the picture some detail
        cv2.circle(img, (int(w / 2 - 300 + i * 150), h // 2), 50, (20, 90, 30), 5)
    return img


def jpeg(img) -> bytes:
    return cv2.imencode(".jpg", img)[1].tobytes()


def b64(img) -> str:
    return base64.b64encode(jpeg(img)).decode()


def decode(data: bytes):
    return cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)


# ---------- Colour strip preparation ----------
def test_strip_cropped_and_straightened(monkeypatch):
    monkeypatch.setenv("STRIP_CROP", "on")
    out = strip_prep.prepare(jpeg(strip_on_table(angle=20)))
    assert out["cropped"] and not out["blurry"]
    h, w = decode(out["jpeg"]).shape[:2]
    assert 0.35 < h / w < 0.6 and w < 1000, f"the strip is upright and the table is cut away: {w}x{h}"  # 800 x 380 is 0.475


def test_not_cropped_by_default():
    out = strip_prep.prepare(jpeg(strip_on_table(angle=20)))
    h, w = decode(out["jpeg"]).shape[:2]
    assert not out["cropped"] and abs(w / h - 1280 / 720) < 0.02, "the whole frame, sized down"


def test_no_strip_outline_found_keeps_the_whole_frame(monkeypatch):
    monkeypatch.setenv("STRIP_CROP", "on")
    out = strip_prep.prepare(jpeg(texture(640, 480)))
    assert not out["cropped"]
    assert decode(out["jpeg"]).shape[:2] == (480, 640)


def test_colours_are_kept():
    img = decode(strip_prep.prepare(jpeg(strip_on_table()))["jpeg"])
    b, g, r = (float(img[:, :, c].mean()) for c in range(3))
    assert g > r + 30 and g > b + 30, "the strip is still green"


def test_large_frame_sized_down_and_small_frame_not_enlarged():
    assert max(decode(strip_prep.prepare(jpeg(texture(1920, 1080)))["jpeg"]).shape[:2]) == 1024
    assert decode(strip_prep.prepare(jpeg(texture(640, 360)))["jpeg"]).shape[:2] == (360, 640)


def blurred_to(low, high):
    base = texture(720, 540, seed=3)
    for sigma in np.arange(1.5, 12, 0.25):
        img = cv2.GaussianBlur(base, (0, 0), float(sigma))
        if low < strip_prep.sharpness(img) < high:
            return img
    raise AssertionError("no blur found in range")


def test_too_blurry_to_send_and_the_sharpness_setting(monkeypatch):
    img = blurred_to(2, 11)
    out = strip_prep.prepare(jpeg(img))
    assert out["blurry"] and out["jpeg"] is None and out["sharpness"] < 12
    monkeypatch.setenv("STRIP_MIN_SHARPNESS", "1")
    assert not strip_prep.prepare(jpeg(img))["blurry"]


def test_label_reading_unchanged():
    cleanup = Path(__file__).parents[2] / "web/js/io/cleanup.js"
    assert cleanup.exists() and "strip_prep" not in cleanup.read_text()


# ---------- the answer, its checks and the result ----------
def answer(rows, cols, statuses=None, side="clear", strips_=1):
    cells = [(r, c) for r in range(1, rows + 1) for c in range(1, cols + 1)]
    statuses = statuses or ["pill"] * len(cells)
    return {"side": side, "strips": strips_, "rows": rows, "cols": cols,
            "pockets": [{"row": r, "col": c, "status": s} for (r, c), s in zip(cells, statuses)]}


def read(a):
    return pocket_reader.to_result(a, pocket_reader.check_answer(a))


def test_clear_strip_counted_full_strip_and_last_tablet_taken():
    got = read(answer(2, 5, ["pill"] * 4 + ["empty"] * 6))
    assert (got["count"], len(got["full"]), len(got["empty"]), got["strips"]) == (4, 4, 6, 1)
    full = read(answer(6, 5))
    assert full["count"] == 30 and full["empty"] == []
    last = read(answer(1, 4, ["empty"] * 4))
    assert last["count"] == 0 and len(last["empty"]) == 4
    assert got["emptyKnown"] and full["emptyKnown"], "a zero empty count is a real answer for this detector"


def test_answer_wrapped_in_text_is_found():
    wrapped = "Here you go:\n```json\n" + json.dumps(answer(1, 2)) + "\n```"
    assert pocket_reader.find_json(wrapped) == answer(1, 2)
    assert pocket_reader.find_json("no object here") is None and pocket_reader.find_json("") is None


@pytest.mark.parametrize("a, why", [
    (answer(2, 5, ["pill"] * 9 + ["unclear"]), "unclear"),
    (answer(2, 5, side="foil"), "foil"),
    (answer(2, 5, strips_=2), "strips"),
    ({**answer(2, 5), "pockets": answer(2, 5)["pockets"][:9]}, "inconsistent"),
    ({**answer(1, 2), "pockets": [{"row": 1, "col": 1, "status": "pill"}] * 2}, "inconsistent"),
    ({"side": "clear"}, "bad_answer"),
    ({**answer(1, 2), "pockets": [{"row": 1, "col": 1, "status": "maybe"}, {"row": 1, "col": 2, "status": "pill"}]}, "bad_answer"),
])
def test_no_guessed_count(a, why):
    assert pocket_reader.check_answer(a) == why
    refused = pocket_reader.to_result(a, why)
    assert refused["full"] == [] and refused["empty"] == [] and "count" not in refused
    if why == "strips":
        assert refused["strips"] == 2, "the browser asks to show one strip"


# ---------- the detector ----------
def fake_models(monkeypatch, replies):
    """replies: one (status, text) per model asked, in order; the models asked are recorded."""
    asked = []

    async def fake(key, model, image_b64, timeout):
        asked.append(model)
        return replies[len(asked) - 1]

    monkeypatch.setattr(pocket_reader, "ask_model", fake)
    return asked


def logged(caplog):
    """The flow=strip lines, as dicts."""
    return [json.loads(r.getMessage()[len("flow=strip "):]) for r in caplog.records if r.getMessage().startswith("flow=strip")]


def post():
    return client.post("/api/vision/fallback", json={"imageJpeg": b64(strip_on_table())})


def test_chosen_in_settings_and_status_counting_key(monkeypatch):
    monkeypatch.setenv("POCKET_DETECTOR", "vlm")
    assert client.get("/api/status").json()["visionFallback"] is False
    assert client.get("/api/status").json()["countKey"] == "openrouter"
    monkeypatch.setenv("OPENROUTER_API_KEY", "k")
    assert client.get("/api/status").json()["visionFallback"] is True
    monkeypatch.delenv("POCKET_DETECTOR")
    assert client.get("/api/status").json()["countKey"] == "roboflow", "not the default"


def test_key_not_set_asks_no_model(monkeypatch):
    monkeypatch.setenv("POCKET_DETECTOR", "vlm")
    asked = fake_models(monkeypatch, [])
    assert post().json() == {"error": "key_not_set"} and asked == []


def test_default_and_custom_model_lists(monkeypatch):
    assert pocket_reader.vlm_models() == ["google/gemini-3-flash-preview", "google/gemma-4-31b-it:free", "nvidia/nemotron-3.5-super-vl:free"]
    monkeypatch.setenv("POCKET_VLM_MODELS", "a/x, b/y")
    assert pocket_reader.vlm_models() == ["a/x", "b/y"]


def test_next_model_after_a_failure_but_a_refusal_is_final(monkeypatch):
    monkeypatch.setenv("POCKET_DETECTOR", "vlm")
    monkeypatch.setenv("OPENROUTER_API_KEY", "k")
    good = json.dumps(answer(2, 5, ["pill"] * 4 + ["empty"] * 6))
    asked = fake_models(monkeypatch, [(429, None), (200, "I cannot do that"), (200, good)])
    got = post().json()
    assert got["count"] == 4 and len(asked) == 3, "429 and a plain-text answer both hand over to the next model"
    asked = fake_models(monkeypatch, [(200, json.dumps(answer(2, 5, ["pill"] * 9 + ["unclear"]))), (200, good)])
    refused = post().json()
    assert "count" not in refused and len(asked) == 1, "a model that is unsure is never overruled by another"


def test_every_model_fails(monkeypatch):
    monkeypatch.setenv("POCKET_DETECTOR", "vlm")
    monkeypatch.setenv("OPENROUTER_API_KEY", "k")
    fake_models(monkeypatch, [(500, None)] * 3)
    assert post().json() == {"error": "unavailable"}
    fake_models(monkeypatch, [(500, None), (500, None), (429, None)])
    assert post().json() == {"error": "rate_limited"}
    fake_models(monkeypatch, [(200, "words")] * 3)
    assert post().json()["full"] == [], "no valid answer from any model: no count"


def test_photo_and_instruction_only(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "secret-key-4410")
    sent = {}

    class Response:
        status_code = 200
        def json(self):
            return {"choices": [{"message": {"content": "{}"}}], "usage": {"prompt_tokens": 1, "completion_tokens": 1}}

    async def post_(key, body, timeout):
        sent.update(key=key, body=body)
        return Response()

    monkeypatch.setattr(pocket_reader.OPENROUTER, "post", post_)
    import asyncio
    asyncio.run(pocket_reader.ask_model("secret-key-4410", "a/x", "aGk=", 5))
    body = sent["body"]
    assert body["temperature"] == 0 and [m["role"] for m in body["messages"]] == ["system", "user"]
    assert body["messages"][0]["content"] == pocket_reader.PROMPT
    assert [p["type"] for p in body["messages"][1]["content"]] == ["text", "image_url"]
    assert "secret-key-4410" not in json.dumps(body), "the key travels in the header only"


def test_blurry_frame_asks_no_model_and_is_logged(monkeypatch, caplog):
    monkeypatch.setenv("POCKET_DETECTOR", "vlm")
    monkeypatch.setenv("OPENROUTER_API_KEY", "k")
    asked = fake_models(monkeypatch, [])
    got = client.post("/api/vision/fallback", json={"imageJpeg": b64(blurred_to(2, 11))}).json()
    assert got == {"strip": None, "full": [], "empty": [], "strips": 0, "problem": "blurry"} and asked == []
    [line] = logged(caplog)
    assert line["detector"] == "vlm" and line["why"] == "blurry" and line["sharpness"] < 12 and line["model"] is None


# ---------- the log line ----------
def test_counted_and_refused_readings_are_logged(monkeypatch, caplog):
    monkeypatch.setenv("POCKET_DETECTOR", "vlm")
    monkeypatch.setenv("OPENROUTER_API_KEY", "secret-key-4410")
    text = "SECRET MODEL WORDS " + json.dumps(answer(2, 5, ["pill"] * 4 + ["empty"] * 6))
    fake_models(monkeypatch, [(200, text)])
    assert post().json()["count"] == 4
    fake_models(monkeypatch, [(200, json.dumps(answer(2, 5, ["pill"] * 9 + ["unclear"])))])
    assert "count" not in post().json()
    counted, refused = logged(caplog)
    assert (counted["detector"], counted["model"], counted["side"], counted["rows"], counted["cols"]) == ("vlm", "google/gemini-3-flash-preview", "clear", 2, 5)
    assert (counted["pills"], counted["empty"], counted["unclear"], counted["why"]) == (4, 6, 0, None) and "cropped" in counted
    assert (refused["unclear"], refused["why"]) == (1, "unclear")
    raw = json.dumps([counted, refused])
    assert "SECRET" not in raw and "secret-key" not in raw and "base64" not in raw, "numbers and names only"


# ---------- the short answer form: one string of P, E, U letters per row ----------
def grid(rows, side="clear", strips_=1):
    return {"side": side, "strips": strips_, "grid": rows}


def grid_read(a):
    a = pocket_reader.from_grid(a)
    return pocket_reader.to_result(a, pocket_reader.check_answer(a))


def test_short_form_is_read_like_the_pocket_list():
    got = grid_read(grid(["PPPPE", "EEEEE"]))
    assert (got["count"], len(got["full"]), len(got["empty"]), got["strips"]) == (4, 4, 6, 1)
    assert got["full"][0] == {"row": 1, "col": 1} and got["empty"][0] == {"row": 1, "col": 5}
    assert grid_read(grid(["PPPPP"] * 6))["count"] == 30
    assert grid_read(grid(["EEEE"]))["count"] == 0
    assert grid_read(answer(1, 2, ["pill", "empty"]))["count"] == 1, "the earlier form is still read"


def test_short_form_never_guesses():
    assert "count" not in grid_read(grid(["PPPPU", "PPPPP"]))
    assert pocket_reader.check_answer(pocket_reader.from_grid(grid(["PPPPU"]))) == "unclear"
    assert pocket_reader.check_answer(pocket_reader.from_grid(grid(["PPPPP", "PPPP"]))) == "inconsistent"
    assert pocket_reader.check_answer(pocket_reader.from_grid(grid(["PPPX"]))) == "bad_answer"
    assert pocket_reader.check_answer(pocket_reader.from_grid(grid("PPPP"))) == "bad_answer"
    assert pocket_reader.check_answer(pocket_reader.from_grid(grid(["PPPP"], side="foil"))) == "foil"
    assert pocket_reader.check_answer(pocket_reader.from_grid(grid(["PPPP"], strips_=2))) == "strips"
    assert pocket_reader.from_grid({"side": "clear"}) == {"side": "clear"}


def test_short_form_through_the_detector_and_the_instruction_asks_for_it(monkeypatch):
    monkeypatch.setenv("POCKET_DETECTOR", "vlm")
    monkeypatch.setenv("OPENROUTER_API_KEY", "k")
    fake_models(monkeypatch, [(200, "```json\n" + json.dumps(grid(["PPPPE", "EEEEE"])) + "\n```")])
    got = post().json()
    assert got["count"] == 4 and got["emptyKnown"] is True
    assert '"grid"' in pocket_reader.PROMPT and "row and column" not in pocket_reader.PROMPT


# ---------- approximate count and the problem (decisions 14 and 15) ----------
def test_one_or_two_unclear_pockets_give_an_approximate_reading_and_never_a_count():
    one = grid_read(grid(["PPPPP", "PPPEU"]))
    assert "count" not in one and one["full"] == [] and one["empty"] == []
    assert one["approx"] == {"pills": 8, "empty": 1, "unsure": 1} and one["problem"] == "unclear"
    assert grid_read(grid(["PPPPP", "PPPUU"]))["approx"] == {"pills": 8, "empty": 0, "unsure": 2}


def test_too_many_unclear_or_no_tablet_seen_gives_no_approximate_reading():
    assert "approx" not in grid_read(grid(["PPPPP", "PPUUU"]))
    assert "approx" not in grid_read(grid(["UEEEE"])) and "approx" not in grid_read(grid(["UUUU"]))


def test_every_refusal_names_its_problem():
    for a, why in [(answer(2, 5, side="foil"), "foil"), (answer(2, 5, strips_=2), "strips"),
                   ({**answer(2, 5), "pockets": answer(2, 5)["pockets"][:9]}, "inconsistent"), ({"side": "clear"}, "bad_answer")]:
        refused = read(a)
        assert refused["problem"] == why and "approx" not in refused
    assert "problem" not in read(answer(2, 5)), "a counted reading names no problem"
