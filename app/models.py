"""Data shared by the assistant, the cards, the ticket store and the web server."""

from typing import Literal, get_args

from pydantic import BaseModel, Field

# To add a team, also give it words in assistant.py, an icon in cards.py and a picture in static/cards.
Team = Literal["HR", "IT", "Finance", "Security", "Facilities"]
Priority = Literal["Low", "Normal", "High"]
Status = Literal["Open", "In progress", "Resolved"]
TEAMS: tuple[str, ...] = get_args(Team)
PRIORITIES: tuple[str, ...] = get_args(Priority)


class TicketDraft(BaseModel):
    subject: str = Field(min_length=3, max_length=120)
    details: str = Field(min_length=3, max_length=2000)
    team: Team
    priority: Priority = "Normal"


class Source(BaseModel):
    number: int
    section_id: str
    document: str
    heading: str
    text: str


class Reply(BaseModel):
    answer: str
    sources: list[Source] = []
    ticket: TicketDraft | None = None  # shown straight away
    optional_ticket: TicketDraft | None = None  # offered behind a button
    mode: Literal["ai", "search"]
    notice: str | None = None
