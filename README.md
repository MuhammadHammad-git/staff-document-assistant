# Skipper, a friendly helper that finds answers

Skipper is a Teams-style assistant that answers staff questions from company documents, shows the source of each answer, and drafts a support ticket when the documents don't cover the question.

Harbourline Logistics and all its documents are fictional.

## What it does

- **Answers with sources.** Each citation opens the section it came from.
- **Streams answers safely.** Text appears as it's written, but only after the answer names a real document section.
- **Offers quick follow-ups.** Buttons such as "Explain it more simply" stay on the question just asked.
- **Declines when there's no evidence.** An AI answer that cites no retrieved section isn't shown. The person is offered a ticket instead.
- **Uses Microsoft Adaptive Cards for tickets.** The person edits the card and sends it. A confirmation card then replaces it.
- **Shows both sides of a ticket.** "My tickets" is the employee's view. "Support team" is the team's view, with buttons to start, resolve or reopen a ticket. The demo shows both to everyone.
- **Keeps people in control.** The AI can draft a ticket, but only the person can send it.
- **Keeps working if the AI is down.** It shows the best matching section instead.

## Run it

You need Python 3.12.

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

Open http://localhost:8000. It works straight away in search-only mode.

To turn on AI answers, copy `.env.example` to `.env`, add a [Groq API key](https://console.groq.com/keys), and restart. In this mode, questions and matching document sections are sent to Groq.

## How it works

1. Documents are split into sections and ranked with BM25 keyword search.
2. The model gets the best sections and two tools: `search_documents` and `draft_ticket`. It can search again if the first results don't help.
3. The server removes citations to sections that were never retrieved.
4. The server builds each ticket as [Adaptive Card](https://adaptivecards.io) JSON (schema 1.5). The layouts follow samples from Microsoft's [card designer](https://adaptivecards.microsoft.com/designer). The page draws them with Microsoft's open-source renderer, plus a small extension in `static/js/cards.js` for the newer `Icon` element, rounded corners and button icons.
5. Card buttons use `Action.Execute`. The server replies in the same format a Teams bot uses, with either a new card or a message.
6. Tickets are saved to a local SQLite file.

The interface follows Fluent 2 colours and type sizes, in light and dark.

### Moving it into Teams

This is a web page, not a Teams app. The card JSON in `app/cards.py` is in the format Teams accepts, but it hasn't been tested there. A Teams version would also need a registered bot, sign-in, and PNG card images at a public web address (set `CARD_IMAGES_URL`, and change the `.svg` ending in `app/cards.py`).

## Test results

26 sample questions, search only, no AI model:

| Check | Result |
|---|---|
| Correct section ranked first | 19 of 20 |
| Correct section in the top 4 | 20 of 20 |
| Answered correctly without AI | 13 of 20 |
| Declined when no answer exists | 6 of 6 |

The questions and the synonym list were written together, so expect lower scores on new questions. AI answer quality isn't measured here.

```powershell
.venv\Scripts\python -m evals.run
.venv\Scripts\python -m pip install -r requirements-dev.txt
.venv\Scripts\python -m pytest
```

## Credits

Icons are from Microsoft's [Fluent UI System Icons](https://github.com/microsoft/fluentui-system-icons) (MIT). The card renderer is [Adaptive Cards](https://github.com/microsoft/AdaptiveCards) (MIT).

## Limits

- Groq's free plan limits requests per minute (10 on the account used for testing). Past the limit, the app shows search results instead.
- It isn't made by or affiliated with Microsoft.
- There is no sign-in, so run it locally only.
- Keyword search suits a small set of documents. A larger set would need embeddings.
- A valid citation shows where an answer came from. It doesn't prove the model read it correctly.
