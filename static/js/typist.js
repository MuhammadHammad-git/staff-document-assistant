/* Types text out evenly as it arrives. */

import { stillness } from "./skipper.js";

// The AI writes in quick bursts, so this evens them out. It speeds up when it falls behind.
export function typist(draw) {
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
