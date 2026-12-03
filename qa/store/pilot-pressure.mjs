import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { capture } from "../../web/autonomy/vision.js";
import { interpretAssociateAction, validateAssistantIntent } from "../../web/store/assistant-actions.js";
import { interpretStoreCommand } from "../../web/store/commands.js";
import { occupiedShelfSlots, removeShelfUnit } from "../../web/store/inventory.js";
import { floorContains, WAYPOINTS } from "../../web/store/layout.js";
import { createStoreInventory, createStoreMission, STORE_COMMAND_ITEMS, STORE_COMMAND_ZONES, STORE_MISSIONS } from "../../web/store/mission.js";

const rounds = [
  { name: "single advance", ticks: [3_600_000] },
  { name: "variable updates", ticks: [16.7, 90, 340, 700, 2500] },
  { name: "delayed updates", ticks: [150, 1700, 5400, 11000] },
];
const started = performance.now();
const groups = new Map();
const operationScores = new Map();
const results = { cases: 0, passed: 0, failed: 0, simulatedMs: 0, failures: [] };

function check(group, name, verify, operation) {
  const stats = groups.get(group) ?? { cases: 0, passed: 0, failed: 0 };
  groups.set(group, stats);
  stats.cases++;
  const operationStats = operation ? operationScores.get(operation) ?? { cases: 0, passed: 0, failed: 0 } : null;
  if (operationStats) {
    operationScores.set(operation, operationStats);
    operationStats.cases++;
  }
  results.cases++;
  try {
    verify();
    results.passed++;
    stats.passed++;
    if (operationStats) operationStats.passed++;
  } catch (error) {
    results.failed++;
    stats.failed++;
    if (operationStats) operationStats.failed++;
    results.failures.push({ group, name, ...(operation && { operation }), error: error instanceof Error ? error.message : String(error) });
  }
}

function finish(options, ticks) {
  const mission = createStoreMission(options);
  let step = 0;
  while (!mission.state.done && mission.state.elapsed < 3_600_000 && step < 70_000) {
    mission.advance(ticks[step % ticks.length]);
    step++;
  }
  const { state } = mission;
  results.simulatedMs += state.elapsed;
  assert.equal(state.done, true, "expected bounded completion");
  assert(["complete", "needs-review"].includes(state.result), "expected an explicit final result");
  assert(state.trail.every(floorContains), "cart left the mapped store");
  assert(state.hardware.servoUs >= 1200 && state.hardware.servoUs <= 1800);
  return state;
}

function assertFrameFailure(state) {
  assert.equal(state.result, "needs-review");
  assert.equal(state.checks.evidence, "blocked");
  assert.equal(state.payload, null);
}

function inventoryConservation(row, state, ledger) {
  assert.deepEqual(ledger.floorItems, []);
  assert.equal(ledger.carrying, null);
  assert.deepEqual(ledger.shelfVacancies, []);
  assert.equal(state.floorAudit?.returned[0].originZoneId ?? state.cargo.originZoneId, row.originZoneId);
  assert.equal(state.floorAudit?.returned[0].originSlot ?? state.cargo.originSlot, row.originSlot);
}

const legacyPhrases = [
  ["Scan the whole store", "mission", "sweep"],
  ["Look through the whole store for items on the ground", "mission", "floor-search"],
  ["Search the whole store for floor items and put them back where they belong", "mission", "floor-recovery"],
  ["Check the back room", "scan", "stockroom"],
  ["How many cartons of skim milk do we have on the shelf?", "scan", "milk"],
  ["Could you pause the cart?", "pause"],
  ["Continue the mission", "resume"],
  ["Cancel the task", "cancel"],
  ["Backflip", "unsupported"],
];

function requestTarget(intent) {
  return intent.operation ?? intent.mission ?? intent.zoneId ?? undefined;
}

function variants(phrase) {
  const stem = phrase.trim().replace(/[.!?]+$/, "");
  return [phrase, `Could you please ${stem[0].toLowerCase()}${stem.slice(1)}?`, `Hey StockTrace, ${stem}.`];
}

function legacyCampaign() {
  for (const [phrase, action, target] of legacyPhrases) {
    for (const wording of variants(phrase)) {
      check("legacy commands", wording, () => {
        const intent = interpretStoreCommand(wording);
        assert.equal(intent.action, action);
        assert.equal(requestTarget(intent), target);
      });
    }
  }
  for (const { name, ticks } of rounds) {
    for (const scenario of Object.keys(STORE_MISSIONS)) {
      check("legacy missions", `${scenario} · ${name}`, () => {
        const state = finish({ scenario }, ticks);
        assert.equal(state.result, "complete");
        if (scenario === "sweep") assert(state.counters.shelves >= 14);
        if (scenario === "stock") assert(state.inventory?.reserve >= 1);
        if (scenario === "floor-search" || scenario === "floor-recovery") {
          assert(state.visited.includes("stockroom"));
          assert.equal(state.counters.floorZones, STORE_COMMAND_ZONES.length);
        }
        if (scenario === "path") assert.equal(state.counters.replans, 1);
        if (scenario === "assist") assert(state.payload.acknowledgedAt >= state.payload.sentAt);
      });
    }
    for (const [zoneId, itemId] of [["milk", "2-percent-milk"], ["aisle-08", "rolled-oats"], ["electronics", "rechargeable-aa"]]) {
      for (const fault of ["clear", "unreadable", "wrong-label"]) {
        check("shelf evidence", `${itemId} · ${fault} · ${name}`, () => {
          const state = finish({
            task: { type: "scan", zoneId, itemId },
            captureFrame: labels => capture(fault === "unreadable" ? [null, ...labels.slice(1)]
              : fault === "wrong-label" ? ["ST:BAY:OTHER", ...labels.slice(1)] : labels),
          }, ticks);
          if (fault === "clear") {
            assert.equal(state.result, "complete");
            assert.equal(state.inventory.shelf, 2);
          } else {
            assertFrameFailure(state);
          }
        });
      }
    }
    for (const [itemId, zoneId] of [["milk", "electronics"], ["2-percent-milk", "cross-aisle"], ["rolled-oats", "stockroom"]]) {
      for (const scenario of ["single", "floor-recovery"]) {
        check("floor provenance", `${itemId} · ${zoneId} · ${scenario} · ${name}`, () => {
          const ledger = createStoreInventory();
          const placed = finish({ task: { type: "place", itemId, zoneId }, storeInventory: ledger }, ticks);
          assert.equal(placed.result, "complete");
          const [row] = ledger.floorItems;
          const options = scenario === "single" ? { task: { type: "return", placementId: row.placementId } } : { scenario };
          const restored = finish({ ...options, storeInventory: ledger, initialPosition: placed.position }, ticks);
          assert.equal(restored.result, "complete", restored.resultSummary);
          inventoryConservation(row, restored, ledger);
        });
      }
    }
    check("associate communication", `simulated receipt · ${name}`, () => {
      const intent = interpretAssociateAction("Notify Jordan to verify shelf labels in Aisle 8");
      assert.equal(intent.action, "associate");
      const state = finish({ task: { ...intent, type: intent.action } }, ticks);
      assert.equal(state.result, "complete");
      assert.equal(state.payload.status, "acknowledged");
      assert(state.payload.acknowledgedAt > state.payload.sentAt);
      assert.equal(state.travelled, 0);
    });
  }
}

function candidateTask(intent) {
  const { operation, itemId, zoneId, ref, qty } = intent;
  return { type: "pilot", operation, itemId, zoneId, ref, qty };
}

function stable(value, key = "") {
  if (typeof value === "number" && /(?:at|ms)$/i.test(key)) return Math.round(value);
  if (Array.isArray(value)) return value.map(entry => stable(entry));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([name, entry]) => [name, stable(entry, name)]));
  return value;
}

async function pilotCampaign() {
  const { PILOT_OPERATIONS } = await import("../../web/store/pilot-actions.js");
  const entries = Object.entries(PILOT_OPERATIONS);
  assert(entries.length > 0, "pilot operation inventory is empty");
  const knownItems = new Set(STORE_COMMAND_ITEMS.map(item => item.id));
  const knownZones = new Set(STORE_COMMAND_ZONES.map(zone => zone.id));
  for (const [operation, definition] of entries) {
    const declared = definition.examples ?? [definition.example].filter(Boolean);
    const examples = typeof declared === "string" ? [declared] : declared;
    if (!examples.length) {
      check("pilot phrases", operation, () => assert.fail("missing operator phrase"), operation);
      continue;
    }
    for (const example of examples) {
      for (const wording of variants(example)) {
        check("pilot phrases", `${operation} · ${wording}`, () => {
          const intent = interpretStoreCommand(wording);
          assert.equal(intent.action, "pilot");
          assert.equal(intent.operation, operation);
          if (intent.itemId != null) assert(knownItems.has(intent.itemId));
          if (intent.zoneId != null) assert(knownZones.has(intent.zoneId));
        }, operation);
      }
      check("pilot action guards", `${operation} · negative instruction`, () => {
        const probe = interpretStoreCommand(`Do not ${example[0].toLowerCase()}${example.slice(1)}`);
        assert.notEqual(probe.action, "pilot");
      }, operation);
    }
    const request = interpretStoreCommand(examples[0]);
    if (request.action !== "pilot" || request.operation !== operation) {
      for (const { name } of rounds) check("pilot missions", `${operation} · ${name}`, () => assert.fail("entry phrase is not executable"), operation);
      continue;
    }
    const { type, ...parameters } = candidateTask(request);
    const task = { type, ...parameters };
    for (const [field, value] of Object.entries({ operation: "unknown-operation", itemId: "unmapped-sku", zoneId: "outside-the-map", ref: "bad reference!", qty: 999 })) {
      check("pilot action guards", `${operation} · invalid ${field}`, () => {
        assert.equal(validateAssistantIntent({ ...parameters, action: "pilot", [field]: value }), null);
        assert.throws(() => createStoreMission({ task: { ...task, [field]: value } }));
      }, operation);
    }
    check("pilot action guards", `${operation} · extra model field`, () => {
      assert.equal(validateAssistantIntent({ ...parameters, action: "pilot", fabricated: true }), null);
    }, operation);
    let comparable;
    for (const [index, { name, ticks }] of rounds.entries()) {
      check("pilot missions", `${operation} · ${name}`, () => {
        const state = finish({ task, initialPosition: index === 2 ? WAYPOINTS.electronics : undefined }, ticks);
        assert(state.resultSummary?.trim(), "final result needs an operator explanation");
        assert(state.pilotEvidence, "final pilot result needs structured evidence");
        const stats = operationScores.get(operation);
        const outcomes = stats.missionOutcomes ??= { complete: 0, "needs-review": 0 };
        outcomes[state.result]++;
        const signature = stable({ result: state.result, summary: state.resultSummary, evidence: state.pilotEvidence });
        if (index === 0) comparable = signature;
        if (index === 1 && comparable) assert.deepEqual(signature, comparable, "outcome changed with browser update timing");
      }, operation);
    }
  }
  const reviewRegressions = [
    ["Find the barcode for whole grain oats", "pilot", "find-stock", "rolled-oats"],
    ["Look across all the endcaps for rechargeable AA batteries", "pilot", "find-stock", "rechargeable-aa"],
    ["Inspect damaged stock in receiving", "pilot", "report-damage"],
    ["At the end of my shift, show me the open work and handoff", "pilot", "shift-summary"],
    ["Head to aisle 8, then check the milk cooler", "clarify"],
    ["Restock -1 units of oats", "clarify"],
    ["Restock 2.5 units of oats", "clarify"],
    ["Check SKU MILK", "pilot", "find-stock", "milk"],
    ["Look up SKU 2-PERCENT-MILK", "pilot", "find-stock", "2-percent-milk"],
    ["Check UPC 012345678905", "unsupported"],
    ["Find product 012345678905", "unsupported"],
    ["Check stock on hold and scan aisle 8", "clarify"],
  ];
  for (const [phrase, action, operation, itemId] of reviewRegressions) {
    for (const wording of variants(phrase)) {
      check("reviewer-found language regressions", wording, () => {
        const intent = interpretStoreCommand(wording);
        assert.equal(intent.action, action);
        assert.equal(intent.operation, operation);
        if (itemId) assert.equal(intent.itemId, itemId);
        if (action === "unsupported") assert.match(intent.message, /numeric barcode/);
      }, operation);
    }
  }
  for (const wording of ["Go to Electronics then Toys", "Head to Electronics then Toys", "Navigate to Electronics then Toys"]) {
    check("reviewer-found language regressions", `${wording} · ordinal follow-up`, () => {
      const choice = interpretStoreCommand(wording);
      assert.equal(choice.action, "clarify");
      assert.deepEqual(choice.pending?.choices, ["electronics", "toys"]);
      assert.equal(interpretStoreCommand("the first one", choice.pending).zoneId, "electronics");
      assert.equal(interpretStoreCommand("the second stop", choice.pending).zoneId, "toys");
      assert.equal(interpretStoreCommand("2nd", choice.pending).zoneId, "toys");
    });
  }
}

async function pilotStories() {
  const { createPilotExceptionState } = await import("../../web/store/pilot-exceptions.js");
  const { pilotReserveUnits } = await import("../../web/store/pilot-inventory.js");
  for (const { name, ticks } of rounds) {
    function run(operation, args, storeInventory, more = {}) {
      return finish({ task: { type: "pilot", operation, ...args }, storeInventory, ...more }, ticks);
    }
    check("pilot workflow outcomes", `${name} · manifest audit, receive and replay`, () => {
      const ledger = createStoreInventory();
      const ref = "SHIP-101";
      assert.equal(run("receiving-audit", { ref }, ledger).pilotEvidence.posted, false);
      assert.equal(run("receive-shipment", { ref }, ledger).pilotEvidence.posted, true);
      assert.equal(run("receive-shipment", { ref }, ledger).result, "complete");
      assert.equal(ledger.pilot.ops.events.filter(entry => entry.kind === "received").length, 1);
    }, "receive-shipment");
    check("pilot workflow outcomes", `${name} · bad manifest holds all changes`, () => {
      const ledger = createStoreInventory();
      const state = run("receive-shipment", { ref: "SHIP-102" }, ledger);
      assert.equal(state.result, "needs-review");
      assert.equal(state.pilotEvidence.posted, false);
      assert(state.pilotEvidence.exceptions.length >= 3);
      assert(!ledger.pilot.ops.events.some(entry => entry.kind === "received"));
    }, "receive-shipment");
    check("pilot workflow outcomes", `${name} · container arrival and acknowledgement`, () => {
      const ledger = createStoreInventory();
      const ref = "TOTE-101";
      assert.equal(run("confirm-handoff", { ref }, ledger).result, "needs-review");
      const arrival = run("transfer-container", { ref, zoneId: "stockroom" }, ledger);
      assert.equal(arrival.result, "complete");
      assert.equal(arrival.pilotEvidence.asset.status, "awaiting handoff");
      assert.equal(ledger.carrying, null);
      const acknowledged = run("confirm-handoff", { ref }, ledger);
      assert.equal(acknowledged.result, "complete");
      assert.equal(acknowledged.payload.status, "acknowledged");
      assert.equal(ledger.pilot.ops.events.filter(entry => entry.assetId === ref && entry.kind === "handoff").length, 1);
    }, "confirm-handoff");
    check("pilot workflow outcomes", `${name} · invalid equipment transfer`, () => {
      const ledger = createStoreInventory();
      const invalid = run("transfer-container", { ref: "JACK-101", zoneId: "stockroom" }, ledger);
      assert.equal(invalid.result, "needs-review");
      assert.equal(ledger.carrying, null);
      assert.equal(ledger.pilot.ops.containers.find(row => row.id === "JACK-101").zoneId, "dock");
    }, "transfer-container");
    check("pilot workflow outcomes", `${name} · exact picking and correct assigned stage`, () => {
      const ledger = createStoreInventory();
      const ref = "ORDER-101";
      assert.equal(run("stage-order", { ref }, ledger).result, "needs-review");
      const picked = run("pick-order", { ref }, ledger);
      assert.equal(picked.result, "complete");
      assert.equal(picked.pilotEvidence.lines.reduce((total, line) => total + line.picked, 0), 2);
      assert.equal(run("stage-order", { ref, zoneId: "electronics" }, ledger).result, "needs-review");
      assert.equal(run("stage-order", { ref, zoneId: "customer-service" }, ledger).result, "complete");
      const before = ledger.shelfVacancies.length;
      assert.equal(run("pick-order", { ref }, ledger).result, "complete");
      assert.equal(ledger.shelfVacancies.length, before);
    }, "stage-order");
    check("pilot workflow outcomes", `${name} · short pick and approved alternative`, () => {
      const ledger = createStoreInventory();
      const ref = "ORDER-102";
      assert(removeShelfUnit(ledger, "milk", "milk", 2));
      const short = run("pick-order", { ref }, ledger).pilotEvidence;
      assert.equal(short.status, "short pick");
      assert.equal(short.lines[0].picked, 2);
      assert.equal(run("approve-substitution", { ref, itemId: "rolled-oats" }, ledger).result, "needs-review");
      const options = run("suggest-substitution", { ref }, ledger).pilotEvidence.options;
      assert(options.some(option => option.itemId === "2-percent-milk"));
      assert(options.every(option => option.verifiedStock === null));
      assert.equal(run("approve-substitution", { ref, itemId: "2-percent-milk" }, ledger).result, "complete");
      const retry = run("pick-order", { ref }, ledger);
      assert.equal(retry.result, "complete");
      assert.equal(retry.pilotEvidence.lines[0].picked, 3);
      assert.equal(occupiedShelfSlots(ledger, "milk", "2-percent-milk").length, 1);
    }, "pick-order");
    check("pilot workflow outcomes", `${name} · reserve stock to exact shelf`, () => {
      const ledger = createStoreInventory();
      const itemId = "rolled-oats";
      const zoneId = "aisle-08";
      assert(removeShelfUnit(ledger, zoneId, itemId, 2));
      const restocked = run("restock-stock", { itemId, zoneId, qty: 1 }, ledger);
      assert.equal(restocked.result, "complete", restocked.resultSummary);
      assert.equal(restocked.pilotEvidence.transfers[0].slot, 2);
      assert.equal(pilotReserveUnits(ledger, itemId), 1);
      assert.deepEqual(occupiedShelfSlots(ledger, zoneId, itemId), [1, 2]);
      const proof = run("verify-restock", { itemId, zoneId, qty: 2 }, ledger);
      assert.equal(proof.result, "complete");
      assert(proof.pilotEvidence.transfer, "missing transfer evidence after a completed restock");
    }, "restock-stock");
    check("pilot workflow outcomes", `${name} · wrong pickup tote leaves reserves unchanged`, () => {
      const ledger = createStoreInventory();
      const itemId = "rolled-oats";
      const zoneId = "aisle-08";
      assert(removeShelfUnit(ledger, zoneId, itemId, 1));
      const state = run("restock-stock", { itemId, zoneId, qty: 1 }, ledger, {
        captureFrame: labels => capture(labels.map(label => label?.startsWith("ST:TOTE:") ? "ST:TOTE:UNEXPECTED" : label)),
      });
      assert.equal(state.result, "needs-review", state.resultSummary);
      assert.equal(state.pilotEvidence.transfers.length, 0);
      assert.equal(ledger.carrying, null);
      assert.equal(pilotReserveUnits(ledger, itemId), 2);
    }, "restock-stock");
    check("pilot workflow outcomes", `${name} · unavailable reserve count remains unknown`, () => {
      const ledger = createStoreInventory();
      const state = run("find-stock", { itemId: "2-percent-milk", zoneId: "stockroom" }, ledger);
      assert.equal(state.result, "needs-review");
      assert(state.pilotEvidence.rows.every(row => row.visibleUnits === null));
    }, "find-stock");
    check("pilot workflow outcomes", `${name} · obstruction needs a fresh clearance reading`, () => {
      const ledger = createStoreInventory();
      const zoneId = "aisle-08";
      const ref = "WALK-08";
      assert.equal(run("inspect-conditions", { zoneId }, ledger).result, "needs-review");
      const sample = ledger.pilot.exceptions;
      assert.equal(run("recheck-obstruction", { zoneId, ref }, ledger).result, "needs-review");
      sample.now += 1000;
      sample.conditions[0] = { ...sample.conditions[0], status: "clear", readAt: sample.now };
      const cleared = run("recheck-obstruction", { zoneId, ref }, ledger);
      assert.equal(cleared.result, "complete");
      assert.deepEqual(cleared.pilotEvidence.cleared, [ref]);
    }, "recheck-obstruction");
    check("pilot workflow outcomes", `${name} · trusted, stale and borrowed cooler readings`, () => {
      const ledger = createStoreInventory();
      const exceptions = createPilotExceptionState();
      ledger.pilot = { exceptions };
      const zoneId = "dairy";
      const initial = run("check-cold-chain", { zoneId }, ledger);
      assert.equal(initial.result, "complete");
      assert.equal(initial.pilotEvidence.rows[0].temperatureStatus, "within-limit");
      exceptions.cooling[1] = { ...exceptions.cooling[1], readAt: exceptions.now - 360_000 };
      assert.equal(run("check-cold-chain", { zoneId }, ledger).pilotEvidence.rows[0].temperatureStatus, "unverified");
      exceptions.cooling[1] = { ...exceptions.cooling[1], readAt: exceptions.now, source: "unverified thermometer" };
      assert.equal(run("check-cold-chain", { zoneId }, ledger).pilotEvidence.rows[0].temperatureStatus, "unverified");
    }, "check-cold-chain");
    check("pilot workflow outcomes", `${name} · mapped recall and custody mismatch`, () => {
      const ledger = createStoreInventory();
      const exceptions = createPilotExceptionState();
      ledger.pilot = { exceptions };
      const recall = run("find-recall", { ref: "RECALL-17" }, ledger);
      assert.equal(recall.result, "needs-review");
      assert(recall.pilotEvidence.rows.filter(row => row.lot === "MLK-102").length >= 2);
      assert.equal(run("verify-hold", { ref: "RECALL-17" }, ledger).result, "complete");
      exceptions.custody[0] = { ...exceptions.custody[0], observedBin: "WRONG-A" };
      assert.equal(run("verify-hold", { ref: "RECALL-17" }, ledger).result, "needs-review");
    }, "verify-hold");
  }
}

legacyCampaign();
if (!process.argv.includes("--legacy-only")) {
  await pilotCampaign();
  await pilotStories();
}
const report = {
  scope: "Local plain-language interpreter, action validator, and seeded store simulation",
  measured: { simulation: true, physicalCart: false, liveStore: false, paidProvider: false, microphone: false },
  timingProfiles: rounds.map(({ name, ticks }) => ({ name, ticksMs: ticks })),
  ...results,
  simulatedMs: Math.round(results.simulatedMs),
  wallMs: Math.round(performance.now() - started),
  simulationAssertionScore: Math.round(results.passed * 10000 / results.cases) / 100,
  categories: Object.fromEntries(groups),
  operations: Object.fromEntries(operationScores),
};
const json = JSON.stringify(report, null, 2) + "\n";
const destination = process.env.STOCKTRACE_PRESSURE_REPORT;
if (destination) await writeFile(destination, json);
process.stdout.write(json);
if (report.failed) process.exitCode = 1;
