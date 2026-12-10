"""api-contract: docs/api/contract.md describes every route, and what it documents the server still accepts.
Each "### METHOD /path" under "## APIs" is a route; its json block is the request that is sent, with no keys set."""
import json
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import agent, guard, health, logs, main, ocr, tts

DOC = (Path(__file__).parents[2] / "docs/api/contract.md").read_text(encoding="utf-8")
APIS = DOC.split("\n## APIs\n")[1].split("\n## Changing")[0]
SECTIONS = {tuple(part.split("\n", 1)[0].split()): part for part in re.split(r"(?m)^### ", APIS)[1:]}
POSTS = [path for method, path in SECTIONS if method == "POST"]
client = TestClient(main.app)


@pytest.fixture(autouse=True)
def no_keys(monkeypatch):
    for name in [*health.KEYS.values(), "OPENROUTER_API_KEY", "ROBOFLOW_MODEL_ID", "TEXT_READER", "POCKET_DETECTOR", "CONVERSATION"]:
        monkeypatch.delenv(name, raising=False)
    for service in health.SERVICES:
        monkeypatch.setitem(health.health, service, {"state": "unchecked"})
    for calls in (guard.cloud_calls, agent.agent_calls, tts.tts_calls, ocr.ocr_calls, logs.log_batches):
        calls.clear()


def served() -> set:
    return {(method, route.path) for route in main.app.routes
            for method in (getattr(route, "methods", None) or {"WS"}) - {"HEAD"}}


def example(path: str) -> dict:
    return json.loads(re.search(r"```json\n(.*?)```", SECTIONS["POST", path], re.S)[1])


def only_documented(section: str, reply: dict) -> None:
    model = "".join(re.findall(r"```ts\n(.*?)```", section, re.S))
    for key, value in reply.items():
        assert re.search(rf"\b{key}\b", model), f"{key} is not documented"
        if key == "error":
            assert f'"{value}"' in model, f"error {value} is not documented"
        elif isinstance(value, dict):
            only_documented(section, value)


def test_route_missing_from_the_document():
    assert served() - set(SECTIONS) == set()


def test_document_lists_a_route_that_is_gone():
    assert set(SECTIONS) - served() == set()


@pytest.mark.parametrize("path", POSTS)
def test_documented_request_is_still_accepted(path):
    reply = client.post(path, json=example(path))
    assert reply.status_code in (200, 204), reply.text
    if reply.status_code == 200:
        only_documented(SECTIONS["POST", path], reply.json())


@pytest.mark.parametrize("path", [path for method, path in SECTIONS if method == "GET"])
def test_documented_reply_fields(path):
    only_documented(SECTIONS["GET", path], client.get(path).json())


def test_documented_speech_connection_is_still_accepted():
    with client.websocket_connect("/ws/stt?language_code=auto", headers={"origin": "http://testserver"}) as socket:
        reply = socket.receive_json()
    assert reply["event"] == "error" and reply["code"] == "key_not_set" and f"`{reply['code']}`" in SECTIONS["WS", "/ws/stt"]


@pytest.mark.parametrize("path", POSTS)
def test_unknown_request_fields_are_ignored(path):
    plain = client.post(path, json=example(path))
    newer = client.post(path, json={**example(path), "addedByANewerApp": 1})
    assert (newer.status_code, newer.content) == (plain.status_code, plain.content)
