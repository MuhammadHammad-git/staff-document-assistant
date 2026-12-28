/* Tickets: the same tickets from the employee's side and the support team's side. */

import { renderCard } from "./cards.js";
import { $, el, get } from "./dom.js";

const NOTES = {
  mine: "What an employee sees: tickets they sent, and how each one is going.",
  support: "What the support team sees: tickets to work on. In a real setup, employees wouldn't see this view.",
};
let side = "mine";
let tickets = [];

function ticketRow(ticket, open) {
  const support = side === "support";
  const sub = el("span", { className: "sub" }, `Ticket ${ticket.id}, ${ticket.team}`);
  if (support && ticket.priority === "High") sub.append(", ", el("span", { className: "high" }, "High priority"));
  const status = el("span", { className: "status" }, ticket.status);
  status.dataset.status = ticket.status;
  const row = el("details", { className: "ticket", open },
    el("summary", {},
      el("img", { src: `/static/cards/${ticket.team.toLowerCase()}.svg`, alt: "" }),
      el("span", {}, el("span", { className: "title", title: ticket.subject }, ticket.subject), sub),
      status),
    renderCard(support ? ticket.support_card : ticket.card));
  row.dataset.id = ticket.id;
  return row;
}

function renderTickets() {
  const open = new Set([...document.querySelectorAll(".ticket[open]")].map((r) => r.dataset.id));
  for (const button of document.querySelectorAll("[data-side]")) {
    button.setAttribute("aria-pressed", button.dataset.side === side);
  }
  $("side-note").textContent = NOTES[side];
  // The team sees unfinished work first, then high priority. Employees see their newest first.
  const urgency = (t) => (t.status === "Resolved" ? 10 : 0) + ["High", "Normal", "Low"].indexOf(t.priority);
  const list = side === "support" ? [...tickets].sort((a, b) => urgency(a) - urgency(b)) : tickets;
  $("ticket-list").replaceChildren(...(list.length
    ? list.map((t) => ticketRow(t, open.has(String(t.id))))
    : [el("p", { className: "empty" }, side === "support" ? "No tickets to work on." : "No tickets yet. Tickets you send appear here.")]));
}

export async function loadTickets() {
  tickets = await (await get("/api/tickets")).json();
  const unresolved = tickets.filter((t) => t.status !== "Resolved").length;
  $("count").textContent = unresolved;
  $("count").hidden = !unresolved;
  renderTickets();
}

document.querySelector(".switch").addEventListener("click", (event) => {
  const button = event.target.closest("[data-side]");
  if (!button) return;
  side = button.dataset.side;
  renderTickets();
});

document.addEventListener("tickets-changed", loadTickets);
