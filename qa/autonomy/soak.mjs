import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { performance } from "node:perf_hooks";
import { createMission, EXPECTED, scenarioAt } from "../../web/autonomy/mission.js";
import { AISLES, BLOCKER } from "../../web/autonomy/map.js";

const args = process.argv.slice(2);
const hoursArg = args.find(arg => arg.startsWith("--hours="));
const output = args.find(arg => arg.startsWith("--out="))?.slice(6);
const duration = Number(hoursArg?.slice(8) ?? 3) * 3_600_000;
const realtime = args.includes("--realtime");
assert(Number.isFinite(duration) && duration > 0, "Duration must be positive");
const batch = realtime ? 100 : 5_000;
const results = { mode: realtime ? "wall clock" : "accelerated", simulatedMs: 0, wallMs: 0, completed: 0, falseVerifications: 0, replans: 0, outcomes: {}, scenarios: {}, peakHeapBytes: 0, startedAt: new Date().toISOString() };
const start = performance.now();
let mission = createMission({ scenario: scenarioAt(0) });
let lastMinute = 0;
function check(state) {
  const expected = EXPECTED[state.scenario];
  const actual = state.engine.restockTask.status;
  if (actual === "VERIFIED" && expected !== actual) results.falseVerifications++;
  assert.equal(actual, expected, state.scenario);
  assert.equal(state.replans, Number(state.scenario === "detour"));
  assert.equal(state.engine.cradle.S1.grams, state.scenario === "wrong" ? 2500 : 0);
  assert.equal(state.engine.cartLeds.S1, false);
  assert(state.trail.every(([col, row]) => !AISLES.some(aisle => aisle.row === row && col >= aisle.first && col <= aisle.last)));
  if (state.scenario === "detour") assert(!state.trail.some(([x, y]) => x === BLOCKER[0] && y === BLOCKER[1]));
  results.completed++;
  results.replans += state.replans;
  results.outcomes[actual] = (results.outcomes[actual] ?? 0) + 1;
  results.scenarios[state.scenario] = (results.scenarios[state.scenario] ?? 0) + 1;
}
async function report() {
  results.wallMs = Math.round(performance.now() - start);
  results.peakHeapBytes = Math.max(results.peakHeapBytes, process.memoryUsage().heapUsed);
  console.log(JSON.stringify(results));
  if (output) {
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, JSON.stringify(results, null, 2) + "\n");
  }
}
try {
  while (results.simulatedMs < duration) {
    if (realtime) await delay(batch);
    const target = realtime ? Math.min(duration, Math.floor(performance.now() - start)) : Math.min(duration, results.simulatedMs + batch);
    let budget = target - results.simulatedMs;
    while (budget > 0) {
      const before = mission.state.elapsed;
      const state = mission.advance(budget);
      budget -= state.elapsed - before;
      if (state.done) {
        check(state);
        mission = createMission({ scenario: scenarioAt(results.completed) });
      }
    }
    results.simulatedMs = target;
    if (Math.floor(target / 60_000) > lastMinute) {
      lastMinute = Math.floor(target / 60_000);
      results.peakHeapBytes = Math.max(results.peakHeapBytes, process.memoryUsage().heapUsed);
      if (realtime && lastMinute % 5 === 0) await report();
    }
  }
  results.passed = true;
} catch (error) {
  results.passed = false;
  results.failure = error.message;
  process.exitCode = 1;
}
await report();
