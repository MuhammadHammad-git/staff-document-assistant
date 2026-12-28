/* Adaptive Cards, drawn by Microsoft's renderer (static/vendor), with the parts of Teams it lacks. */

import { el, post } from "./dom.js";

const { AdaptiveCards } = window;
const CARD_TYPE = "application/vnd.microsoft.card.adaptive";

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

export function renderCard(json) {
  const box = el("div", { className: "card" });
  const card = new AdaptiveCards.AdaptiveCard();
  card.hostConfig = hostConfig;
  card.onExecuteAction = (action) => runCardAction(box, action);
  card.parse(json, teamsContext());
  box.append(card.render());
  return box;
}

// The same message Teams sends to a bot when someone presses a card button.
async function sendAction(action) {
  const response = await post("/api/card-action", { action: { type: "Action.Execute", verb: action.verb, data: action.data ?? {} } });
  return response.json();
}

// Sends the action, then replaces the card with the one that comes back.
async function runCardAction(box, action) {
  const buttons = box.querySelectorAll("button");
  buttons.forEach((b) => { b.disabled = true; });
  box.querySelector(".card-message")?.remove();
  let message = "That didn't work. Try again.";
  try {
    const result = await sendAction(action);
    if (result.statusCode === 200) {
      box.replaceWith(result.type === CARD_TYPE ? renderCard(result.value) : el("p", { className: "meta" }, result.value));
      document.dispatchEvent(new Event("tickets-changed"));
      return;
    }
    message = result.value.message;
  } catch { /* keep the default message */ }
  box.append(el("p", { className: "card-message error" }, message));
  buttons.forEach((b) => { b.disabled = false; });
}
