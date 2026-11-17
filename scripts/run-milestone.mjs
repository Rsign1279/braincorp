#!/usr/bin/env node
/** Headless ST-M1 run. Uses the in-process engine (no server required). */
import { createEngine } from "../app/lib/engine.mjs";
import { runMilestone, runMilestoneBar } from "../app/lib/scenarios.mjs";

const engine = createEngine();
const mode = process.argv[2] ?? "m1";
if (mode === "bar") {
  const { rows, closedWhenShouldNot } = runMilestoneBar(engine);
  const fail = rows.filter((r) => r.pass_fail !== "PASS");
  process.stdout.write(engine.exportTrialsCsv());
  if (fail.length || closedWhenShouldNot.length) {
    console.error("FAIL", fail, closedWhenShouldNot);
    process.exit(1);
  }
  console.error("10-run bar passed");
} else {
  const state = runMilestone(engine, { includeWrongTote: true });
  if (state.restockTask.status !== "VERIFIED") {
    console.error("ST-M1 did not verify:", state.restockTask.status, state.message);
    process.exit(1);
  }
  console.log(JSON.stringify({ status: state.restockTask.status, events: state.events.length, message: state.message }, null, 2));
}
