"""Builds ticket cards in Microsoft's Adaptive Card format (schema 1.5).

The layouts follow the Time Off Request, Issue and Expense Report samples in Microsoft's
designer: https://adaptivecards.microsoft.com/designer
"""

import os

from .assistant import TicketDraft

CARD_TYPE = "application/vnd.microsoft.card.adaptive"
MESSAGE_TYPE = "application/vnd.microsoft.activity.message"
ERROR_TYPE = "application/vnd.microsoft.error"


# Teams needs a public https address with PNG versions of these images.
IMAGES = os.getenv("CARD_IMAGES_URL", "/static/cards")
TEAM_ICONS = {"HR": "PeopleTeam", "IT": "Laptop", "Finance": "Money", "Security": "Shield", "Facilities": "Building"}
PRIORITY_COLORS = {"Low": "Good", "Normal": "Accent", "High": "Attention"}


def card(speak: str, *body: dict) -> dict:
    return {
        "type": "AdaptiveCard",
        "$schema": "https://adaptivecards.io/schemas/adaptive-card.json",
        "version": "1.5",
        "speak": speak,
        "body": list(body),
    }


def text(value: str, **options) -> dict:
    return {"type": "TextBlock", "text": value, "wrap": True, **options}


def icon(name: str, color: str, size: str = "Small", **options) -> dict:
    return {"type": "Icon", "name": name, "color": color, "size": size, **options}


def image(name: str, description: str, **options) -> dict:
    return {
        "type": "Image",
        "url": f"{IMAGES}/{name}.svg",
        "altText": description,
        "style": "RoundedCorners",
        **options,
    }


def column(*items: dict, width: str = "stretch", **options) -> dict:
    return {"type": "Column", "width": width, "items": list(items), **options}


def columns(*items: dict, **options) -> dict:
    return {"type": "ColumnSet", "columns": list(items), **options}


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
        "type": "Input.ChoiceSet",
        "id": name,
        "label": label,
        "value": value,
        "choices": [{"title": o, "value": o} for o in options],
    }


def execute(title: str, verb: str, **options) -> dict:
    """Older Teams clients don't know Action.Execute, so they use the fallback."""
    return {
        "type": "Action.Execute",
        "title": title,
        "verb": verb,
        **options,
        "fallback": {
            "type": "Action.Submit",
            "title": title,
            **options,
            "data": {"verb": verb, **options.get("data", {})},
        },
    }


def tile(icon_name: str, value: str, label: str, color: str = "Accent") -> dict:
    return column(
        icon(icon_name, color, horizontalAlignment="Center"),
        text(value, color=color, weight="Bolder", horizontalAlignment="Center", spacing="Small"),
        text(label, size="Small", isSubtle=True, horizontalAlignment="Center", spacing="None"),
    )


def ticket_form(draft: TicketDraft) -> dict:
    return card(
        f"New support ticket: {draft.subject}",
        text("New support ticket", size="Large", weight="Bolder", style="heading"),
        image("banner", "A support ticket surrounded by icons for each team"),
        text_input("subject", "Subject", draft.subject, 120),
        text_input("details", "Details", draft.details, 2000, isMultiline=True),
        columns(
            column(choice("team", "Team", draft.team, list(TEAM_ICONS))),
            column(choice("priority", "Priority", draft.priority, list(PRIORITY_COLORS))),
        ),
        {
            "type": "ActionSet",
            "separator": True,
            "spacing": "Large",
            "actions": [
                execute("Send ticket", "sendTicket", style="positive", iconUrl="icon:Send"),
                execute("Discard", "discardTicket", associatedInputs="none"),
            ],
        },
    )


def summary(ticket: dict) -> list[dict]:
    team, priority, sent = ticket["team"], ticket["priority"], ticket["created_at"]
    return [
        text(ticket["details"], isSubtle=True, maxLines=4),
        {
            "type": "Container",
            "style": "accent",
            "showBorder": True,
            "roundedCorners": True,
            "items": [
                columns(
                    tile(TEAM_ICONS[team], team, "Team"),
                    tile("Flag", priority, "Priority", PRIORITY_COLORS[priority]),
                    tile("Clock", f"{{{{TIME({sent})}}}}", f"{{{{DATE({sent},COMPACT)}}}}"),
                )
            ],
        },
    ]


def ticket_sent(ticket: dict) -> dict:
    """The confirmation that replaces the form in the chat."""
    team = ticket["team"]
    return card(
        f"Ticket {ticket['id']} sent to {team}: {ticket['subject']}",
        columns(
            column(image(team.lower(), f"{team} team", width="44px", height="44px"), width="auto"),
            column(
                text(ticket["subject"], weight="Bolder", style="heading"),
                columns(
                    column(text(f"Ticket {ticket['id']}", size="Small", isSubtle=True), width="auto"),
                    column(icon("CheckmarkCircle", "Good", "xxSmall"), width="auto", verticalContentAlignment="Center"),
                    column(text(f"Sent to {team}", size="Small", weight="Bolder", color="Good"), width="auto", spacing="Small"),
                    spacing="Small",
                ),
            ),
        ),
        *summary(ticket),
    )


def ticket_details(ticket: dict) -> dict:
    """What an employee sees when they open one of their tickets."""
    return card(f"Ticket {ticket['id']}, {ticket['status']}", *summary(ticket))


def ticket_support(ticket: dict) -> dict:
    """What the support team sees: the same details, with actions to handle the ticket."""
    actions = {
        "Open": [("Start work", "In progress"), ("Resolve", "Resolved")],
        "In progress": [("Resolve", "Resolved")],
        "Resolved": [("Reopen", "Open")],
    }[ticket["status"]]
    buttons = [execute(title, "setStatus", data={"id": ticket["id"], "status": status}) for title, status in actions]
    if ticket["status"] != "Resolved":
        buttons[0] |= {"style": "positive"}
    return card(
        f"Ticket {ticket['id']}, {ticket['status']}",
        *summary(ticket),
        {"type": "ActionSet", "actions": buttons},
    )
