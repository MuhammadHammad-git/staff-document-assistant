"""Web server. Run: python -m uvicorn app.main:app --port 8000"""

import json
import os
from collections.abc import Iterator
from pathlib import Path
from typing import Literal

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ValidationError

from .assistant import Assistant
from .cards import CARD_TYPE, ERROR_TYPE, MESSAGE_TYPE, ticket_details, ticket_form, ticket_sent, ticket_support
from .chat_model import ChatModel
from .models import Reply, Status, TicketDraft
from .retrieval import SearchIndex, load_sections
from .tickets import TicketStore

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

sections = load_sections(ROOT / "documents")
api_key = os.getenv("GROQ_API_KEY", "").strip()
model = os.getenv("GROQ_MODEL", "").strip() or "openai/gpt-oss-120b"
assistant = Assistant(SearchIndex(sections), ChatModel(api_key, model) if api_key else None)
tickets = TicketStore(Path(os.getenv("TICKETS_DB") or ROOT / "tickets.db"))
app = FastAPI(title="Skipper")


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=4000)


class Question(BaseModel):
    question: str = Field(min_length=1, max_length=500, pattern=r"\S")
    history: list[Turn] = Field(default=[], max_length=6)
    topic: str | None = Field(default=None, max_length=500)


class ReplyWithCard(Reply):
    card: dict | None = None


class CardAction(BaseModel):
    verb: str
    data: dict = {}


class CardInvoke(BaseModel):
    action: CardAction


class StatusChange(BaseModel):
    id: int
    status: Status


@app.post("/api/ask")
def ask(body: Question) -> StreamingResponse:
    """Sends one JSON object per line: {"text": answer so far} as it is written, then {"reply": ...}."""

    def lines() -> Iterator[str]:
        for part in assistant.stream(body.question.strip(), [t.model_dump() for t in body.history], body.topic):
            if isinstance(part, str):
                yield json.dumps({"text": part}) + "\n"
                continue
            draft = part.ticket or part.optional_ticket
            reply = ReplyWithCard(**part.model_dump(), card=ticket_form(draft) if draft else None)
            yield json.dumps({"reply": reply.model_dump()}) + "\n"

    return StreamingResponse(lines(), media_type="application/x-ndjson", headers={"Cache-Control": "no-store"})


@app.get("/api/info")
def info() -> dict:
    documents: dict[str, list[dict]] = {}
    for s in sections:
        documents.setdefault(s.document, []).append({"id": s.id, "heading": s.heading, "text": s.text})
    return {"ai": bool(assistant.chat), "documents": documents}


@app.get("/api/tickets")
def list_tickets() -> list[dict]:
    return [{**t, "card": ticket_details(t), "support_card": ticket_support(t)} for t in tickets.recent()]


@app.post("/api/card-action")
def card_action(body: CardInvoke) -> dict:
    """Uses the same request and response shape as a Teams adaptiveCard/action invoke."""
    handle = CARD_ACTIONS.get(body.action.verb)
    return handle(body.action.data) if handle else error("BadRequest", "This action isn't supported.")


def send_ticket(data: dict) -> dict:
    try:
        draft = TicketDraft(**data)
    except ValidationError:
        return error("BadRequest", "Some details are missing or too long. Check them and try again.")
    return success(CARD_TYPE, ticket_sent(tickets.create(draft)))


def discard_ticket(data: dict) -> dict:
    return success(MESSAGE_TYPE, "Ticket discarded. Nothing was sent.")


def set_status(data: dict) -> dict:
    try:
        change = StatusChange(**data)
    except ValidationError:
        return error("BadRequest", "That status isn't supported.")
    if not tickets.set_status(change.id, change.status):
        return error("NotFound", "That ticket no longer exists.")
    return success(MESSAGE_TYPE, f"Ticket {change.id}: {change.status}")


CARD_ACTIONS = {"sendTicket": send_ticket, "discardTicket": discard_ticket, "setStatus": set_status}


def success(kind: str, value: dict | str) -> dict:
    return {"statusCode": 200, "type": kind, "value": value}


def error(code: str, message: str) -> dict:
    return {"statusCode": 400, "type": ERROR_TYPE, "value": {"code": code, "message": message}}


@app.get("/")
def home() -> FileResponse:
    return FileResponse(ROOT / "static/index.html")


app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")
