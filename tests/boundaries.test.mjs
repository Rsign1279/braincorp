import { test } from "node:test";
import assert from "node:assert/strict";
import { createClock } from "../app/lib/clock.mjs";
import { createEngine } from "../app/lib/engine.mjs";
import { runCard } from "../app/lib/scenarios.mjs";

function engine() {
  const clock = createClock();
  clock.freeze(1_700_000_000_000);
  return createEngine({ clock });
}

const boundaries = [
  "ST-R1-EXACT-30",
  "ST-R1-OVER-30",
  "ST-R6-EXACT-120",
  "ST-R6-OVER-120",
  "ST-R5-EXACT-60",
  "ST-R5-OVER-60",
  "ST-R5-UNDER-60",
  "ST-R5-WRONG-CART-SLOT",
  "ST-SCALE-EXACT-15",
  "ST-SCALE-OVER-15",
];

for (const id of boundaries) {
  test(`boundary ${id}`, () => {
    const e = engine();
    const { row } = runCard(e, id);
    assert.equal(row.pass_fail, "PASS", row.notes);
  });
}
