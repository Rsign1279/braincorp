/**
 * Pure keyboard-wedge burst parser. USB scanners type a payload very
 * quickly and end with Enter. Human typing (slow inter-key gaps) is ignored.
 * DOM-free so it can be unit-tested in Node. The browser listener lives in ui.js.
 */
export const DEFAULT_MAX_INTERVAL_MS = 75;

const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta", "AltGraph"]);

export function isTextEntryTarget(el) {
  if (!el) return false;
  const node = el.nodeType === 3 ? el.parentElement : el;
  if (!node) return false;
  const type = (node.type ?? "").toLowerCase();
  if (node.tagName === "INPUT" && ["button", "submit", "reset", "checkbox", "radio", "file"].includes(type)) {
    return false;
  }
  if (typeof node.closest === "function") {
    const field = node.closest("input, textarea, select");
    if (field) {
      const fieldType = (field.type ?? "").toLowerCase();
      if (["button", "submit", "reset", "checkbox", "radio", "file"].includes(fieldType)) return false;
      if (field.disabled || field.readOnly) return false;
      return true;
    }
    if (node.closest("[contenteditable=true], [contenteditable='']")) return true;
  }
  if (node.isContentEditable) return true;
  const tag = node.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/**
 * Stateful collector: push { key, at, isTextFieldFocused } events.
 * Returns { action: "scan", payload } when a fast burst ends in Enter.
 */
export function createWedgeParser({
  maxIntervalMs = DEFAULT_MAX_INTERVAL_MS,
  now = () => Date.now(),
} = {}) {
  let buffer = "";
  let lastAt = 0;

  function reset() {
    buffer = "";
    lastAt = 0;
  }

  function pushKey(event = {}) {
    const isTextFieldFocused = event.isTextFieldFocused === true;
    if (isTextFieldFocused) {
      reset();
      return { action: "ignored", reason: "text-field" };
    }
    const key = event.key ?? "";
    const t = event.at ?? now();
    if (MODIFIERS.has(key)) return { action: "ignored", reason: "modifier" };

    if (key === "Enter") {
      const payload = buffer;
      const stale = !lastAt || t - lastAt > maxIntervalMs;
      reset();
      if (!payload || stale) return { action: "ignored", reason: stale ? "stale" : "empty" };
      return { action: "scan", payload };
    }

    if (key === "Backspace") {
      if (lastAt && t - lastAt > maxIntervalMs) reset();
      else buffer = buffer.slice(0, -1);
      lastAt = t;
      return { action: "collect", buffer };
    }

    if (key.length !== 1) {
      if (key === "Tab" || key === "Escape") reset();
      return { action: "ignored", reason: "non-print" };
    }

    if (lastAt && t - lastAt > maxIntervalMs) buffer = "";
    buffer += key;
    lastAt = t;
    return { action: "collect", buffer };
  }

  return { pushKey, reset, getBuffer: () => buffer };
}
