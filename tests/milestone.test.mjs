import { test } from "node:test";
import assert from "node:assert/strict";
import { createClock } from "../app/lib/clock.mjs";
import { createEngine } from "../app/lib/engine.mjs";
import { runCard, runMilestone } from "../app/lib/scenarios.mjs";

function engine() {
  const clock = createClock();
  clock.freeze(1_700_000_000_000);
  return createEngine({ clock });
}

test("ST-M1: full SPEC §6 QR-verified tote handoff", () => {
  const e = engine();
  const state = runMilestone(e, { includeWrongTote: true });
  assert.equal(state.restockTask.status, "VERIFIED");
  const messages = state.events.map((ev) => ev.message);
  assert.ok(messages.includes("Wrong tote"));
  assert.ok(state.events.some((ev) => ev.message === "Wrong bay"));
  assert.ok(state.events.some((ev) => ev.state === "VERIFIED"));
  assert.ok(state.events.every((ev) => typeof ev.at === "number"));
});

const cards = [
  "ST-M1",
  "ST-R2-WRONG-TOTE",
  "ST-R3-WRONG-CASE",
  "ST-R2-SKIP",
  "ST-FOREIGN-QR",
  "ST-LOC-NOT-BAY",
  "ST-R4-OLD-BAY",
  "ST-R4-NEIGHBOR",
  "ST-R4-OTHER-ROW",
  "ST-R1-STALE-MAP",
  "ST-R6-BEFORE",
  "ST-R7-MISSING-SKU",
  "ST-R7-MISSING-BAY",
  "ST-R8-TWO",
  "ST-R8-PARTIAL",
  "ST-R8-ZERO",
  "ST-PICK-R1",
  "ST-LABELS",
];

for (const id of cards) {
  test(`card ${id}`, () => {
    const e = engine();
    const { row } = runCard(e, id);
    assert.equal(row.pass_fail, "PASS", row.notes);
    assert.notEqual(row.false_close, "Y");
  });
}
