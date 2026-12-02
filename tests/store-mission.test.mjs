import assert from "node:assert/strict";
import { test } from "node:test";
import { AISLES, DEPARTMENTS, FIXTURES, WAYPOINTS, floorContains } from "../web/store/layout.js";
import { capture } from "../web/autonomy/vision.js";
import { STORE_MISSIONS, createStoreMission, inspectPath, planStoreRoute } from "../web/store/mission.js";

const gap = ([x, z], [a, b]) => Math.hypot(x - a, z - b);

function run(scenario) {
  const mission = createStoreMission({ scenario });
  mission.advance(1_000_000);
  assert.equal(mission.state.result, "complete");
  assert.equal(mission.state.phase, "Mission complete");
  assert(mission.state.done);
  return mission.state;
}

function withoutFixtureIntersections(route) {
  for (const [index, point] of route.entries()) {
    const next = route[index + 1] ?? point;
    for (let step = 0; step <= 4; step++) {
      const fraction = step / 4;
      const x = point[0] + (next[0] - point[0]) * fraction;
      const z = point[1] + (next[1] - point[1]) * fraction;
      assert(floorContains([x, z]), `Path left the floor at ${x}, ${z}`);
      const collision = FIXTURES.find(({ rect: [left, top, w, d] }) =>
        x > left && x < left + w && z > top && z < top + d);
      assert(!collision, `Path entered fixture ${collision?.id}`);
    }
  }
}

test("all planned landmarks have a continuous clear route from the dock", () => {
  const destinations = [
    ...AISLES.map(target => [target.id, target.approach]),
    ...DEPARTMENTS.map(target => [target.id, target.approach]),
    ...Object.entries(WAYPOINTS),
  ];
  for (const [key, point] of destinations) {
    const route = planStoreRoute(WAYPOINTS.dock, point);
    assert(route?.length, `No route to ${key}`);
    assert(gap(route.at(-1), point) < .6, `Route ends too far from ${key}`);
    withoutFixtureIntersections(route);
  }
  assert.equal(planStoreRoute(WAYPOINTS.dock, [500, 500]), null);
  assert.equal(planStoreRoute(WAYPOINTS.dock, { x: 12, z: -5 }), null);
  assert.equal(planStoreRoute(WAYPOINTS.dock, WAYPOINTS.hardware, [WAYPOINTS.hardware]), null);
});

test("full sweep verifies every public destination exactly once and returns to dock", () => {
  const state = run("sweep");
  const expected = [
    ...AISLES.map(target => target.id),
    ...DEPARTMENTS.filter(target => !target.inferred).map(target => target.id),
  ];
  assert.deepEqual(state.visited.toSorted(), expected.toSorted());
  assert.equal(state.counters.shelves, expected.length);
  assert.equal(state.coverageTotal, expected.length);
  assert(state.counters.path > state.counters.shelves);
  assert.equal(state.evidence.length, expected.length);
  assert(state.evidence.every(item => item.identified && item.bayDecoded && (!item.item || item.skuDecoded)));
  assert(state.evidence.some(item => item.targetId === "restrooms-south" && item.item === null));
  assert(gap(state.position, WAYPOINTS.dock) < .6);
  assert.equal(state.hardware.mode, "simulated");
  assert.equal(state.hardware.servoUs, 1500);
  withoutFixtureIntersections(state.trail);
});

test("reserve mission records shelf and reserve counts from separate decoded frames", () => {
  const state = run("stock");
  assert.deepEqual(state.inventory, { item: "Whole grain oats", shelf: 0, expectedShelf: 2, reserve: 2 });
  assert.equal(state.evidence.length, 2);
  const [shelf, reserve] = state.evidence;
  assert(shelf.bayDecoded && !shelf.skuDecoded && shelf.visibleQty === 0);
  assert(reserve.bayDecoded && reserve.skuDecoded && reserve.visibleQty === 2);
  assert(reserve.capturedAt > shelf.capturedAt);
  assert.deepEqual(state.frame.detections.map(hit => hit.value), ["ST:BAY:STOCKROOM", "ST:SKU:ROLLED-OATS", "ST:SKU:ROLLED-OATS"]);
  assert.equal(state.payload.channel, "simulated phone");
  assert.equal(state.payload.status, "acknowledged");
  assert(state.payload.acknowledgedAt > state.payload.sentAt);
  assert.equal(state.checks.communication, "passed");
  assert.equal(state.hardware.grounding, "complete");
});

test("path patrol makes a stationary hold, learns one obstacle and never drives through it", () => {
  const mission = createStoreMission({ scenario: "path" });
  let held = null;
  while (!mission.state.done) {
    mission.advance(75);
    const state = mission.state;
    assert(state.hardware.servoUs >= 1200 && state.hardware.servoUs <= 1800);
    if (state.phaseKind === "hold" && !held) {
      held = { at: state.elapsed, position: state.position, obstacle: state.obstacle };
      assert.deepEqual(state.from, state.to);
      assert.equal(state.hardware.servoUs, 1500);
      assert.equal(state.mapRevision, 2);
      assert.equal(state.checks.navigation, "holding");
      assert.equal(state.pathEvidence.status, "occupied");
      assert(state.pathEvidence.rangeM <= 3.8);
    }
  }
  const state = mission.state;
  assert(held);
  assert.equal(state.result, "complete");
  assert.equal(state.counters.replans, 1);
  assert.equal(state.checks.navigation, "passed");
  assert(state.trail.every(point => gap(point, held.obstacle) >= .9));
  assert.equal(inspectPath([0, 0], [4, 0]).status, "clear");
  withoutFixtureIntersections(state.trail);
});

test("customer flow does not confirm to the customer until the coworker acknowledges", () => {
  const state = run("assist");
  const transcript = state.dialogue.toReversed();
  assert.equal(state.inventory.shelf, 2);
  assert.equal(state.counters.handoffs, 1);
  assert.equal(transcript[0].from, "Alex");
  assert.equal(transcript[1].channel, "voice");
  const dispatch = transcript.find(event => event.channel === "phone");
  const reply = transcript.find(event => event.from === state.payload.recipient);
  const followup = transcript.find(event => event.at > reply.at && event.to === "Alex");
  assert.equal(dispatch.at, state.payload.sentAt);
  assert.equal(reply.at, state.payload.acknowledgedAt);
  assert.equal(followup.channel, "voice");
  assert(state.evidence.every(scan => scan.capturedAt < dispatch.at));
});

test("render-sized time steps produce the same mission outcomes as a single batched advance", () => {
  for (const scenario of Object.keys(STORE_MISSIONS)) {
    const batched = run(scenario);
    const incremental = createStoreMission({ scenario });
    for (let step = 0; !incremental.state.done && step < 5000; step++) incremental.advance(240);
    assert(incremental.state.done, scenario);
    assert.deepEqual(incremental.state.visited, batched.visited);
    assert.deepEqual(incremental.state.trail, batched.trail);
    assert.deepEqual(incremental.state.counters, batched.counters);
    assert.deepEqual(incremental.state.checks, batched.checks);
    assert(Math.abs(incremental.state.elapsed - batched.elapsed) < 1e-5);
  }
  const mission = createStoreMission();
  assert.throws(() => mission.advance(-1), RangeError);
  assert.throws(() => mission.advance(NaN), RangeError);
});

test("blocked starts and between-node obstacle collisions cannot enter a route", () => {
  assert.equal(planStoreRoute([47, -28.7], WAYPOINTS.dock), null);
  const obstacle = [-46, -27.01];
  const route = planStoreRoute(WAYPOINTS.dock, WAYPOINTS.hardware, [obstacle]);
  assert(route);
  for (const [index, [x, z]] of route.slice(0, -1).entries()) {
    const [x2, z2] = route[index + 1];
    const dx = x2 - x;
    const dz = z2 - z;
    const nearest = Math.max(0, Math.min(1, ((obstacle[0] - x) * dx + (obstacle[1] - z) * dz) / (dx * dx + dz * dz)));
    assert(gap(obstacle, [x + dx * nearest, z + dz * nearest]) >= .9 - 1e-9);
  }
});

test("unreadable facing or incorrect identity prevents a virtual dispatch", () => {
  for (const substitute of [null, "ST:SKU:OTHER"]) {
    const mission = createStoreMission({
      scenario: "stock",
      captureFrame: ([bay, first]) => capture([bay, first, substitute]),
    });
    mission.advance(200_000);
    assert.equal(mission.state.result, "needs-review");
    assert.equal(mission.state.payload, null);
  }
});

test("associate dispatch uses the reserve count decoded from the frame", () => {
  const mission = createStoreMission({
    scenario: "stock",
    captureFrame: labels => capture(labels[0] === "ST:BAY:STOCKROOM" ? [labels[0], labels[1], "ST:LOC:EMPTY-2"] : labels),
  });
  mission.advance(200_000);
  assert.equal(mission.state.result, "complete");
  assert.equal(mission.state.inventory.reserve, 1);
  const dispatch = mission.state.dialogue.find(entry => entry.channel === "phone");
  assert.match(dispatch.text, /1 matching unit in the virtual reserve bin/);
});
