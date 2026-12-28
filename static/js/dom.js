/* Small helpers used by the other files. */

export const $ = (id) => document.getElementById(id);

// Text is always set with textContent, so answers can't inject HTML.
export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export async function post(path, body) {
  return checked(await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

export async function get(path) {
  return checked(await fetch(path));
}

function checked(response) {
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response;
}
