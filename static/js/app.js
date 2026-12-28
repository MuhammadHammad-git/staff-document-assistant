/* Starts the page. */

import { setAi } from "./chat.js";
import { $, get } from "./dom.js";
import { listDocuments, restorePaneWidth, showView } from "./panel.js";
import { wakeSkipper } from "./skipper.js";
import { loadTickets } from "./tickets.js";

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
}

async function start() {
  setTheme(matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  showView("chat");
  wakeSkipper().catch(() => {}); // without it, the still picture stays
  restorePaneWidth();
  const info = await (await get("/api/info")).json();
  setAi(info.ai);
  $("mode").textContent = info.ai ? "Harbourline's little helper" : "Search only, no AI key";
  listDocuments(info.documents);
  await loadTickets();
}

$("theme").addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
start().catch(() => { $("mode").textContent = "Couldn't connect to the server"; });
