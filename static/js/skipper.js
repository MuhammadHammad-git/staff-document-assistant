/* Skipper: the character that looks at the cursor and squishes when pressed. */

import { el } from "./dom.js";

// The drawing is placed in the page, not in an <img>, so it can look at the cursor.
let skipper = "";

export function avatar(large = false) {
  const className = large ? "avatar large" : "avatar";
  if (!skipper) return el("img", { className, src: "/static/skipper.svg", alt: "" });
  const node = el("span", { className, ariaHidden: "true" });
  node.innerHTML = skipper;
  return node;
}

export async function wakeSkipper() {
  const response = await fetch("/static/skipper.svg");
  if (!response.ok) return;
  skipper = await response.text();
  for (const img of document.querySelectorAll("img.avatar")) img.replaceWith(avatar(img.classList.contains("large")));
}

export const stillness = matchMedia("(prefers-reduced-motion: reduce)");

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
