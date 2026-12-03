import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { capture } from "../../web/autonomy/vision.js";
import { interpretStoreCommand } from "../../web/store/commands.js";
import { removeShelfUnit } from "../../web/store/inventory.js";
import { floorContains } from "../../web/store/layout.js";
import { createStoreInventory, createStoreMission, STORE_COMMAND_ITEMS, STORE_COMMAND_ZONES } from "../../web/store/mission.js";
import { PILOT_OPERATIONS, validatePilotTask } from "../../web/store/pilot-actions.js";

const started = performance.now();
const marks = [];
let simulatedMs = 0;

function check(area, caseName, execute) {
  try {
    execute();
    marks.push({ area, case: caseName, passed: true });
  } catch (error) {
    marks.push({ area, case: caseName, passed: false, error: error.message });
  }
}

function complete(mission, ticks = [3_600_000]) {
  for (let turn = 0; !mission.state.done && turn < 20_000; turn++) {
    mission.advance(ticks[turn % ticks.length]);
  }
  assert(mission.state.done, "the mission did not finish within the test budget");
  simulatedMs += mission.state.elapsed;
  return mission.state;
}

function session() {
  const storeInventory = createStoreInventory();
  return {
    storeInventory,
    start(operation, args = {}, options = {}) {
      return createStoreMission({ storeInventory, task: { type: "pilot", operation, ...args }, ...options });
    },
    run(operation, args, options) {
      return complete(this.start(operation, args, options));
    },
  };
}

function interleave(missions, profile) {
  for (let index = 0; index < 20_000 && missions.some(mission => !mission.state.done); index++) {
    missions.forEach((mission, step) => {
      if (!mission.state.done) mission.advance(profile[(index + step) % profile.length]);
    });
  }
  return missions.map(mission => complete(mission));
}

const schedules = [[55, 100, 240, 1800], [1000, 6000, 3100], [17, 420, 50, 2400]];
const gates = [
  ["receipt idempotence", "receive-shipment", { ref: "SHIP-101" }, inventory => {
    const ops = inventory.pilot?.ops;
    return { assets: ops?.containers.filter(asset => asset.manifestId === "SHIP-101").length ?? 0 };
  }, { assets: 2 }],
  ["independent order line reservations", "pick-order", { ref: "ORDER-101" }, inventory => {
    const order = inventory.pilot?.ops?.orders.find(row => row.id === "ORDER-101");
    return { status: order?.status, picked: order?.lines.reduce((sum, row) => sum + row.picked, 0), available: inventory.carrying === null };
  }, { status: "picked", picked: 2, available: true }],
  ["independent custody tracking", "transfer-container", { ref: "TOTE-101", zoneId: "stockroom" }, inventory => {
    const asset = inventory.pilot?.ops?.containers.find(row => row.id === "TOTE-101");
    return { zone: asset?.zoneId, status: asset?.status, available: inventory.carrying === null };
  }, { zone: "stockroom", status: "awaiting handoff", available: true }],
];

for (const [caseName, operation, args, describe, expected] of gates) {
  for (const [profileIndex, profile] of schedules.entries()) {
    check("concurrent simulator sessions", `${caseName} · profile ${profileIndex + 1}`, () => {
      const sessions = Array.from({ length: 5 }, session);
      const results = interleave(sessions.slice(0, 4).map(client => client.start(operation, args)), profile);
      assert(results.every(state => state.result === "complete"), results.map(state => state.resultSummary).join(" | "));
      const initial = describe(sessions[4].storeInventory);
      for (const client of sessions.slice(0, 4)) assert.deepEqual(describe(client.storeInventory), expected);
      const firstLedger = sessions[0].storeInventory.pilot.ops;
      for (const client of sessions.slice(1)) assert.notEqual(client.storeInventory.pilot?.ops, firstLedger);
      assert.notDeepEqual(initial, expected, "an unopened session shared another user's mutations");
    });
  }
}

for (const fault of ["masked", "wrong case", "wrong SKU"]) {
  check("receiving faults", `${fault} labels leave the independent correct receipt available`, () => {
    const receiving = session();
    const wrongLabel = labels => {
      if (fault === "masked") return capture(labels, { occluded: true });
      const prefix = fault === "wrong case" ? "ST:LOC:" : "ST:SKU:";
      return capture(labels.map(label => label?.startsWith(prefix) ? `${prefix}WRONG` : label));
    };
    const blocked = receiving.run("receive-shipment", { ref: "SHIP-101" }, { captureFrame: wrongLabel });
    assert.equal(blocked.result, "needs-review", blocked.resultSummary);
    assert.equal(receiving.storeInventory.pilot.ops.containers.filter(row => row.manifestId === "SHIP-101").length, 0);
    assert.equal(receiving.run("receive-shipment", { ref: "SHIP-101" }).result, "complete");
    receiving.run("receive-shipment", { ref: "SHIP-101" });
    assert.equal(receiving.storeInventory.pilot.ops.containers.filter(row => row.manifestId === "SHIP-101").length, 2);
  });
}

for (const fault of ["cancelled", "duplicate expected line", "empty manifest"]) {
  check("receiving faults", `${fault} requires review before custody posting`, () => {
    const client = session();
    assert.equal(client.run("receiving-audit", { ref: "SHIP-101" }).result, "complete");
    const { manifests, containers, events } = client.storeInventory.pilot.ops;
    const manifest = manifests.find(row => row.id === "SHIP-101");
    if (fault === "cancelled") manifest.status = "cancelled";
    if (fault === "duplicate expected line") manifest.expected.push({ ...manifest.expected[0] });
    if (fault === "empty manifest") {
      manifest.expected = [];
      manifest.observed = [];
    }
    assert.equal(client.run("receive-shipment", { ref: "SHIP-101" }).result, "needs-review");
    assert.equal(containers.filter(row => row.manifestId === "SHIP-101").length, 0);
    assert.equal(events.filter(event => event.kind === "received").length, 0);
  });
}

for (const condition of ["leaking", "opened", "contaminated", "recalled", "temperature-sensitive", "unverified"]) {
  check("floor condition", `${condition} blocks direct return and full-store recovery without changing provenance`, () => {
    const client = session();
    const { storeInventory } = client;
    const placed = complete(createStoreMission({ storeInventory, task: { type: "place", itemId: "milk", zoneId: "electronics" } }));
    assert.equal(placed.result, "complete");
    const item = storeInventory.floorItems[0];
    item.condition = condition;
    const physicalState = () => ({ floorItems: storeInventory.floorItems, shelfVacancies: storeInventory.shelfVacancies, carrying: storeInventory.carrying });
    const checkpoint = structuredClone(physicalState());
    const direct = complete(createStoreMission({ storeInventory, task: { type: "return", placementId: item.placementId } }));
    assert.equal(direct.result, "needs-review", direct.resultSummary);
    const sweep = complete(createStoreMission({ scenario: "floor-recovery", storeInventory }));
    assert.equal(sweep.result, "needs-review", sweep.resultSummary);
    assert.equal(sweep.floorAudit.returned.length, 0);
    assert(sweep.floorAudit.leftForReview.some(row => row.placementId === item.placementId));
    assert.deepEqual(physicalState(), checkpoint);
  });
}

check("environmental evidence", "clearance at another checkpoint cannot close a same-ID obstruction", () => {
  const client = session();
  for (const zoneId of ["aisle-08", "produce"]) {
    assert.equal(client.run("inspect-conditions", { zoneId }).pilotEvidence.acknowledged, true);
  }
  const ledger = client.storeInventory.pilot.exceptions;
  assert.deepEqual(ledger.reported.map(row => row.id), ["WALK-08", "GLASS-01"]);
  const obstruction = ledger.conditions.find(row => row.id === "WALK-08");
  ledger.now = ledger.lastEventAt + 5000;
  Object.assign(obstruction, { status: "clear", readAt: ledger.now, zoneId: "produce" });
  assert.equal(client.run("recheck-obstruction").result, "needs-review");
  assert.deepEqual(ledger.reported.map(row => row.id), ["WALK-08", "GLASS-01"]);
  Object.assign(obstruction, { zoneId: "aisle-08" });
  const valid = client.run("recheck-obstruction", { zoneId: "aisle-08", ref: "WALK-08" });
  assert.equal(valid.result, "complete", valid.resultSummary);
  assert.deepEqual(valid.pilotEvidence.cleared, ["WALK-08"]);
  assert.deepEqual(ledger.reported.map(row => row.id), ["GLASS-01"]);
});

check("manager evidence", "only a fresh correctly scoped scan closes a seeded empty-shelf gap", () => {
  const client = session();
  const { storeInventory } = client;
  const selection = { itemId: "rolled-oats", zoneId: "aisle-08" };
  for (const slot of [1, 2]) assert(removeShelfUnit(storeInventory, selection.zoneId, selection.itemId, slot));
  const task = { ...selection, type: "scan" };
  const scan = options => complete(createStoreMission({ storeInventory, task, ...options }));
  assert.equal(scan().inventory.shelf, 0);
  const getGap = () => client.run("shelf-outages", selection).pilotEvidence.gaps[0];
  const open = getGap();
  assert.equal(open.before, 0);
  assert.equal(open.reserveAtDetection, 2);
  assert.equal(open.closedAt, null);
  assert.equal(scan({ captureFrame: labels => capture(["ST:BAY:OTHER", ...labels.slice(1)]) }).result, "needs-review");
  assert.equal(getGap().closedAt, null);
  assert.equal(client.run("restock-stock", { ...selection, qty: 1 }).result, "complete");
  const metric = client.run("replenishment-metrics", selection).pilotEvidence;
  assert.equal(metric.open.length, 0);
  assert.equal(metric.closed.length, 1);
  const [verified] = metric.closed;
  assert.equal(verified.openedBy, open.openedBy);
  assert.equal(verified.after, 1);
  assert.equal(verified.closedBy, verified.task.id);
  assert.equal(verified.closedAt, verified.task.lastVerifiedAt);
  assert.equal(metric.averageMs, verified.closedAt - open.openedAt);
  assert(metric.averageMs > 0);
});

check("manager evidence", "closing an associate request leaves earlier evidence unchanged", () => {
  const client = session();
  const { storeInventory } = client;
  const observed = client.run("associate-request", { zoneId: "electronics" }).pilotEvidence;
  assert.equal(observed.request.status, "acknowledged");
  const initial = client.run("task-board").pilotEvidence;
  assert.equal(initial.outstanding[0].status, "acknowledged");
  const original = structuredClone(initial);
  assert.equal(client.run("associate-close", { ref: observed.request.id }).result, "complete");
  assert.deepEqual(client.run("task-board").pilotEvidence.outstanding, []);
  assert.deepEqual(initial, original);
  assert.equal(observed.request.status, "acknowledged");
  assert.deepEqual(storeInventory.pilot.history.find(row => row.operation === "task-board").evidence, original);
});

for (const ref of ["REPLAY-WRONG-BAY", "REPLAY-UNREADABLE", "REPLAY-SHORT-PICK"]) {
  check("manager evidence", `${ref} catches a real synthetic exception without changing the operator's stock`, () => {
    const client = session();
    const before = structuredClone(client.storeInventory);
    const { result, pilotEvidence } = client.run("replay-exception", { ref });
    assert.equal(result, "complete");
    assert.equal(pilotEvidence.replay?.passed, true);
    assert.equal(pilotEvidence.replay.result, "needs-review");
    for (const key of ["shelfVacancies", "floorItems", "carrying", "pickedByZone"]) assert.deepEqual(client.storeInventory[key], before[key]);
    assert.equal(client.storeInventory.pilot.ops, undefined);
  });
}

for (const [index, profile] of schedules.entries()) {
  check("interruptions", `cart job retained at pickup · profile ${index + 1}`, () => {
    const client = session();
    const args = { ref: "TOTE-101", zoneId: "stockroom" };
    const interrupted = client.start("transfer-container", args);
    for (let i = 0; i < 5000 && !client.storeInventory.carrying && !interrupted.state.done; i++) interrupted.advance(profile[i % profile.length]);
    const { carrying, pilot } = client.storeInventory;
    assert.equal(carrying?.assetId, "TOTE-101");
    const status = pilot.ops.containers.find(row => row.id === "TOTE-101");
    assert.equal(status.status, "in transit");
    interrupted.stop("Operator stopped the test cart at a verified pickup.");
    assert.equal(interrupted.state.result, "interrupted");
    assert.equal(interrupted.state.hardware.servoUs, 1500);
    const checkpoint = structuredClone(client.storeInventory);
    const elapsed = interrupted.state.elapsed;
    interrupted.advance(3_600_000);
    const secondClient = session();
    assert.equal(secondClient.run("receive-shipment", { ref: "SHIP-101" }).result, "complete");
    assert.equal(interrupted.state.elapsed, elapsed);
    assert.deepEqual(client.storeInventory, checkpoint, "another user's mission changed the stopped user's checkpoint");
    assert.equal(client.run("transfer-container", { ...args, zoneId: "electronics" }).result, "needs-review");
    assert.equal(status.status, "in transit");
    assert.equal(client.run("transfer-container", args, { initialPosition: interrupted.state.position }).result, "complete");
    assert.equal(pilot.ops.events.filter(event => event.assetId === "TOTE-101" && event.kind === "picked-up").length, 1);
    assert.equal(status.zoneId, "stockroom");
    assert.equal(client.storeInventory.carrying, null);
  });
  for (const gate of ["after pickup", "after placement"]) {
    check("interruptions", `restock ${gate} · profile ${index + 1}`, () => {
      const client = session();
      const { storeInventory } = client;
      const args = { itemId: "rolled-oats", zoneId: "aisle-08", qty: 2 };
      for (const slot of [1, 2]) assert(removeShelfUnit(storeInventory, args.zoneId, args.itemId, slot));
      const interrupted = client.start("restock-stock", args);
      const atGate = () => gate === "after pickup" ? storeInventory.carrying?.pilotRestock : storeInventory.pilot?.pendingRestockVerification;
      for (let i = 0; i < 5000 && !atGate() && !interrupted.state.done; i++) interrupted.advance(Math.min(profile[i % profile.length], 250));
      assert(atGate(), `mission failed to reach the test checkpoint: ${interrupted.state.resultSummary}`);
      interrupted.stop("Operator stopped the test restock at its checkpoint.");
      const pilot = storeInventory.pilot;
      const counts = () => ({ reserve: pilot.reserveUnits["stock-pallet-b"], vacancies: storeInventory.shelfVacancies.length, carrying: storeInventory.carrying });
      const before = structuredClone(counts());
      assert.equal(before.reserve, 1);
      assert.equal(client.run("restock-stock", { ...args, qty: 1 }).result, "needs-review");
      assert.deepEqual(counts(), before);
      const resumed = client.run("restock-stock", args, { initialPosition: interrupted.state.position });
      assert.equal(resumed.result, "complete", resumed.resultSummary);
      assert.deepEqual(resumed.pilotEvidence.transfers.map(row => row.slot), [1, 2]);
      assert.deepEqual(counts(), { reserve: 0, vacancies: 0, carrying: null });
      assert.equal(pilot.pendingRestockVerification, null);
    });
  }
}

const commandDomain = {
  items: new Set(STORE_COMMAND_ITEMS.map(item => item.id)),
  zones: new Set(STORE_COMMAND_ZONES.map(zone => zone.id)),
};
const commandFields = {
  item: { key: "itemId", valid: "rolled-oats", invalid: "outside-catalog" },
  zone: { key: "zoneId", valid: "aisle-08", invalid: "outside-store" },
  ref: { key: "ref", valid: "TOTE-101", invalid: "undelimited" },
  qty: { key: "qty", valid: 1, invalid: 2.5 },
};

for (const [id, operation] of Object.entries(PILOT_OPERATIONS)) {
  check("command catalog", `${id} has playable public examples`, () => {
    assert(Array.isArray(operation.examples) && operation.examples.length > 0);
    for (const example of operation.examples) {
      assert.equal(typeof example, "string");
      assert.equal(interpretStoreCommand(example).operation, id, example);
    }
  });
  check("operation metadata", `${id} validates required, optional, unknown and malformed arguments`, () => {
    const minimal = { operation: id };
    for (const [field, { key, valid }] of Object.entries(commandFields)) {
      assert(["optional", "required", undefined].includes(operation[field]), `invalid metadata for ${field}`);
      if (operation[field] === "required") minimal[key] = valid;
    }
    assert(validatePilotTask(minimal, commandDomain), "minimal request rejected");
    for (const [field, { key, valid, invalid }] of Object.entries(commandFields)) {
      const policy = operation[field];
      if (policy === "required") assert.equal(validatePilotTask({ ...minimal, [key]: null }, commandDomain), null);
      if (policy === "optional") assert.equal(validatePilotTask({ ...minimal, [key]: valid }, commandDomain)?.[key], valid);
      if (!policy) assert.equal(validatePilotTask({ ...minimal, [key]: valid }, commandDomain), null);
      assert.equal(validatePilotTask({ ...minimal, [key]: invalid }, commandDomain), null);
    }
  });
}

const naturalRequests = [
  ["Can you check what milk is left on every display, and also in the back room?", { action: "pilot", operation: "find-stock", itemId: "milk", zoneId: null }],
  ["Search reserve bins for oats", { action: "pilot", operation: "find-stock", itemId: "rolled-oats", zoneId: "stockroom" }],
  ["Find every place we stock 2 percent milk", { action: "pilot", operation: "find-stock", itemId: "2-percent-milk", zoneId: null }],
  ["Can you ask someone from Electronics to help?", { action: "pilot", operation: "associate-request", zoneId: "electronics" }],
  ["Show me what we got done and what still needs work for the next shift", { action: "pilot", operation: "shift-summary" }],
  ["I need a recount of those inventory discrepancies", { action: "pilot", operation: "recount-discrepancies" }],
  ["I’d like a detailed product lookup for chocolate milk", { action: "unsupported" }],
  ["Backflip over the shelving", { action: "unsupported" }],
  ["Search the whole store for items on the ground and return them to their original shelf", { action: "mission", mission: "floor-recovery" }],
  ["Find all pallets and totes waiting in receiving", { action: "pilot", operation: "waiting-stock", zoneId: "dock" }],
  ["Check what got left behind in staging", { action: "pilot", operation: "staging-audit", zoneId: "dock" }],
  ["Could you see if any whole milk is on the shelf or in reserve?", { action: "pilot", operation: "find-stock", itemId: "milk", zoneId: null }],
  ["How many jigsaw puzzles did we find on the aisle, at the endcap, and in reserve?", { action: "pilot", operation: "find-stock", itemId: "puzzle", zoneId: null }],
  ["Where can I find every place that sells skim milk?", { action: "pilot", operation: "find-stock", itemId: "skim-milk", zoneId: null }],
  ["Could you see if we have any extra oats anywhere in the back?", { action: "pilot", operation: "find-stock", itemId: "rolled-oats", zoneId: "stockroom" }],
  ["Before I go, tell me what is pending for the next shift", { action: "pilot", operation: "shift-summary" }],
  ["Find everything we’re still waiting to bring out from receiving, including pallets", { action: "pilot", operation: "waiting-stock", zoneId: "dock" }],
  ["Could you reroute it to Toys?", { action: "reroute", zoneId: "toys" }],
  ["I need to take over the robot now", { action: "takeover" }],
  ["Restock 1e2 units of oats", { action: "clarify" }],
  ["Restock 3 dozen units of oats", { action: "clarify" }],
  ["Restock 3 kg of oats", { action: "clarify" }],
  ["Restock 2 cases of oats", { action: "clarify" }],
  ["Restock 3 cartons of oats", { action: "pilot", operation: "restock-stock", qty: 3 }],
];

for (const [phrase, expected] of naturalRequests) {
  check("plain English", phrase, () => {
    const intent = interpretStoreCommand(phrase);
    const actual = Object.fromEntries(Object.keys(expected).map(key => [key, intent[key]]));
    assert.deepEqual(actual, expected);
  });
}

const endurance = { targetSimulatedMs: 3 * 60 * 60 * 1000, elapsedSimulatedMs: 0, wallMs: 0, missions: 0, byScenario: {} };
check("endurance", "one cart and ledger run for three accelerated simulated hours", () => {
  const start = performance.now();
  const storeInventory = createStoreInventory();
  const scenarios = ["sweep", "floor-search", "path", "stock", "assist"];
  let initialPosition;
  while (endurance.elapsedSimulatedMs < endurance.targetSimulatedMs && endurance.missions < 100) {
    const scenario = scenarios[endurance.missions % scenarios.length];
    const state = complete(createStoreMission({ storeInventory, scenario, initialPosition }), schedules[endurance.missions % schedules.length]);
    assert.equal(state.result, "complete", state.resultSummary);
    assert(state.trail.every(floorContains));
    assert.equal(state.hardware.servoUs, 1500);
    assert.equal(storeInventory.carrying, null);
    if (scenario === "floor-search") assert.equal(state.counters.floorZones, state.coverageTotal);
    if (scenario === "path") assert.equal(state.counters.replans, 1);
    initialPosition = state.position;
    endurance.elapsedSimulatedMs += Math.round(state.elapsed);
    endurance.missions++;
    endurance.byScenario[scenario] = (endurance.byScenario[scenario] ?? 0) + 1;
    assert.equal(storeInventory.pilot.manager.clockMs, endurance.elapsedSimulatedMs);
  }
  endurance.wallMs = Math.round(performance.now() - start);
  assert(endurance.elapsedSimulatedMs >= endurance.targetSimulatedMs);
});

const { STOCKTRACE_PRESSURE_REPORT: reportPath, ...baselineEnvironment } = process.env;
const legacy = spawnSync(process.execPath, [fileURLToPath(new URL("pilot-pressure.mjs", import.meta.url))], {
  encoding: "utf8", env: baselineEnvironment, maxBuffer: 16 * 1024 * 1024, timeout: 180_000,
});
let priorSuite;
try {
  priorSuite = JSON.parse(legacy.stdout);
} catch {
  priorSuite = { failed: 1, error: legacy.error?.message || legacy.stderr || "No parseable baseline scorecard" };
}

const failures = marks.filter(mark => !mark.passed);
const cases = marks.length + (priorSuite.cases ?? 1);
const passed = marks.length - failures.length + (priorSuite.passed ?? 0);
const report = {
  scope: "StockTrace local parser and simulated store workflows, including interleaved isolated session state",
  measured: { simulator: true, browser: false, paidProvider: false, microphone: false, physicalCart: false, liveStore: false },
  operations: Object.keys(PILOT_OPERATIONS).length,
  cases,
  passed,
  failed: cases - passed,
  assertionScore: Math.round(passed * 10000 / cases) / 100,
  simulatedMs: Math.round(simulatedMs + (priorSuite.simulatedMs ?? 0)),
  wallMs: Math.round(performance.now() - started),
  endurance,
  pressure: { cases: marks.length, failures, scenarios: marks },
  pilot: priorSuite,
};
const json = `${JSON.stringify(report, null, 2)}\n`;
if (reportPath) await writeFile(reportPath, json);
process.stdout.write(json);
if (report.failed || legacy.status !== 0) process.exitCode = 1;
