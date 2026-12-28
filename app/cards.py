"""Builds ticket cards in Microsoft's Adaptive Card format (schema 1.5).

Teams accepts this same JSON in a bot message, so the cards aren't tied to this web page.
"""

from .assistant import TicketDraft

CARD_TYPE = "application/vnd.microsoft.card.adaptive"
MESSAGE_TYPE = "application/vnd.microsoft.activity.message"
ERROR_TYPE = "application/vnd.microsoft.error"


def card(*body: dict) -> dict:
    return {
        "type": "AdaptiveCard",
        "$schema": "http://adaptivecards.io/schemas/adaptive-card.json",
        "version": "1.5",
        "body": list(body),
    }


def text(value: str, **options) -> dict:
    return {"type": "TextBlock", "text": value, "wrap": True, **options}


def text_input(name: str, label: str, value: str, limit: int, **options) -> dict:
    return {
        "type": "Input.Text",
        "id": name,
        "label": label,
        "value": value,
        "maxLength": limit,
        "isRequired": True,
        "regex": r"^[\s\S]{3,}$",
        "errorMessage": "Enter at least 3 characters.",
        **options,
    }


def choice(name: str, label: str, value: str, options: list[str]) -> dict:
    return {
        "type": "Column",
        "width": "stretch",
        "items": [
            {
                "type": "Input.ChoiceSet",
                "id": name,
                "label": label,
                "value": value,
                "choices": [{"title": o, "value": o} for o in options],
            }
        ],
    }


def execute(title: str, verb: str, **options) -> dict:
    """Older Teams clients don't know Action.Execute, so they use the fallback."""
    return {
        "type": "Action.Execute",
        "title": title,
        "verb": verb,
        **options,
        "fallback": {"type": "Action.Submit", "title": title, "data": {"verb": verb}, **options},
    }


def ticket_form(draft: TicketDraft) -> dict:
    return card(
        text("New ticket", size="Large", weight="Bolder", style="heading"),
        text("Check the details before you send it.", isSubtle=True, spacing="None"),
        text_input("subject", "Subject", draft.subject, 120),
        text_input("details", "Details", draft.details, 2000, isMultiline=True),
        {
            "type": "ColumnSet",
            "columns": [
                choice("team", "Team", draft.team, ["HR", "IT", "Finance", "Security", "Facilities"]),
                choice("priority", "Priority", draft.priority, ["Low", "Normal", "High"]),
            ],
        },
        {
            "type": "ActionSet",
            "actions": [
                execute("Send ticket", "sendTicket"),
                execute("Discard", "discardTicket", associatedInputs="none"),
            ],
        },
    )


def ticket_sent(ticket: dict) -> dict:
    return card(
        text(f"Ticket {ticket['id']} sent to {ticket['team']}", color="Good", weight="Bolder", size="Small"),
        text(ticket["subject"], size="Medium", weight="Bolder", spacing="Small", style="heading"),
        text(ticket["details"], isSubtle=True, spacing="Small", maxLines=4),
        {
            "type": "FactSet",
            "separator": True,
            "facts": [
                {"title": "Team", "value": ticket["team"]},
                {"title": "Priority", "value": ticket["priority"]},
                {"title": "Sent", "value": f"{{{{DATE({ticket['created_at']},SHORT)}}}} {{{{TIME({ticket['created_at']})}}}}"},
            ],
        },
    )
