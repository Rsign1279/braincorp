import { test } from "node:test";
import assert from "node:assert/strict";
import { createWedgeParser, isTextEntryTarget, DEFAULT_MAX_INTERVAL_MS } from "../app/lib/wedge.mjs";

function burst(parser, payload, start = 1_000, gap = 10) {
  const actions = [];
  for (let i = 0; i < payload.length; i++) {
    actions.push(parser.pushKey({ key: payload[i], at: start + i * gap, isTextFieldFocused: false }));
  }
  actions.push(parser.pushKey({ key: "Enter", at: start + payload.length * gap, isTextFieldFocused: false }));
  return actions;
}

test("fast keystroke burst ending in Enter is a wedge scan", () => {
  const p = createWedgeParser();
  const actions = burst(p, "ST:TOTE:T01");
  const last = actions.at(-1);
  assert.equal(last.action, "scan");
  assert.equal(last.payload, "ST:TOTE:T01");
});

test("known ST:BAY, ST:SKU, and ST:LOC bursts parse as the full payload", () => {
  for (const raw of ["ST:BAY:B3", "ST:SKU:DEMO-CEREAL", "ST:LOC:BACKROOM-01", "ST:LOC:ENDCAP-01"]) {
    const p = createWedgeParser();
    const last = burst(p, raw).at(-1);
    assert.equal(last.action, "scan", raw);
    assert.equal(last.payload, raw);
  }
});

test("slow typing is not treated as a scan", () => {
  const p = createWedgeParser({ maxIntervalMs: DEFAULT_MAX_INTERVAL_MS });
  let t = 1_000;
  for (const ch of "ST:TOTE:T01") {
    p.pushKey({ key: ch, at: t, isTextFieldFocused: false });
    t += 200;
  }
  const ev = p.pushKey({ key: "Enter", at: t, isTextFieldFocused: false });
  assert.equal(ev.action, "ignored");
});

test("keys are ignored while a text field is focused, and the buffer is cleared", () => {
  const p = createWedgeParser();
  p.pushKey({ key: "S", at: 10, isTextFieldFocused: false });
  const ignored = p.pushKey({ key: "T", at: 20, isTextFieldFocused: true });
  assert.equal(ignored.action, "ignored");
  assert.equal(ignored.reason, "text-field");
  const ev = p.pushKey({ key: "Enter", at: 30, isTextFieldFocused: false });
  assert.equal(ev.action, "ignored");
});

test("Shift and other modifiers do not reset a fast burst", () => {
  const p = createWedgeParser();
  let t = 1_000;
  p.pushKey({ key: "S", at: t });
  p.pushKey({ key: "Shift", at: t + 5 });
  p.pushKey({ key: "T", at: t + 10 });
  const rest = burst(p, ":TOTE:T01", t + 20, 10);
  // burst() retypes from start... easier: finish manually
  const p2 = createWedgeParser();
  p2.pushKey({ key: "S", at: 1000 });
  p2.pushKey({ key: "Shift", at: 1005 });
  p2.pushKey({ key: "T", at: 1010 });
  for (let i = 0; i < ":TOTE:T01".length; i++) {
    p2.pushKey({ key: ":TOTE:T01"[i], at: 1020 + i * 8 });
  }
  const ev = p2.pushKey({ key: "Enter", at: 1092 });
  assert.equal(ev.action, "scan");
  assert.equal(ev.payload, "ST:TOTE:T01");
});

test("isTextEntryTarget detects inputs and textareas, not buttons or checkboxes", () => {
  const input = { tagName: "INPUT", type: "text", closest(sel) { return sel.includes("input") ? this : null; } };
  const area = { tagName: "TEXTAREA", closest(sel) { return sel.includes("textarea") ? this : null; } };
  const checkbox = { tagName: "INPUT", type: "checkbox", closest(sel) { return sel.includes("input") ? this : null; } };
  const button = { tagName: "BUTTON", closest() { return null; } };
  assert.equal(isTextEntryTarget(input), true);
  assert.equal(isTextEntryTarget(area), true);
  assert.equal(isTextEntryTarget(checkbox), false);
  assert.equal(isTextEntryTarget(button), false);
  assert.equal(isTextEntryTarget(null), false);
});
