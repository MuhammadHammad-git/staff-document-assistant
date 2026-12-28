"""Stores tickets in a local SQLite file."""

import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

from .assistant import TicketDraft


class TicketStore:
    def __init__(self, path: Path):
        self.path = path
        with closing(self.connect()) as db, db:
            db.execute(
                """CREATE TABLE IF NOT EXISTS tickets (
                    id INTEGER PRIMARY KEY AUTOINCREMENT, subject TEXT NOT NULL,
                    details TEXT NOT NULL, team TEXT NOT NULL, priority TEXT NOT NULL,
                    created_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Open')"""
            )
            # Databases made before tickets had a status.
            if "status" not in [c["name"] for c in db.execute("PRAGMA table_info(tickets)")]:
                db.execute("ALTER TABLE tickets ADD COLUMN status TEXT NOT NULL DEFAULT 'Open'")

    def connect(self) -> sqlite3.Connection:
        db = sqlite3.connect(self.path)
        db.row_factory = sqlite3.Row
        return db

    def create(self, draft: TicketDraft) -> dict:
        created = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        with closing(self.connect()) as db, db:
            ticket_id = db.execute(
                "INSERT INTO tickets (subject, details, team, priority, created_at) VALUES (?,?,?,?,?)",
                (draft.subject, draft.details, draft.team, draft.priority, created),
            ).lastrowid
        return {"id": ticket_id, **draft.model_dump(), "created_at": created, "status": "Open"}

    def set_status(self, ticket_id: int, status: str) -> bool:
        with closing(self.connect()) as db, db:
            return db.execute("UPDATE tickets SET status = ? WHERE id = ?", (status, ticket_id)).rowcount == 1

    def recent(self) -> list[dict]:
        with closing(self.connect()) as db:
            return [dict(r) for r in db.execute("SELECT * FROM tickets ORDER BY id DESC LIMIT 50")]
