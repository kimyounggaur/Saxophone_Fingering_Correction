import { DETECTABLE, DETECTABLE_KEYMAP, KEYS } from "./fingeringData.js";

const KEY_TO_DETECTABLE = Object.fromEntries(
  Object.entries(DETECTABLE_KEYMAP).map(([logical, keyId]) => [keyId, logical]),
);

function esc(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function centerOf(key) {
  if (key.type === "circle") return { x: key.x, y: key.y };
  return { x: key.x + key.w / 2, y: key.y + key.h / 2 };
}

function statusFor(logicalId, diffs) {
  const item = diffs?.find((diff) => diff.id === logicalId);
  if (!item) return "pending";
  if (item.action === "ok") return "match";
  if (item.action === "warn") return "warning";
  if (item.action === "pending") return "pending";
  return "mismatch";
}

function keyShape(key, className, label) {
  if (key.type === "circle") {
    return `<g class="${className}"><circle cx="${key.x}" cy="${key.y}" r="${key.r}"/><text x="${key.x}" y="${key.y + 3}">${label}</text>`;
  }
  return `<g class="${className}"><rect x="${key.x}" y="${key.y}" width="${key.w}" height="${key.h}" rx="7"/><text x="${key.x + key.w / 2}" y="${key.y + key.h / 2 + 3}">${label}</text>`;
}

function stateDot(key, status, currentValue) {
  const center = centerOf(key);
  const x = center.x + (key.type === "circle" ? key.r + 8 : key.w / 2 + 8);
  const y = center.y + (key.type === "circle" ? -key.r - 1 : -key.h / 2);
  const openClass = currentValue === 0 ? "open" : "";
  return `<circle class="state-dot ${status} ${openClass}" cx="${x}" cy="${y}" r="4.5"/>`;
}

export function renderDiagram(note, comparison, currentState) {
  const pressedSet = new Set(note?.pressed || []);
  const diffs = comparison?.diffs || [];

  const body = KEYS.map((key) => {
    const logicalId = KEY_TO_DETECTABLE[key.id];
    const isDetectable = DETECTABLE.includes(logicalId);
    const isTargetPressed = pressedSet.has(key.id);
    const status = isDetectable ? statusFor(logicalId, diffs) : "";
    const inactive = isDetectable ? "" : " inactive";
    const targetClass = isTargetPressed ? " target" : "";
    const detectableClass = isDetectable ? ` detectable ${status}` : "";
    const className = `key${targetClass}${detectableClass}${inactive}`.trim();
    const currentValue = isDetectable ? currentState?.[logicalId] : null;
    const dot = isDetectable ? stateDot(key, status, currentValue) : "";
    return `${keyShape(key, className, esc(key.label))}${dot}</g>`;
  }).join("");

  return `<svg class="diagram" viewBox="0 0 224 292" role="img" aria-label="${esc(note?.id || "색소폰")} 운지 도식">
    <line x1="94" y1="45" x2="94" y2="238" class="body-line"/>
    <line x1="78" y1="155" x2="110" y2="155" class="hand-sep"/>
    <text x="94" y="49" class="hand-label">LH</text>
    <text x="94" y="160" class="hand-label">RH</text>
    ${body}
  </svg>`;
}
