const $ = (id) => document.getElementById(id);
const history = [];
const BOT = "Harbourline Assistant";
const CARD_TYPE = "application/vnd.microsoft.card.adaptive";

// Text is always set with textContent, so answers can't inject HTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function avatar() {
  const node = el("span", { className: "avatar" });
  node.innerHTML = '<svg aria-hidden="true"><use href="#i-bot"/></svg>';
  return node;
}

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
  let message = "The ticket wasn't sent. Try again.";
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

function renderAnswer(box, reply) {
  const byNumber = Object.fromEntries(reply.sources.map((s) => [s.number, s]));
  const text = el("p");
  for (const part of reply.answer.split(/(\[\d+\])/)) {
    const source = /^\[\d+\]$/.test(part) && byNumber[part.slice(1, -1)];
    text.append(source
      ? el("button", { type: "button", className: "cite", title: source.heading, onclick: () => openSource(source.section_id) }, String(source.number))
      : part);
  }
  const bubble = el("div", { className: "bubble" });
  if (reply.notice) bubble.append(el("p", { className: "notice" }, reply.notice));
  bubble.append(text);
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

async function ask(question) {
  const button = document.querySelector("#ask button");
  if (button.disabled) return;
  button.disabled = true;
  $("welcome")?.remove();
  const meta = el("span", { className: "meta" }, `${BOT}  ${time()}`);
  const box = el("div", { className: "reply" }, el("div", { className: "bubble" }, el("p", { className: "meta" }, "Checking the documents…")));
  const answer = el("div", { className: "answer" }, meta, avatar(), box);
  $("log").append(el("div", { className: "question" }, el("span", { className: "meta" }, time()), el("p", {}, question)), answer);
  answer.scrollIntoView({ block: "end" });
  try {
    const reply = await api("/api/ask", { question, history: history.slice(-6) });
    if (reply.mode === "ai") meta.append(el("span", { className: "label" }, "AI generated"));
    renderAnswer(box, reply);
    history.push({ role: "user", content: question }, { role: "assistant", content: reply.answer.slice(0, 4000) });
  } catch {
    box.replaceChildren(el("div", { className: "bubble" }, el("p", { className: "error" }, "The assistant didn't respond. Check the server is running, then ask again.")));
  }
  button.disabled = false;
  $("log").scrollTop = $("log").scrollHeight;
}

async function loadTickets() {
  const tickets = await api("/api/tickets");
  $("count").textContent = tickets.length;
  $("count").hidden = !tickets.length;
  $("tickets").replaceChildren(...(tickets.length
    ? tickets.map((t) => renderCard(t.card))
    : [el("p", { className: "empty" }, "No tickets yet. Tickets you send appear here.")]));
}

async function start() {
  setTheme(matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  showView("chat");
  const info = await api("/api/info");
  $("mode").textContent = info.ai ? "Answers from company documents" : "Search only, no AI key";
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
document.querySelector(".rail").addEventListener("click", (event) => {
  const button = event.target.closest("[data-view]");
  // Clicking the open panel's button again closes it.
  if (button) showView(button.dataset.view === document.body.dataset.view ? "chat" : button.dataset.view);
});
$("close").addEventListener("click", () => showView("chat"));
$("theme").addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
start().catch(() => { $("mode").textContent = "Couldn't connect to the server"; });
