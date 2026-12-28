const $ = (id) => document.getElementById(id);
const history = [];
const BOT = "Skipper";
const CARD_TYPE = "application/vnd.microsoft.card.adaptive";

// Text is always set with textContent, so answers can't inject HTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/* Skipper. The drawing is placed in the page, not in an <img>, so it can look at the cursor. */

let skipper = "";

function avatar(large = false) {
  const className = large ? "avatar large" : "avatar";
  if (!skipper) return el("img", { className, src: "/static/skipper.svg", alt: "" });
  const node = el("span", { className, ariaHidden: "true" });
  node.innerHTML = skipper;
  return node;
}

async function wakeSkipper() {
  const response = await fetch("/static/skipper.svg");
  if (!response.ok) return;
  skipper = await response.text();
  for (const img of document.querySelectorAll("img.avatar")) img.replaceWith(avatar(img.classList.contains("large")));
}

const stillness = matchMedia("(prefers-reduced-motion: reduce)");

// Wider when flat and thinner when tall, so it looks like the same amount of slime.
const squash = (amount) => `translateY(${Math.min(0, amount) * 45}%) scale(${1 + amount}, ${1 - amount * 0.95})`;

function splash(node) {
  const size = node.offsetWidth;
  for (let i = 0; i < 9; i++) {
    const side = i % 2 ? 1 : -1;
    const out = side * size * (0.4 + Math.random() * 0.45);
    const up = -size * (0.25 + Math.random() * 0.45);
    const width = size * (0.05 + Math.random() * 0.06);
    const drop = el("span", { className: "drop" });
    drop.style.width = drop.style.height = `${width}px`;
    node.append(drop);
    drop.animate([
      { transform: "translate(-50%, 0) scale(1)", easing: "cubic-bezier(.2, .7, .5, 1)" },
      { transform: `translate(${out * 0.6}px, ${up}px) scale(1)`, easing: "cubic-bezier(.5, 0, .8, .4)", offset: 0.45 },
      { transform: `translate(${out}px, ${size * 0.12}px) scale(.3)` },
    ], { duration: 480 + Math.random() * 220 }).finished.finally(() => drop.remove());
  }
}

// Press to flatten Skipper. Let go and it springs back like jelly.
function squish(event) {
  const node = event.target.closest?.(".avatar");
  const drawing = node?.querySelector("svg");
  if (!drawing || event.button) return;
  event.preventDefault();
  node.classList.add("squished");
  clearTimeout(node.calm);
  const calmDown = (delay) => { node.calm = setTimeout(() => node.classList.remove("squished"), delay); };
  if (stillness.matches) return calmDown(700);

  // Start from the current shape, so quick repeated clicks stay smooth.
  const from = getComputedStyle(drawing).transform;
  node.spring?.cancel();
  const press = drawing.animate([{ transform: from }, { transform: squash(0.38) }],
    { duration: 110, easing: "cubic-bezier(.2, .8, .3, 1)", fill: "forwards" });
  node.spring = press;

  const release = async () => {
    removeEventListener("pointerup", release);
    removeEventListener("pointercancel", release);
    try { await press.finished; } catch { return; } // pressed again before it finished
    const frames = Array.from({ length: 61 }, (_, i) => {
      const t = i / 60;
      return { transform: squash(0.38 * Math.exp(-4.2 * t) * Math.cos(t * Math.PI * 9) * (1 - t)) };
    });
    node.spring = drawing.animate(frames, { duration: 1300 });
    press.cancel();
    splash(node);
    calmDown(900);
  };
  addEventListener("pointerup", release);
  addEventListener("pointercancel", release);
}
addEventListener("pointerdown", squish);

let looking = 0;
function lookAt(event) {
  if (looking || stillness.matches) return;
  looking = requestAnimationFrame(() => {
    looking = 0;
    for (const node of document.querySelectorAll(".avatar")) {
      const box = node.getBoundingClientRect();
      const x = event.clientX - box.x - box.width / 2;
      const y = event.clientY - box.y - box.height * 0.6;
      const reach = Math.max(Math.hypot(x, y), 120);
      node.style.setProperty("--look-x", (x / reach).toFixed(2));
      node.style.setProperty("--look-y", (y / reach).toFixed(2));
    }
  });
}
addEventListener("pointermove", lookAt);
addEventListener("pointerdown", lookAt);
document.documentElement.addEventListener("pointerleave", () => {
  for (const node of document.querySelectorAll(".avatar")) {
    node.style.removeProperty("--look-x");
    node.style.removeProperty("--look-y");
  }
});

const time = () => new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

async function api(path, body) {
  const response = await fetch(path, body && {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response.json();
}

/* Navigation and theme */

function showView(name) {
  document.body.dataset.view = name;
  for (const button of document.querySelectorAll(".rail [data-view]")) {
    button.setAttribute("aria-pressed", button.dataset.view === name);
  }
  if (name !== "chat") $("pane-title").textContent = name === "tickets" ? "Tickets" : "Documents";
}

function openSource(id) {
  showView("documents");
  document.querySelectorAll("details.cited").forEach((d) => d.classList.remove("cited"));
  const section = $(`section-${id}`);
  section.open = true;
  section.classList.add("cited");
  section.scrollIntoView({ block: "center" });
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
}

/* Adaptive Cards, drawn by Microsoft's renderer */

const color = (name) => ({ default: `var(${name})`, subtle: `var(${name})` });
const foregroundColors = {
  default: { default: "var(--text)", subtle: "var(--text-3)" },
  accent: color("--brand-text"), good: color("--good"), attention: color("--danger"),
};
const hostConfig = new AdaptiveCards.HostConfig({
  supportsInteractivity: true,
  fontFamily: "inherit",
  spacing: { small: 4, default: 12, medium: 16, large: 20, extraLarge: 24, padding: 16 },
  separator: { lineThickness: 1, lineColor: "var(--line)" },
  fontSizes: { small: 12, default: 14, medium: 14, large: 16, extraLarge: 20 },
  fontWeights: { lighter: 400, default: 400, bolder: 600 },
  lineHeights: { small: 16, default: 20, medium: 20, large: 22, extraLarge: 28 },
  containerStyles: {
    default: { backgroundColor: "transparent", foregroundColors },
    accent: { backgroundColor: "var(--tint)", foregroundColors },
  },
  inputs: {
    label: { inputSpacing: "small", requiredInputs: { suffix: " *", suffixColor: "attention" }, optionalInputs: {} },
    errorMessage: { color: "attention", size: "small", spacing: "small" },
  },
  actions: { maxActions: 6, spacing: "default", buttonSpacing: 8, actionsOrientation: "horizontal", actionAlignment: "left", iconPlacement: "leftOfTitle", iconSize: 16 },
  factSet: { title: { weight: "bolder", wrap: true, maxWidth: 120 }, value: { wrap: true }, spacing: 16 },
});

// Ticket text comes from people, so show it as typed instead of as Markdown.
AdaptiveCards.AdaptiveCard.onProcessMarkdown = (text, result) => { result.didProcess = false; };

const iconFile = (name) => `/static/icons/${name.replace(/\W/g, "")}.svg`;

// Teams draws the newer Icon element, but Microsoft's open-source renderer doesn't include it yet.
class Icon extends AdaptiveCards.CardElement {
  static nameProperty = new AdaptiveCards.StringProperty(AdaptiveCards.Versions.v1_0, "name");
  static sizeProperty = new AdaptiveCards.StringProperty(AdaptiveCards.Versions.v1_0, "size", true, undefined, "Standard");
  static colorProperty = new AdaptiveCards.StringProperty(AdaptiveCards.Versions.v1_0, "color", true, undefined, "Default");
  getJsonTypeName() { return "Icon"; }
  internalRender() {
    const pixels = { xxSmall: 16, xSmall: 20, Small: 24, Standard: 28, Medium: 32, Large: 40 }[this.getValue(Icon.sizeProperty)] ?? 28;
    const tone = { Accent: "--brand-text", Good: "--good", Attention: "--danger" }[this.getValue(Icon.colorProperty)] ?? "--text";
    const node = el("div", { className: "card-icon" });
    node.setAttribute("aria-hidden", "true");
    node.style.cssText = `width:${pixels}px;height:${pixels}px;background:var(${tone});`
      + `--icon:url("${iconFile(this.getValue(Icon.nameProperty) ?? "")}");`
      + (this.horizontalAlignment === AdaptiveCards.HorizontalAlignment.Center ? "margin-inline:auto;" : "");
    return node;
  }
}
AdaptiveCards.GlobalRegistry.elements.register("Icon", Icon);

// Adds the Teams-only options the renderer skips: rounded corners, borders and "icon:Name" buttons.
function teamsContext() {
  const context = new AdaptiveCards.SerializationContext();
  context.onParseElement = (element, source) => {
    if (source.roundedCorners || source.style === "RoundedCorners") element.customCssSelector = "card-rounded";
  };
  context.onParseAction = (action, source) => {
    if (source.iconUrl?.startsWith("icon:")) action.iconUrl = iconFile(source.iconUrl.slice(5).split(",")[0]);
  };
  return context;
}

function renderCard(json) {
  const box = el("div", { className: "card" });
  const card = new AdaptiveCards.AdaptiveCard();
  card.hostConfig = hostConfig;
  card.onExecuteAction = (action) => runCardAction(box, action);
  card.parse(json, teamsContext());
  box.append(card.render());
  return box;
}

// Sends the action like Teams does, then replaces the card with the one that comes back.
async function runCardAction(box, action) {
  const buttons = box.querySelectorAll("button");
  buttons.forEach((b) => { b.disabled = true; });
  box.querySelector(".card-message")?.remove();
  let message = "That didn't work. Try again.";
  try {
    const result = await api("/api/card-action", { action: { type: "Action.Execute", verb: action.verb, data: action.data ?? {} } });
    if (result.statusCode === 200) {
      box.replaceWith(result.type === CARD_TYPE ? renderCard(result.value) : el("p", { className: "meta" }, result.value));
      loadTickets();
      return;
    }
    message = result.value.message;
  } catch { /* keep the default message */ }
  box.append(el("p", { className: "card-message error" }, message));
  buttons.forEach((b) => { b.disabled = false; });
}

/* Chat */

// Reads the answer as it is written. onText gets the text so far, and the finished reply is returned.
async function streamAnswer(body, onText) {
  const response = await fetch("/api/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let waiting = "";
  let reply;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const lines = (waiting + value).split("\n");
    waiting = lines.pop();
    for (const line of lines) {
      const part = JSON.parse(line);
      if (part.reply) reply = part.reply;
      else onText(part.text);
    }
  }
  if (!reply) throw new Error("The answer was cut off");
  return reply;
}

// The AI writes in quick bursts, so this evens them out. It speeds up when it falls behind.
function typist(draw) {
  let text = "";
  let shown = 0;
  let typing = null;
  async function type() {
    let last = performance.now();
    while (shown < text.length) {
      await new Promise((done) => setTimeout(done, 16));
      const now = performance.now();
      const left = text.length - shown;
      const step = document.hidden || stillness.matches ? left : ((now - last) / 1000) * Math.max(160, left * 2.5);
      shown = Math.min(text.length, shown + step);
      last = now;
      draw(text.slice(0, Math.floor(shown)).replace(/\[\d*$/, ""));
    }
    typing = null;
  }
  return {
    write(next) {
      if (!next.startsWith(text.slice(0, Math.floor(shown)))) shown = 0; // the answer was replaced
      text = next;
      typing ??= type();
    },
    async finish() { while (typing) await typing; },
  };
}

function answerText(answer, sources = []) {
  const byNumber = Object.fromEntries(sources.map((s) => [s.number, s]));
  const text = el("p");
  for (const part of answer.split(/(\[\d+\])/)) {
    const number = /^\[(\d+)\]$/.exec(part)?.[1];
    const source = byNumber[number];
    if (source) {
      text.append(el("button", { type: "button", className: "cite", title: source.heading, onclick: () => openSource(source.section_id) }, number));
    } else {
      text.append(number ? el("span", { className: "cite" }, number) : part);
    }
  }
  return text;
}

function renderAnswer(box, reply) {
  const bubble = el("div", { className: "bubble" });
  if (reply.notice) bubble.append(el("p", { className: "notice" }, reply.notice));
  bubble.append(answerText(reply.answer, reply.sources));
  if (reply.sources.length) {
    bubble.append(el("div", { className: "sources" }, ...reply.sources.map((s) =>
      el("button", { type: "button", onclick: () => openSource(s.section_id) }, `${s.number}. ${s.document}: ${s.heading}`))));
  }
  box.replaceChildren(bubble);
  if (reply.ticket) {
    box.append(renderCard(reply.card));
  } else if (reply.card) {
    const offer = el("button", { type: "button", className: "offer" }, "Create a ticket");
    offer.onclick = () => {
      const card = renderCard(reply.card);
      offer.replaceWith(card);
      card.scrollIntoView({ block: "nearest" });
    };
    box.append(offer);
  }
}

// The last question the person asked themselves, which quick follow-ups refer to.
let topic = null;
let aiOn = false;

async function ask(question, followUp = false) {
  const button = document.querySelector("#ask button");
  if (button.disabled) return;
  button.disabled = true;
  $("follow-ups").hidden = true;
  if (!followUp) topic = question;
  $("welcome")?.remove();
  const meta = el("span", { className: "meta" }, `${BOT}  ${time()}`);
  const box = el("div", { className: "reply" }, el("div", { className: "bubble" }, el("p", { className: "meta" }, "Looking for that…")));
  const answer = el("div", { className: "answer thinking" }, meta, avatar(), box);
  $("log").append(el("div", { className: "question" }, el("span", { className: "meta" }, time()), el("p", {}, question)), answer);
  answer.scrollIntoView({ block: "end" });
  const log = $("log");
  const live = typist((text) => {
    const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40; // don't pull back someone who scrolled up
    box.replaceChildren(el("div", { className: "bubble" }, answerText(text)));
    if (atEnd) log.scrollTop = log.scrollHeight;
  });
  box.setAttribute("aria-busy", "true"); // screen readers wait for the whole answer
  try {
    const reply = await streamAnswer({ question, history: history.slice(-6), topic: followUp ? topic : null }, live.write);
    live.write(reply.answer);
    await live.finish();
    if (reply.mode === "ai") meta.append(el("span", { className: "label" }, "AI generated"));
    renderAnswer(box, reply);
    if (reply.sources.length) answer.classList.add("found");
    // Follow-ups only make sense after a real answer, and only the AI can handle them.
    $("follow-ups").hidden = !aiOn || !reply.sources.length || Boolean(reply.ticket);
    history.push({ role: "user", content: question }, { role: "assistant", content: reply.answer.slice(0, 4000) });
  } catch {
    await live.finish(); // so late typing can't replace the message
    box.replaceChildren(el("div", { className: "bubble" }, el("p", { className: "error" }, "Skipper didn't respond. Check the server is running, then ask again.")));
  }
  box.removeAttribute("aria-busy");
  answer.classList.remove("thinking");
  button.disabled = false;
  $("log").scrollTop = $("log").scrollHeight;
}

/* Tickets: the same tickets from the employee's side and the support team's side */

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

async function loadTickets() {
  tickets = await api("/api/tickets");
  const unresolved = tickets.filter((t) => t.status !== "Resolved").length;
  $("count").textContent = unresolved;
  $("count").hidden = !unresolved;
  renderTickets();
}

/* Side panel width */

const DEFAULT_WIDTH = 360;
const widthLimit = () => Math.max(280, Math.min(720, innerWidth - 72 - 400));

function setPaneWidth(width) {
  const value = Math.round(Math.min(widthLimit(), Math.max(280, width)));
  document.body.style.setProperty("--pane", `${value}px`);
  $("resize").setAttribute("aria-valuenow", value);
  $("resize").setAttribute("aria-valuemin", 280);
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
addEventListener("resize", () => setPaneWidth(Number(localStorage.getItem("pane-width")) || DEFAULT_WIDTH));

async function start() {
  setTheme(matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  showView("chat");
  wakeSkipper().catch(() => {});
  setPaneWidth(Number(localStorage.getItem("pane-width")) || DEFAULT_WIDTH);
  const info = await api("/api/info");
  aiOn = info.ai;
  $("mode").textContent = info.ai ? "Harbourline's little helper" : "Search only, no AI key";
  for (const [name, sections] of Object.entries(info.documents)) {
    $("documents").append(el("h3", {}, name), ...sections.map((s) =>
      el("details", { id: `section-${s.id}` }, el("summary", {}, s.heading), el("p", {}, s.text))));
  }
  await loadTickets();
}

$("ask").addEventListener("submit", (event) => {
  event.preventDefault();
  const question = $("question").value.trim();
  if (!question || document.querySelector("#ask button").disabled) return;
  $("question").value = "";
  ask(question);
});
$("examples").addEventListener("click", (event) => event.target.matches("button") && ask(event.target.textContent));
$("follow-ups").addEventListener("click", (event) => event.target.matches("button") && ask(event.target.textContent, true));
document.querySelector(".rail").addEventListener("click", (event) => {
  const button = event.target.closest("[data-view]");
  // Clicking the open panel's button again closes it.
  if (button) showView(button.dataset.view === document.body.dataset.view ? "chat" : button.dataset.view);
});
document.querySelector(".switch").addEventListener("click", (event) => {
  const button = event.target.closest("[data-side]");
  if (!button) return;
  side = button.dataset.side;
  renderTickets();
});
$("close").addEventListener("click", () => showView("chat"));
$("theme").addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
start().catch(() => { $("mode").textContent = "Couldn't connect to the server"; });
