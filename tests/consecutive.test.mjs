import { test } from "node:test";
import assert from "node:assert/strict";
import { createClock } from "../app/lib/clock.mjs";
import { createEngine } from "../app/lib/engine.mjs";
import { assertShelfLedsOff, runMilestone, runMilestoneBar } from "../app/lib/scenarios.mjs";
import { TRIAL_COLUMNS } from "../app/lib/csv.mjs";

function engine() {
  const clock = createClock();
  clock.freeze(1_700_000_000_000);
  return createEngine({ clock });
}

test("5 clean consecutive ST-M1 runs all verify and log timestamps", () => {
  const e = engine();
  for (let i = 1; i <= 5; i++) {
    runMilestone(e, { includeWrongTote: true });
    const s = e.getState();
    assert.equal(s.restockTask.status, "VERIFIED", `run ${i}`);
    assertShelfLedsOff(e, `5-run #${i}`);
    assert.ok(s.events.length > 0);
    assert.ok(s.events.every((ev) => typeof ev.at === "number"));
  }
});

test("10 consecutive scenarios including 3 wrong-tote runs never close incorrectly", () => {
  const e = engine();
  const { rows, closedWhenShouldNot, csv } = runMilestoneBar(e);
  assert.equal(rows.length, 10);
  assert.deepEqual(closedWhenShouldNot, []);
  const verified = rows.filter((r) => r.card_id === "ST-M1");
  assert.equal(verified.length, 10);
  for (const r of rows) {
    assert.equal(r.pass_fail, "PASS", `${r.run_no} ${r.card_id} ${r.notes}`);
    assert.equal(r.actual_state, "VERIFIED");
    assert.notEqual(r.false_close, "Y");
    assert.equal(r.observer_match, "", "observer fields must stay blank in simulated runs");
    assert.equal(r.observer_sku, "");
    assert.equal(r.observer_qty, "");
    assert.match(r.notes, /T02 rejected/);
  }
  assertShelfLedsOff(e, "10-run bar end");
  const header = csv.split("\n")[0];
  assert.equal(header, TRIAL_COLUMNS.join(","));
});
