import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { capture } from "../../web/autonomy/vision.js";
import { floorContains } from "../../web/store/layout.js";
import { createStoreMission, STORE_MISSIONS } from "../../web/store/mission.js";

const started = performance.now();
const inputs = [16.7, 93, 180, 384, 725, 1500, 3250, 8000];
const qrMissions = new Set(["sweep", "stock", "assist"]);
const results = { passes: 0, held: 0, decodedLocations: 0, pathwayScans: 0, handoffs: 0, simulatedMs: 0, completionByMission: {} };
for (let round = 0; round < 16; round++) {
  for (const scenario of Object.keys(STORE_MISSIONS)) {
    const blocked = round % 4 === 3 && qrMissions.has(scenario);
    const mission = createStoreMission({
      scenario,
      captureFrame: labels => capture(blocked ? [null, ...labels.slice(1)] : labels),
    });
    for (let i = 0; !mission.state.done && i < 20_000; i++) {
      const state = mission.advance(inputs[(round * 3 + i) % inputs.length]);
      assert(state.hardware.servoUs >= 1200 && state.hardware.servoUs <= 1800);
    }
    const state = mission.state;
    assert(state.done);
    assert.equal(state.result, blocked ? "needs-review" : "complete");
    assert(state.trail.every(floorContains));
    if (blocked) {
      assert.equal(state.payload, null);
      results.held++;
    } else {
      results.completionByMission[scenario] = (results.completionByMission[scenario] ?? 0) + 1;
      results.passes++;
    }
    if (state.payload) assert(state.payload.acknowledgedAt > state.payload.sentAt);
    results.decodedLocations += state.evidence.filter(scan => scan.identified).length;
    results.pathwayScans += state.counters.path;
    results.handoffs += state.counters.handoffs;
    results.simulatedMs += state.elapsed;
  }
}
console.log(JSON.stringify({ ...results, simulatedMs: Math.round(results.simulatedMs), wallMs: Math.round(performance.now() - started) }, null, 2));
