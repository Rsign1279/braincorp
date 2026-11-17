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
  const { rows, closedWhenShouldNot, csv } = runMilestoneBar(e, { wrongToteOnlyRuns: [8, 9, 10] });
  assert.equal(rows.length, 10);
  assert.deepEqual(closedWhenShouldNot, []);
  const verified = rows.filter((r) => r.card_id === "ST-M1");
  const wrong = rows.filter((r) => r.card_id === "ST-R2-WRONG-TOTE");
  assert.equal(verified.length, 7);
  assert.equal(wrong.length, 3);
  for (const r of rows) {
    assert.equal(r.pass_fail, "PASS", `${r.run_no} ${r.card_id} ${r.notes}`);
    assert.notEqual(r.false_close, "Y");
  }
  for (const r of wrong) {
    assert.equal(r.actual_state, "CLAIMED");
  }
  for (const r of verified) {
    assert.equal(r.actual_state, "VERIFIED");
  }
  assertShelfLedsOff(e, "10-run bar end");
  const header = csv.split("\n")[0];
  assert.equal(header, TRIAL_COLUMNS.join(","));
});
