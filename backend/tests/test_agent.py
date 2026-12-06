"""The conversation endpoint, with Sarvam's chat replies faked. The reply shapes are the ones two live calls
returned on 2026-11-29 (openspec/changes/conversational-agent/design.md). No live calls are made."""
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app import agent, main
from app.clients import HttpClient

client = TestClient(main.app)

# As Sarvam returned them: a tool call for "ee tablet expiry eppudu?", and a reply for "artham ayyindi, thanks".
TOOL_REPLY = {"content": None, "tool_calls": [{"id": "call-81ec05e7", "type": "function",
                                               "function": {"name": "read_medicine", "arguments": "{\"topic\":\"expiry\"}"}}]}
TALK_REPLY = {"content": "పర్వాలేదు! ఇంకేదైనా సహాయం కావాలంటే చెప్పండి.", "tool_calls": None}


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    for name in ["SARVAM_API_KEY", "CONVERSATION"]:
        monkeypatch.delenv(name, raising=False)
    agent.agent_calls.clear()


def sarvam(monkeypatch, reply):
    """Fakes Sarvam; returns the list of (messages, tools) it was asked with."""
    monkeypatch.setenv("SARVAM_API_KEY", "secret-key")
    asked = []

    async def fake(key, messages, tools=None):
        asked.append((messages, tools))
        assert key == "secret-key"
        if isinstance(reply, Exception):
            raise reply
        return reply

    monkeypatch.setattr(agent, "ask_sarvam", fake)
    return asked


def decide(text="ee tablet expiry eppudu?", **extra):
    return client.post("/api/agent", json={"mode": "decide", "lang": "te", "text": text, **extra}).json()


# ---------- understood by the model, and actions it may take ----------
def test_mixed_language_becomes_an_action(monkeypatch):
    sarvam(monkeypatch, TOOL_REPLY)
    assert decide() == {"action": {"name": "read_medicine", "args": {"topic": "expiry"}}}


def test_talk_is_passed_on(monkeypatch):
    sarvam(monkeypatch, TALK_REPLY)
    assert decide("artham ayyindi, thanks") == {"say": TALK_REPLY["content"]}


@pytest.mark.parametrize("function", [
    {"name": "delete_everything", "arguments": "{}"},                      # not one of the actions
    {"name": "read_medicine", "arguments": "{\"topic\":\"prescribe\"}"},    # a value that is not allowed
    {"name": "read_medicine", "arguments": "{}"},                          # a value missing
    {"name": "read_medicine", "arguments": "not json"},
    {"name": "set_language", "arguments": "{\"language\":\"fr\"}"},
])
def test_unknown_action_is_refused(monkeypatch, function):
    sarvam(monkeypatch, {"content": None, "tool_calls": [{"id": "c", "type": "function", "function": function}]})
    assert decide() == {"error": "bad_action"}


def test_every_action_is_offered_with_its_allowed_values(monkeypatch):
    asked = sarvam(monkeypatch, TOOL_REPLY)
    decide()
    tools = {t["function"]["name"]: t["function"]["parameters"] for t in asked[0][1]}
    assert set(tools) == {"read_medicine", "answer_question", "get_help", "set_language", "app_command", "describe_surroundings"}
    assert tools["answer_question"]["properties"]["answer"]["enum"] == ["yes", "no"]
    assert "dosage" in tools["read_medicine"]["properties"]["topic"]["enum"]
    assert agent.valid_action("describe_surroundings", {"question": "where is the door?"}) == {"name": "describe_surroundings", "args": {"question": "where is the door?"}}


# ---------- what goes to Sarvam ----------
def test_decide_carries_language_waiting_and_history_but_no_label_fields(monkeypatch):
    asked = sarvam(monkeypatch, TOOL_REPLY)
    decide("sare", waitingFor="offer", offer="expiry", labelRead=True,
           history=[{"role": "user", "text": "what is this tablet"}, {"role": "assistant", "text": "This is Dolo 650."}],
           label={"name": "Crocin", "expiry": "2027-02"}, imageJpeg="aGk=")  # fields the endpoint does not accept
    messages, tools = asked[0]
    sent = json.dumps(messages, ensure_ascii=False)
    assert "Telugu" in messages[0]["content"] and "the expiry date" in messages[1]["content"]
    assert "A medicine label has been read" in messages[1]["content"]
    assert [m["role"] for m in messages[2:]] == ["user", "assistant", "user"] and messages[-1]["content"] == "sare"
    assert "Crocin" not in sent and "2027" not in sent and "aGk=" not in sent, "no label fields and no picture"
    assert all(isinstance(m["content"], str) for m in messages), "text only"
    assert tools


def test_word_carries_the_draft_and_the_sentences_to_keep_and_no_tools(monkeypatch):
    asked = sarvam(monkeypatch, {"content": "<think>x</think>Sure! It expires in February 2027.", "tool_calls": TOOL_REPLY["tool_calls"]})
    reply = client.post("/api/agent", json={"mode": "word", "lang": "en", "text": "when does it expire",
                                            "draft": "The expiry is on February 2027.", "mustSay": ["Please get a new one."]}).json()
    assert reply == {"say": "Sure! It expires in February 2027."}, "a tool call is ignored when wording, and thinking is dropped"
    messages, tools = asked[0]
    assert tools is None
    assert "Draft: The expiry is on February 2027." in messages[-1]["content"] and "Keep word for word:\nPlease get a new one." in messages[-1]["content"]


def test_on_point(monkeypatch):
    asked = sarvam(monkeypatch, {"content": "The expiry is on February 2027.", "tool_calls": None})
    client.post("/api/agent", json={"mode": "word", "lang": "en", "draft": "The expiry is on February 2027."})
    decide("okay")
    word_system, decide_system = asked[0][0][0]["content"], asked[1][0][0]["content"]
    assert "just the answer" in word_system and "No opening and no closing" in word_system and "I hope that helps" in word_system
    assert "Ask a question only when you need an answer, and keep it short and direct" in decide_system
    assert "Talk casually" in decide_system


def test_printed_detail_action(monkeypatch):
    sarvam(monkeypatch, {"content": None, "tool_calls": [{"id": "c", "type": "function", "function": {
        "name": "read_medicine", "arguments": "{\"topic\":\"detail\",\"detail\":\"batch number\"}"}}]})
    assert decide("batch number enti?") == {"action": {"name": "read_medicine", "args": {"topic": "detail", "detail": "batch number"}}}
    assert agent.valid_action("read_medicine", {"topic": "expiry"}) == {"name": "read_medicine", "args": {"topic": "expiry"}}, "detail is optional"
    assert agent.valid_action("read_medicine", {"topic": "detail", "detail": 5}) is None
    schema = next(t["function"]["parameters"] for t in agent.tool_schemas() if t["function"]["name"] == "read_medicine")
    assert "detail" in schema["properties"] and schema["required"] == ["topic"]


def test_mesh_when_wording_labels_only_when_deciding(monkeypatch):
    asked = sarvam(monkeypatch, {"content": "The batch is AT2408.", "tool_calls": None})
    client.post("/api/agent", json={"mode": "word", "lang": "en", "draft": "That is not found on the label.",
                                    "mesh": ["Batch No.: AT2408", "MRP: 210.00"]})
    decide("what is printed", labelRead=True, entryLabels=["Batch No.", "MRP"])
    word_ask, decide_situation = asked[0][0][-1]["content"], asked[1][0][1]["content"]
    assert "Printed on the strip" in word_ask and "Batch No.: AT2408" in word_ask and "MRP: 210.00" in word_ask
    assert "Batch No.; MRP" in decide_situation and "AT2408" not in json.dumps(asked[1][0])
    too_many = {"mode": "word", "lang": "en", "draft": "x", "mesh": ["a: 1"] * 41}
    assert client.post("/api/agent", json=too_many).status_code == 422
    assert client.post("/api/agent", json={"mode": "word", "lang": "en", "draft": "x", "mesh": ["a" * 121]}).status_code == 422


def test_label_mode_reads_text_into_json(monkeypatch):
    content = json.dumps({"name": "Spasmonil", "generic": "Dicyclomine Hydrochloride and Paracetamol Tablets", "packPerStrip": 10,
                          "entries": [{"label": "B.No.", "value": "GST41114"}, {"label": "x", "value": ""}, "junk"], "extra": "dropped"})
    asked = []

    async def fake(key, messages, tools=None, schema=None):
        asked.append((messages, tools, schema))
        return {"content": content}

    monkeypatch.setenv("SARVAM_API_KEY", "k")
    monkeypatch.setattr(agent, "ask_sarvam", fake)
    lines = [{"text": "SpasmonilⓇ", "x": 230, "y": 300, "w": 330, "h": 60}, {"text": "B.No.GST41114", "x": 270, "y": 540, "w": 200, "h": 20}]
    reply = client.post("/api/agent", json={"mode": "label", "lang": "en", "lines": lines}).json()
    assert reply == {"label": {"name": "Spasmonil", "generic": "Dicyclomine Hydrochloride and Paracetamol Tablets", "packPerStrip": 10,
                               "entries": [{"label": "B.No.", "value": "GST41114"}]}}
    messages, tools, schema = asked[0]
    assert tools is None and schema == agent.LABEL_SCHEMA
    assert "SpasmonilⓇ | x=230 y=300 w=330 h=60" in messages[-1]["content"] and "never add, correct or guess" in messages[0]["content"]


def test_label_mode_limits_and_bad_replies(monkeypatch):
    assert agent.label_reply("not json") is None and agent.label_reply("[1, 2]") is None
    assert agent.label_reply('{"name": 5, "packPerStrip": 5000, "entries": []}') == {"name": None, "generic": None, "packPerStrip": None, "entries": []}
    sarvam(monkeypatch, {"content": "{}"})
    assert client.post("/api/agent", json={"mode": "label", "lang": "en", "lines": []}).json() == {"error": "unavailable"}
    many = [{"text": "a"}] * 121
    assert client.post("/api/agent", json={"mode": "label", "lang": "en", "lines": many}).status_code == 422
    assert client.post("/api/agent", json={"mode": "label", "lang": "en", "lines": [{"text": "a" * 201}]}).status_code == 422


def test_medicines_shown_earlier(monkeypatch):
    sarvam(monkeypatch, {"content": None, "tool_calls": [{"id": "c", "type": "function", "function": {
        "name": "read_medicine", "arguments": "{\"topic\":\"expiry\",\"medicine\":\"Spasmonil\"}"}}]})
    asked = []
    original = agent.ask_sarvam

    async def spy(key, messages, tools=None, schema=None):
        asked.append(messages)
        return await original(key, messages, tools)

    monkeypatch.setattr(agent, "ask_sarvam", spy)
    reply = decide("the first one I showed you, is it okay?", labelRead=True, shelf=["Spasmonil", "Okacet"])
    assert reply == {"action": {"name": "read_medicine", "args": {"topic": "expiry", "medicine": "Spasmonil"}}}
    assert "Medicines shown in this session: Spasmonil; Okacet." in asked[0][1]["content"]
    assert agent.valid_action("read_medicine", {"topic": "shelf", "detail": "expires in 2029"})["args"]["topic"] == "shelf"
    assert client.post("/api/agent", json={"mode": "decide", "lang": "en", "text": "x", "shelf": ["a"] * 21}).status_code == 422


def test_history_is_limited(monkeypatch):
    sarvam(monkeypatch, TALK_REPLY)
    many = [{"role": "user", "text": "hi"}] * 13
    assert client.post("/api/agent", json={"mode": "decide", "lang": "en", "text": "hi", "history": many}).status_code == 422
    assert client.post("/api/agent", json={"mode": "decide", "lang": "en", "text": "x" * 501}).status_code == 422


# ---------- rules when the model is unavailable ----------
def test_no_key_or_switched_off(monkeypatch):
    assert decide() == {"error": "key_not_set"}
    assert client.get("/api/status").json()["agent"] is False
    asked = sarvam(monkeypatch, TOOL_REPLY)
    assert client.get("/api/status").json()["agent"] is True, "on by default when the Sarvam key is set"
    monkeypatch.setenv("CONVERSATION", "rules")
    assert decide() == {"error": "off"} and asked == []
    assert client.get("/api/status").json()["agent"] is False


def test_asked_for_but_no_key(monkeypatch):
    monkeypatch.setenv("CONVERSATION", "sarvam")
    assert decide() == {"error": "key_not_set"}
    assert client.get("/api/status").json()["agent"] is False


@pytest.mark.parametrize("failure", [httpx.ReadTimeout("slow"), httpx.ConnectError("down"), KeyError("choices")])
def test_slow_or_failing_model(monkeypatch, failure):
    sarvam(monkeypatch, failure)
    assert decide() == {"error": "unavailable"}


def test_empty_reply_or_empty_draft(monkeypatch):
    asked = sarvam(monkeypatch, {"content": "  ", "tool_calls": None})
    assert decide() == {"error": "unavailable"}
    assert client.post("/api/agent", json={"mode": "word", "lang": "en", "draft": " "}).json() == {"error": "unavailable"}
    assert len(asked) == 1, "an empty draft is not sent"


def test_rate_limited(monkeypatch):
    sarvam(monkeypatch, TALK_REPLY)
    for _ in range(agent.AGENT_CALLS_PER_MINUTE):
        assert "say" in decide()
    assert decide() == {"error": "rate_limited"}


def test_the_key_goes_only_in_the_header(monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "secret-key")
    seen = {}

    class FakeClient:
        async def post(self, url, headers, json, timeout):
            seen.update(url=url, headers=headers, body=json, timeout=timeout)
            return httpx.Response(200, json={"choices": [{"message": TOOL_REPLY}]}, request=httpx.Request("POST", url))

    HttpClient.use(FakeClient())
    assert decide()["action"]["name"] == "read_medicine"
    assert seen["url"] == agent.SARVAM_CHAT_URL and seen["headers"] == {"api-subscription-key": "secret-key"}
    assert seen["body"]["model"] == "sarvam-105b-conversations" and seen["timeout"] == agent.AGENT_TIMEOUT_S
    assert "secret-key" not in json.dumps(seen["body"])


# ---------- agent-context-and-caching ----------
def request(mode, text, history=(), **extra):
    return agent.AgentRequest(mode=mode, lang="en", text=text, draft="The expiry is on May 2030.",
                              history=[{"role": "user", "text": h} for h in history], **extra)


def test_same_prefix_for_two_decide_requests():
    a = agent.decide_messages(request("decide", "when does it expire"))
    b = agent.decide_messages(request("decide", "what is it", history=["hello"], waitingFor="offer", offer="all"))
    assert a[0] == b[0]  # the system prompt, byte for byte
    assert json.dumps(agent.tool_schemas()) == json.dumps(agent.tool_schemas())


def test_changing_parts_come_after_the_fixed_parts():
    for build, mode in ((agent.decide_messages, "decide"), (agent.word_messages, "word")):
        messages = build(request(mode, "hi", history=["one", "two"]))
        assert messages[0]["role"] == "system" and messages[0]["content"].startswith("You are Voice for Eyes")
        assert [m["content"] for m in messages[-3:-1]] == ["one", "two"] and messages[-1]["role"] == "user"
        assert "hi" in messages[-1]["content"]  # the user's words are the very last message


def test_the_tool_list_is_built_once():
    assert agent.tool_schemas() is agent.tool_schemas()
