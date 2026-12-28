import json
import re
import sqlite3
from contextlib import closing
from pathlib import Path

import httpx
import pytest

from app.assistant import NOT_FOUND, TEAM_WORDS, Assistant
from app.cards import PRIORITY_COLORS, TEAM_ICONS, ticket_form, ticket_sent
from app.chat_model import ChatModel
from app.models import PRIORITIES, TEAMS, TicketDraft
from app.retrieval import SearchIndex, load_sections
from app.tickets import TicketStore

INDEX = SearchIndex(load_sections(Path(__file__).parent.parent / "documents"))


def tool(name, **arguments):
    call = {"id": "c1", "type": "function", "function": {"name": name, "arguments": json.dumps(arguments)}}
    return {"role": "assistant", "content": None, "tool_calls": [call]}


def text(content):
    return {"role": "assistant", "content": content}


def as_stream(message):
    """The message in small pieces, the way the AI service streams it."""
    deltas = [{"content": piece} for piece in re.findall(r"(?s).{1,3}", message["content"] or "")]
    for i, call in enumerate(message.get("tool_calls", [])):
        name, arguments = call["function"]["name"], call["function"]["arguments"]
        deltas.append({"tool_calls": [{"index": i, "id": call["id"], "function": {"name": name, "arguments": ""}}]})
        deltas += [{"tool_calls": [{"index": i, "function": {"arguments": a}}]} for a in re.findall(r"(?s).{1,9}", arguments)]
    lines = [json.dumps({"choices": [{"delta": d}]}) for d in deltas] + ["[DONE]"]
    return "".join(f"data: {line}\n\n" for line in lines)


def scripted(*messages):
    """An assistant whose AI service returns these messages in order."""
    requests, queue = [], list(messages)

    def handler(request):
        requests.append(json.loads(request.content))
        return httpx.Response(200, text=as_stream(queue.pop(0)))

    return assistant_with(handler), requests


def assistant_with(handler):
    client = httpx.Client(transport=httpx.MockTransport(handler))
    return Assistant(INDEX, ChatModel("test-key", "test-model", client))


def test_answer_keeps_real_citations_and_drops_invented_ones():
    bot, _ = scripted(text("You get 22 days [1][99]."))
    reply = bot.reply("How much annual leave do I get?", [])
    assert reply.answer == "You get 22 days [1]."
    assert reply.optional_ticket and not reply.ticket
    assert [s.heading for s in reply.sources] == ["Annual leave"]


def test_answer_without_evidence_is_replaced_by_a_ticket():
    bot, _ = scripted(text("Yes, dogs are welcome on Fridays."))
    reply = bot.reply("Can I bring my dog?", [])
    assert reply.answer == NOT_FOUND
    assert reply.ticket and not reply.sources


def test_answer_streams_once_it_names_a_real_section():
    bot, _ = scripted(text("[1] You get **22 days** [1][99]. Ask HR [1]."))
    *parts, reply = bot.stream("How much annual leave do I get?", [])
    assert len(parts) > 5 and parts[-1] == reply.answer == "You get 22 days [1]. Ask HR [1]."
    assert all(b.startswith(a) for a, b in zip(parts, parts[1:]))
    assert not any("*" in p or "99" in p for p in parts)


@pytest.mark.parametrize("content", ["Yes, dogs are welcome.", "[99] Yes, dogs are welcome [99].", "[1] NO_ANSWER [1]"])
def test_unsupported_text_is_never_streamed(content):
    bot, _ = scripted(text(content))
    (reply,) = bot.stream("Can I bring my dog?", [])
    assert reply.answer == NOT_FOUND


def test_connection_lost_while_streaming_falls_back_to_search():
    def cut_off():
        yield as_stream(text("[1] You get 22 days")).split("data: [DONE]")[0].encode()
        raise httpx.ReadError("lost")

    bot = assistant_with(lambda r: httpx.Response(200, content=cut_off()))
    *parts, reply = bot.stream("How much annual leave do I get?", [])
    assert parts and reply.mode == "search" and "couldn't be reached" in reply.notice


def test_model_can_search_again():
    bot, requests = scripted(tool("search_documents", query="hotel limit"), text("It is $180 [2]."))
    reply = bot.reply("password", [])
    result = requests[1]["messages"][-1]
    assert result["role"] == "tool" and "$180" in result["content"]
    assert [s.heading for s in reply.sources] == ["Hotels and flights"]


def test_model_drafts_ticket_without_sending_it():
    bot, _ = scripted(
        tool("draft_ticket", subject="Broken chair", details="Needs a new chair", team="Facilities", priority="Low"),
        text("Chairs are always replaced for free. **Subject:** Broken chair"),
    )
    reply = bot.reply("My chair is broken", [])
    assert reply.ticket.team == "Facilities"
    assert reply.answer == "I've drafted a ticket for Facilities. Check the details, then send it."


def test_cited_answer_with_a_ticket_says_it_is_only_a_draft():
    bot, _ = scripted(
        tool("draft_ticket", subject="Broken laptop", details="Cracked screen", team="IT", priority="Normal"),
        text("IT will lend you a laptop [1]."),
    )
    reply = bot.reply("My laptop breaks", [])
    assert reply.sources
    assert reply.answer.endswith("[1].\n\nI've drafted a ticket for IT. Check the details, then send it.")


def test_no_answer_hides_unrelated_sources():
    bot, _ = scripted(
        tool("draft_ticket", subject="Dog policy", details="Are dogs allowed?", team="HR", priority="Low"),
        text("NO_ANSWER [1][2]"),
    )
    reply = bot.reply("Can I bring my dog to the office?", [])
    assert not reply.sources
    assert reply.answer == "I've drafted a ticket for HR. Check the details, then send it."


def test_quick_follow_up_stays_on_topic():
    bot, requests = scripted(text("In short: up to $240 a night in London [1]."))
    topic = "How much can I spend on a hotel in London?"
    reply = bot.reply("Explain it more simply", [], topic)
    assert [s.heading for s in reply.sources] == ["Hotels and flights"]
    assert topic in requests[0]["messages"][-1]["content"]
    assert reply.optional_ticket.subject == topic


def test_invalid_tool_arguments_do_not_crash():
    bot, requests = scripted(tool("draft_ticket", subject="x", team="Nobody"), text("Sorry."))
    assert bot.reply("Help me", []).ticket
    assert "Invalid arguments" in requests[1]["messages"][-1]["content"]


def test_tool_loop_stops():
    bot, requests = scripted(*[tool("search_documents", query="leave")] * 4)
    assert bot.reply("Annual leave?", []).answer == NOT_FOUND
    assert len(requests) == 4


@pytest.mark.parametrize("status,words", [(401, "key was rejected"), (429, "limit"), (500, "problem")])
def test_service_errors_fall_back_to_search(status, words):
    reply = assistant_with(lambda r: httpx.Response(status)).reply("How much annual leave do I get?", [])
    assert reply.mode == "search" and words in reply.notice
    assert "22 days" in reply.answer


def test_no_connection_falls_back_to_search():
    def fail(request):
        raise httpx.ConnectError("offline")

    assert "22 days" in assistant_with(fail).reply("Annual leave?", []).answer


def test_every_team_and_priority_is_set_up():
    assert set(TEAM_ICONS) == set(TEAMS) and set(TEAM_WORDS) < set(TEAMS)  # Facilities gets the rest
    assert set(PRIORITY_COLORS) == set(PRIORITIES)


def test_every_image_and_icon_on_the_cards_exists():
    static = Path(__file__).parent.parent / "static"
    for team in TEAMS:
        draft = TicketDraft(subject="Broken chair", details="Replace it", team=team, priority="High")
        ticket = {"id": 1, **draft.model_dump(), "created_at": "2026-12-28T10:00:00Z"}
        cards = json.dumps([ticket_form(draft), ticket_sent(ticket)])
        for name in re.findall(r'"type": "Icon", "name": "(\w+)"', cards) + re.findall(r'"icon:(\w+)"', cards):
            assert (static / f"icons/{name}.svg").exists(), name
        for path in re.findall(r'"/static/(cards/\w+\.svg)"', cards):
            assert (static / path).exists(), path


def test_works_without_a_key():
    bot = Assistant(INDEX)
    assert "14 characters" in bot.reply("I forgot my password", []).answer
    assert bot.reply("Can I bring my dog to the office?", []).ticket


def test_tickets_are_saved(tmp_path):
    store = TicketStore(tmp_path / "t.db")
    store.create(TicketDraft(subject="Broken chair", details="Replace it", team="Facilities"))
    assert TicketStore(tmp_path / "t.db").recent()[0]["subject"] == "Broken chair"


def test_older_databases_get_a_status(tmp_path):
    path = tmp_path / "old.db"
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("CREATE TABLE tickets (id INTEGER PRIMARY KEY, subject, details, team, priority, created_at)")
        db.execute("INSERT INTO tickets VALUES (1, 'Broken chair', 'Replace it', 'Facilities', 'Low', '')")
    assert TicketStore(path).recent()[0]["status"] == "Open"


def test_api(tmp_path, monkeypatch):
    monkeypatch.setenv("TICKETS_DB", str(tmp_path / "api.db"))
    monkeypatch.setenv("GROQ_API_KEY", "")
    from fastapi.testclient import TestClient

    from app.main import app

    client = TestClient(app)
    assert client.get("/").status_code == 200
    assert client.post("/api/ask", json={"question": "  "}).status_code == 422

    def ask(question):
        lines = client.post("/api/ask", json={"question": question}).text.splitlines()
        return json.loads(lines[-1])["reply"]

    assert ask("When is payday?")["sources"]
    reply = ask("Where can I park my bike?")
    card = reply["card"]
    assert card["type"] == "AdaptiveCard" and card["body"][2]["value"] == "Where can I park my bike?"

    def act(verb, data):
        return client.post("/api/card-action", json={"action": {"verb": verb, "data": data}}).json()

    assert act("discardTicket", {})["type"].endswith("activity.message")
    assert act("sendTicket", {"subject": ""})["statusCode"] == 400
    assert client.get("/api/tickets").json() == []
    sent = act("sendTicket", reply["ticket"])
    assert sent["type"] == "application/vnd.microsoft.card.adaptive"
    assert sent["value"]["speak"] == "Ticket 1 sent to Facilities: Where can I park my bike?"
    assert client.get("/api/tickets").json()[0]["status"] == "Open"
    assert act("setStatus", {"id": 1, "status": "Resolved"})["statusCode"] == 200
    assert client.get("/api/tickets").json()[0]["status"] == "Resolved"
    assert act("setStatus", {"id": 1, "status": "Deleted"})["statusCode"] == 400
    assert act("setStatus", {"id": 99, "status": "Open"})["statusCode"] == 400
