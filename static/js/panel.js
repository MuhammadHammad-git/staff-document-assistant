/* The three views (chat, documents, tickets) and the side panel they open in. */

import { $, el } from "./dom.js";

export function showView(name) {
  document.body.dataset.view = name;
  for (const button of document.querySelectorAll(".rail [data-view]")) {
    button.setAttribute("aria-pressed", button.dataset.view === name);
  }
  if (name !== "chat") $("pane-title").textContent = name === "tickets" ? "Tickets" : "Documents";
}

export function openSource(id) {
  showView("documents");
  document.querySelectorAll("details.cited").forEach((d) => d.classList.remove("cited"));
  const section = $(`section-${id}`);
  section.open = true;
  section.classList.add("cited");
  section.scrollIntoView({ block: "center" });
}

export function listDocuments(documents) {
  for (const [name, sections] of Object.entries(documents)) {
    $("documents").append(el("h3", {}, name), ...sections.map((s) =>
      el("details", { id: `section-${s.id}` }, el("summary", {}, s.heading), el("p", {}, s.text))));
  }
}

document.querySelector(".rail").addEventListener("click", (event) => {
  const button = event.target.closest("[data-view]");
  // Clicking the open panel's button again closes it.
  if (button) showView(button.dataset.view === document.body.dataset.view ? "chat" : button.dataset.view);
});
$("close").addEventListener("click", () => showView("chat"));

/* Side panel width */

const DEFAULT_WIDTH = 360;
const MIN_WIDTH = 280;
const widthLimit = () => Math.max(MIN_WIDTH, Math.min(720, innerWidth - 72 - 400));

function setPaneWidth(width) {
  const value = Math.round(Math.min(widthLimit(), Math.max(MIN_WIDTH, width)));
  document.body.style.setProperty("--pane", `${value}px`);
  $("resize").setAttribute("aria-valuenow", value);
  $("resize").setAttribute("aria-valuemin", MIN_WIDTH);
  $("resize").setAttribute("aria-valuemax", widthLimit());
  return value;
}

const saveWidth = (width) => localStorage.setItem("pane-width", setPaneWidth(width));
const paneWidth = () => document.querySelector("aside").offsetWidth;

$("resize").addEventListener("pointerdown", (event) => {
  event.preventDefault();
  $("resize").setPointerCapture(event.pointerId);
  document.body.classList.add("resizing");
});
$("resize").addEventListener("pointermove", (event) => {
  if (document.body.classList.contains("resizing")) setPaneWidth(innerWidth - event.clientX);
});
$("resize").addEventListener("lostpointercapture", () => {
  document.body.classList.remove("resizing");
  saveWidth(paneWidth());
});
$("resize").addEventListener("dblclick", () => saveWidth(DEFAULT_WIDTH));
$("resize").addEventListener("keydown", (event) => {
  const step = { ArrowLeft: 24, ArrowRight: -24 }[event.key];
  if (!step) return;
  event.preventDefault();
  saveWidth(paneWidth() + step);
});

export const restorePaneWidth = () => setPaneWidth(Number(localStorage.getItem("pane-width")) || DEFAULT_WIDTH);
addEventListener("resize", restorePaneWidth);
