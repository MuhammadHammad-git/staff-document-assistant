/* Asking questions and showing the answers. */

import { renderCard } from "./cards.js";
import { $, el, post } from "./dom.js";
import { openSource } from "./panel.js";
import { avatar } from "./skipper.js";
import { typist } from "./typist.js";

const history = [];
let topic = null; // the last question the person typed themselves, which quick follow-ups refer to
let aiOn = false;

export function setAi(on) {
  aiOn = on;
}

const time = () => new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

// Reads the answer as it is written. onText gets the text so far, and the finished reply is returned.
async function streamAnswer(body, onText) {
  const response = await post("/api/ask", body);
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

function showProblem(box, message) {
  box.replaceChildren(el("div", { className: "bubble" }, el("p", { className: "error" }, message)));
}

// Adds the question and a waiting Skipper to the log. Returns the parts that change when the answer comes.
function addExchange(question) {
  const meta = el("span", { className: "meta" }, `Skipper  ${time()}`);
  const box = el("div", { className: "reply" }, el("div", { className: "bubble" }, el("p", { className: "meta" }, "Looking for that…")));
  box.setAttribute("aria-busy", "true"); // screen readers wait for the whole answer
  const answer = el("div", { className: "answer thinking" }, meta, avatar(), box);
  $("log").append(el("div", { className: "question" }, el("span", { className: "meta" }, time()), el("p", {}, question)), answer);
  answer.scrollIntoView({ block: "end" });
  return { meta, box, answer };
}

// Shows the text so far. Doesn't pull back someone who scrolled up.
function showPartial(box, text) {
  const log = $("log");
  const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  box.replaceChildren(el("div", { className: "bubble" }, answerText(text)));
  if (atEnd) log.scrollTop = log.scrollHeight;
}

async function ask(question, followUp = false) {
  const button = document.querySelector("#ask button");
  if (button.disabled) return;
  button.disabled = true;
  $("follow-ups").hidden = true;
  if (!followUp) topic = question;
  $("welcome")?.remove();
  const { meta, box, answer } = addExchange(question);
  const live = typist((text) => showPartial(box, text));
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
    showProblem(box, "Skipper didn't respond. Check the server is running, then ask again.");
  }
  box.removeAttribute("aria-busy");
  answer.classList.remove("thinking");
  button.disabled = false;
  $("log").scrollTop = $("log").scrollHeight;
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
