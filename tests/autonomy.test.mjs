import assert from "node:assert/strict";
import { test } from "node:test";
import { AISLES, BAYS, BLOCKER, DOCK, plan } from "../web/autonomy/map.js";
import { createMission, EXPECTED } from "../web/autonomy/mission.js";
import { capture, shelfEvidence } from "../web/autonomy/vision.js";

test("planned route avoids shelves and known obstacles", () => {
  const route = plan(DOCK, BAYS.B3, [BLOCKER]);
  assert.deepEqual(route[0], DOCK);
  assert.deepEqual(route.at(-1), BAYS.B3);
  assert(route.every(([x, y]) => !AISLES.some(({ row, first, last }) => row === y && x >= first && x <= last)));
  assert(!route.some(([x, y]) => x === BLOCKER[0] && y === BLOCKER[1]));
  for (let i = 1; i < route.length; i++) {
    const [x, y] = route[i];
    const [a, b] = route[i - 1];
    assert.equal(Math.abs(x - a) + Math.abs(y - b), 1);
  }
});

test("pixel decoding does not supply a bay ID when its label is occluded", () => {
  const frame = capture(["ST:BAY:B3", "ST:SKU:DEMO-CEREAL", "ST:SKU:DEMO-CEREAL"], { occluded: true });
  assert.equal(frame.detections.length, 2);
  const evidence = shelfEvidence(frame, 10_000);
  assert.equal(evidence.bayDecoded, false);
  assert.equal(evidence.bayId, undefined);
  assert.equal(evidence.sku, "DEMO-CEREAL");
  assert.equal(evidence.visibleQty, 2);
});

for (const [scenario, expected] of Object.entries(EXPECTED)) {
  test(`3D mission ${scenario} ends in ${expected}`, () => {
    const mission = createMission({ scenario });
    mission.advance(100_000);
    const { state } = mission;
    assert(state.done);
    assert.equal(state.engine.restockTask.status, expected);
    assert.equal(state.engine.hardware.mode, "SIMULATED");
    assert.equal(state.replans, Number(scenario === "detour"));
    if (expected === "VERIFIED") {
      assert.deepEqual(state.position, DOCK);
      assert.equal(state.stock, 2);
      const event = state.engine.events.find(e => e.type === "shelf-check" && e.accepted);
      assert(event.at > state.engine.restockTask.removalAt);
    }
  });
}
