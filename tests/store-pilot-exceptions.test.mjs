import assert from "node:assert/strict";
import { test } from "node:test";
import { interpretStoreCommand } from "../web/store/commands.js";
import { createStoreInventory, restoreShelfUnit } from "../web/store/inventory.js";
import { createStoreMission } from "../web/store/mission.js";
import { createPilotExceptionState, exceptionOperations, floorConditionDecision, runPilotExceptions } from "../web/store/pilot-exceptions.js";

const zoneNames = { "aisle-08": "Aisle 8", "aisle-04": "Aisle 4", "aisle-03": "Frozen", produce: "Produce", "entrance-east": "East entrance", electronics: "Electronics", stockroom: "Stockroom", milk: "Milk", dairy: "Dairy", seasonal: "Seasonal", housewares: "Housewares", dock: "Service dock" };
const targets = new Map(Object.entries(zoneNames).map(([id, name]) => [id, { id, name }]));
const items = new Map([
  ["milk", { label: "Whole milk", zoneId: "milk" }], ["skim-milk", { label: "Skim milk", zoneId: "milk" }],
  ["2-percent-milk", { label: "2% milk", zoneId: "milk" }], ["rolled-oats", { label: "Whole grain oats", zoneId: "aisle-08" }],
  ["rechargeable-aa", { label: "Rechargeable AA batteries", zoneId: "electronics" }], ["storage-bin", { label: "Storage bin", zoneId: "domestics" }],
]);

function fixture(options = {}) {
  const inventory = createStoreInventory();
  const sample = createPilotExceptionState();
  inventory.pilot = { exceptions: sample };
  return {
    sample,
    inventory,
    run(operation, args = {}) {
      const state = { elapsed: 0, evidence: [] };
      const calls = { drives: [], scans: [], notified: [], events: [], returns: [] };
      let result;
      runPilotExceptions(operation, args, {
        state, targets, items, storeInventory: inventory, dock: targets.get("dock"),
        drive(target, arrived, phaseKind, blocked) {
          calls.drives.push([target.id, phaseKind]);
          state.elapsed += options.travelMs?.[target.id] ?? 0;
          if (options.blocked?.includes(target.id)) return blocked();
          return arrived();
        },
        scan(target, item, verified, { onUnverified }) {
          calls.scans.push(target.id);
          return options.unreadable?.includes(target.id) ? onUnverified() : verified({ targetId: target.id });
        },
        record(message, channel) { calls.events.push({ message, channel }); },
        notify(item, message, ack, reply, channel, recipient) {
          calls.notified.push({ item, message, recipient });
          state.payload = { status: options.acknowledged === false ? "sent" : "acknowledged", recipient: options.wrongRecipient ? "Someone else" : recipient };
          ack();
        },
        ...(options.unreadableReceipt && { captureFrame: () => ({ detections: [] }) }),
        returnFloorItem(placed, target, item, returned, skipped) {
          calls.returns.push(placed.placementId);
          if (options.returnBlocked?.includes(placed.placementId)) return skipped("The route to the shelf is blocked.");
          assert(restoreShelfUnit(inventory, target.id, placed.itemId, placed.originSlot));
          inventory.floorItems = inventory.floorItems.filter(row => row !== placed);
          if (inventory.carrying === placed) inventory.carrying = null;
          return returned();
        },
        finish(message, status, evidence) {
          assert.equal(result, undefined, "an operation finishes exactly once");
          result = { message, status, evidence, calls };
        },
      });
      assert(result, `operation ${operation} finished`);
      assert.deepEqual(JSON.parse(JSON.stringify(result.evidence)), result.evidence, "pilot evidence can be exported without loss");
      return result;
    },
  };
}

test("every exception operation has executable example metadata and a typed report", () => {
  for (const [operation, spec] of Object.entries(exceptionOperations)) {
    assert(spec.label && spec.examples.length >= 3);
    const { evidence, status } = fixture().run(operation);
    assert.equal(evidence.operation, operation);
    assert.equal(evidence.mode, "simulation");
    assert(["needs-review", "complete"].includes(status));
  }
});

test("inspection locates current issues and preserves uncertainty at blocked, unreadable, or unobserved stops", () => {
  const { evidence, status, calls } = fixture({ blocked: ["produce"], unreadable: ["entrance-east"] }).run("inspect-conditions");
  assert.equal(status, "needs-review");
  assert.deepEqual(evidence.unavailable, ["produce", "entrance-east"]);
  assert.deepEqual(evidence.rows.map(row => row.id), ["WALK-08", "FIX-E1", "STAGE-R1"]);
  assert.equal(calls.notified.length, 1);
  assert(!calls.notified[0].message.includes("unidentified floor object"));
  const unknown = fixture().run("inspect-conditions", { zoneId: "dairy" });
  assert.equal(unknown.status, "needs-review");
  assert.deepEqual(unknown.calls.scans, ["dairy"]);
  assert.equal(unknown.evidence.rows.length, 0);
});

test("reported obstruction requires a newer explicit clearance after the virtual associate acknowledges it", () => {
  const { run, sample } = fixture();
  const args = { zoneId: "aisle-08", ref: "WALK-08" };
  assert.match(run("recheck-obstruction", args).message, /No prior observation/);
  const initial = run("inspect-conditions", args);
  assert.equal(initial.evidence.acknowledged, true);
  assert.equal(sample.reported.length, 1);
  assert.equal(run("recheck-obstruction", args).status, "needs-review");
  sample.conditions[0].status = "clear";
  assert.equal(run("recheck-obstruction", args).status, "needs-review", "the same timestamp cannot clear a reported issue");
  sample.now += 1000;
  sample.conditions[0].readAt = sample.now;
  const actualRecheck = run("recheck-obstruction", args);
  assert.equal(actualRecheck.status, "complete");
  assert.deepEqual(actualRecheck.evidence.cleared, ["WALK-08"]);
  assert.deepEqual(sample.reported, []);
  const noAck = fixture({ acknowledged: false });
  assert.equal(noAck.run("inspect-conditions", args).evidence.acknowledged, false);
  assert.equal(noAck.sample.reported.length, 0);
});

test("condition patrol reports exact environmental observations and a clearance cannot close a different zone", () => {
  const { run, sample } = fixture();
  const patrol = run("monitor-store-conditions");
  assert.equal(patrol.status, "needs-review");
  assert.equal(patrol.calls.notified[0].recipient, "Safety lead");
  assert(patrol.evidence.rows.some(row => row.kind === "product access"));
  assert(patrol.evidence.rows.some(row => row.kind === "suspected spill"));
  assert(patrol.evidence.rows.some(row => row.kind === "pallet obstruction"));
  sample.now += 1000;
  Object.assign(sample.conditions[0], { zoneId: "produce", status: "clear", readAt: sample.now });
  assert(!run("recheck-obstruction").evidence.cleared.includes("WALK-08"));
  assert(sample.reported.some(row => row.id === "WALK-08" && row.zoneId === "aisle-08"));
  sample.conditions[0].zoneId = "aisle-08";
  assert(run("recheck-obstruction").evidence.cleared.includes("WALK-08"));
});

test("expiry is checked by exact product with unreadable, due, expired, and vacant slot states preserved", () => {
  const { run, sample, inventory } = fixture();
  assert.deepEqual(run("check-expiry", { itemId: "milk" }).evidence.rows.map(row => row.dateStatus), ["current", "due-soon"]);
  assert.equal(run("check-expiry", { itemId: "skim-milk" }).evidence.rows[0].dateStatus, "expired");
  assert.equal(run("check-expiry", { zoneId: "aisle-08" }).evidence.rows[0].dateStatus, "unverified");
  sample.dated[0].expires = "2026-02-30";
  assert.equal(run("check-expiry", { itemId: "milk" }).evidence.rows[0].dateStatus, "unverified");
  inventory.shelfVacancies.push({ zoneId: "milk", itemId: "milk", slot: 2 });
  assert.equal(run("check-expiry", { itemId: "milk" }).evidence.rows.length, 1);
  assert.equal(run("check-expiry", { itemId: "rechargeable-aa", zoneId: "electronics" }).status, "needs-review");
});

test("rotation requires comparable dates for the same product, shelf location, and order", () => {
  const { run, sample } = fixture();
  assert.deepEqual(run("check-rotation", { itemId: "milk" }).evidence.misplaced, ["M-101"]);
  sample.dated[1].expires = "2026-12-11";
  assert.equal(run("check-rotation", { itemId: "milk" }).status, "complete");
  assert.equal(run("check-rotation", { itemId: "skim-milk" }).status, "needs-review");
  sample.dated[1].expires = null;
  assert.equal(run("check-rotation", { itemId: "milk" }).status, "needs-review");
});

test("cold chain uses recent trusted readings and carries unknown exposure separately from the temperature", () => {
  const { run, sample } = fixture();
  const milk = run("check-cold-chain", { zoneId: "milk" });
  assert.equal(milk.status, "needs-review");
  assert.match(milk.message, /6\.3 °C.*door open/);
  assert.equal(milk.evidence.rows[0].temperatureStatus, "outside-limit");
  assert.equal(run("check-cold-chain", { zoneId: "dairy" }).status, "complete");
  const exposure = run("check-cold-chain", { zoneId: "stockroom", itemId: "2-percent-milk" });
  assert.equal(exposure.evidence.rows[0].exposedMinutes, 8);
  assert.equal(exposure.status, "needs-review");
  sample.cooling[0].source = "unverified temperature reading";
  assert.equal(run("check-cold-chain", { zoneId: "milk" }).evidence.rows[0].temperatureStatus, "unverified");
  sample.now += 6 * 60_000;
  assert.equal(run("check-cold-chain", { zoneId: "dairy" }).evidence.rows[0].temperatureStatus, "unverified");
  const afterDrive = fixture({ travelMs: { dairy: 31_000 } });
  afterDrive.sample.cooling[1].readAt = afterDrive.sample.now - 270_000;
  assert.equal(afterDrive.run("check-cold-chain", { zoneId: "dairy" }).evidence.rows[0].temperatureStatus, "unverified");
});

test("recall checks require exact SKU-lot evidence, and hold reconciliation requires matching custody and bin scans", () => {
  const { run, sample } = fixture();
  assert.equal(run("find-recall", { itemId: "skim-milk" }).evidence.rows.length, 0);
  const result = run("find-recall", { ref: "RECALL-17" });
  assert.equal(result.status, "needs-review");
  assert.equal(result.evidence.rows.filter(row => row.lotStatus === "matching-lot").length, 2);
  assert.equal(result.evidence.rows.find(row => row.id === "R-103").lotStatus, "lot-unverified");
  assert.equal(run("verify-hold", { ref: "hold-102" }).status, "complete");
  sample.custody[0].observedBin = "HOLD-B";
  assert.equal(run("verify-hold", { ref: "MLK-102" }).status, "needs-review");
  sample.custody[0].observedBin = "HOLD-A";
  sample.custody[0].observedUnitId = "R-103";
  assert.equal(run("verify-hold", { ref: "MLK-102" }).evidence.rows[0].verified, false);
  sample.custody[0].observedUnitId = "H-102";
  sample.custody[0].acknowledged = false;
  assert.equal(run("verify-hold", { ref: "MLK-102" }).evidence.rows[0].verified, false);
});

test("acknowledging damage is separate from disposition and custody verification", () => {
  const { run, sample } = fixture();
  const report = run("report-damage", { ref: "DAMAGE-42" });
  assert.equal(report.status, "needs-review");
  assert.equal(report.evidence.acknowledged, true);
  assert.equal(sample.damages[0].acknowledged, false);
  assert.match(report.message, /disposition remains open/);
  sample.damages[0].acknowledged = true;
  assert.equal(run("report-damage", { ref: "DAMAGE-42" }).status, "complete");
  assert.equal(run("report-damage", { ref: "invented-claim" }).status, "needs-review");
});

test("an approved recall requires the independent exact destination receipt before reducing shelf stock", () => {
  const { run, sample, inventory } = fixture();
  const ref = { ref: "RECALL-17" };
  const transfer = sample.exceptionTransfers[0];
  assert.match(run("verify-exception-receipt", ref).message, /Approve/);
  assert.equal(run("approve-exception-handoff", { ...ref, zoneId: "electronics" }).status, "needs-review");
  assert.equal(transfer.status, "pending");
  const approval = run("approve-exception-handoff", ref);
  assert.equal(approval.evidence.rows[0].status, "approved");
  assert.equal(approval.calls.notified[0].recipient, "Inventory lead");
  assert.equal(inventory.shelfVacancies.length, 0);
  for (const [field, wrongValue] of [["unitId", "M-101"], ["lot", "MLK-101"], ["itemId", "skim-milk"], ["bin", "HOLD-B"], ["recipient", "Claims lead"]]) {
    const original = transfer.receipt[field];
    transfer.receipt[field] = wrongValue;
    assert.equal(run("verify-exception-receipt", ref).status, "needs-review", field);
    assert.equal(transfer.status, "approved");
    assert.equal(inventory.shelfVacancies.length, 0);
    transfer.receipt[field] = original;
  }
  const verification = run("verify-exception-receipt", ref);
  assert.equal(verification.status, "complete");
  assert.equal(verification.evidence.rows[0].status, "verified");
  assert(verification.evidence.rows[0].verifiedAt > approval.evidence.rows[0].authorizedAt);
  assert.deepEqual(inventory.shelfVacancies, [{ zoneId: "milk", itemId: "milk", slot: 2 }]);
  assert.equal(run("verify-hold", { ref: "HOLD-M-102" }).status, "complete");
  assert.match(run("verify-exception-receipt", ref).message, /already has/);
  assert.equal(sample.custody.length, 2);
});

test("a failed QR read or an acknowledgment from another lead cannot close claims custody", () => {
  const ref = { ref: "DAMAGE-42" };
  const blocked = fixture({ unreadableReceipt: true });
  blocked.run("approve-exception-handoff", ref);
  assert.match(blocked.run("verify-exception-receipt", ref).message, /could not be read/);
  assert.equal(blocked.sample.damages[0].acknowledged, false);
  assert.equal(blocked.sample.exceptionTransfers[1].status, "approved");
  const rejected = fixture({ wrongRecipient: true });
  rejected.run("approve-exception-handoff", ref);
  assert.equal(rejected.sample.exceptionTransfers[1].status, "pending");
  const approved = fixture();
  approved.run("approve-exception-handoff", ref);
  assert.equal(approved.run("verify-exception-receipt", ref).status, "complete");
  assert.equal(approved.run("report-damage", ref).status, "complete");
});

test("go-back and seasonal plans leave stock unchanged and use only verified mapped destinations", () => {
  const { run, inventory, sample } = fixture();
  inventory.floorItems = [
    { zoneId: "electronics", placementId: "floor-1", label: "Whole milk", itemId: "milk", originZoneId: "milk", originSlot: 1, condition: "intact" },
    { zoneId: "unknown", placementId: "floor-2", label: "Unknown item", itemId: "unknown", originZoneId: "dairy", originSlot: 2 },
  ];
  inventory.shelfVacancies = [{ zoneId: "milk", itemId: "milk", slot: 1 }];
  const before = structuredClone(inventory.floorItems);
  const goBacks = run("track-go-backs");
  assert.deepEqual(goBacks.evidence.rows[0].destination, { zoneId: "milk", slot: 1 });
  assert.equal(goBacks.evidence.rows[1].destination, null);
  assert.equal(goBacks.evidence.changesApplied, false);
  assert.deepEqual(inventory.floorItems, before);
  const reset = run("audit-seasonal", { zoneId: "seasonal" });
  assert.equal(reset.evidence.rows[0].shortage, 1);
  assert.equal(reset.evidence.rows[0].proposedMove.destination, "housewares");
  assert.equal(reset.evidence.changesApplied, false);
  assert.equal(sample.seasonal[0].presentUnits, 1);
});

test("go-back routing restores only intact, identified, vacant-slot items and leaves failures open", () => {
  const { run, inventory } = fixture({ returnBlocked: ["floor-3"] });
  inventory.floorItems = [
    { zoneId: "electronics", placementId: "floor-1", label: "Whole milk", itemId: "milk", originZoneId: "milk", originSlot: 1, condition: "intact" },
    { zoneId: "electronics", placementId: "floor-2", label: "Whole milk", itemId: "milk", originZoneId: "milk", originSlot: 2, condition: "intact", leaking: true },
    { zoneId: "produce", placementId: "floor-3", label: "Oats", itemId: "rolled-oats", originZoneId: "aisle-08", originSlot: 1, condition: "intact" },
    { zoneId: "produce", placementId: "floor-4", label: "2% milk", itemId: "2-percent-milk", originZoneId: "milk", originSlot: 1 },
  ];
  inventory.shelfVacancies = inventory.floorItems.map(row => ({ zoneId: row.originZoneId, itemId: row.itemId, slot: row.originSlot }));
  const route = run("route-go-backs");
  assert.equal(route.status, "needs-review");
  assert.equal(route.evidence.changesApplied, true);
  assert.deepEqual(route.calls.returns, ["floor-1", "floor-3"]);
  assert.equal(route.evidence.rows.find(row => row.placementId === "floor-3").reason, "The route to the shelf is blocked.");
  assert.deepEqual(inventory.floorItems.map(row => row.placementId), ["floor-2", "floor-3", "floor-4"]);
  for (const condition of ["opened", "leaking", "contaminated", "damaged", "recalled", "temperature-sensitive", "expired", "unverified"]) {
    assert.equal(floorConditionDecision({ condition }).returnable, false, condition);
  }
  assert.equal(floorConditionDecision({ condition: "intact", temperatureStatus: "outside-limit" }).returnable, false);
  assert.equal(floorConditionDecision({ condition: "intact", conditionVerified: false }).returnable, false);
});

test("plain-English go-back route picks up a cart-local drop and verifies the exact original shelf slot", () => {
  const storeInventory = createStoreInventory();
  function run(command) {
    const intent = interpretStoreCommand(command);
    const { state, advance } = createStoreMission({ task: { ...intent, type: intent.action }, storeInventory });
    advance(3_600_000);
    assert(state.done, command);
    return state;
  }
  assert.equal(run("Get a carton of milk and put it on the floor right here").result, "complete");
  const placed = storeInventory.floorItems[0];
  const result = run("Run the go back route");
  assert.equal(result.result, "complete");
  assert.equal(result.pilotEvidence.rows[0].status, "verified");
  assert.deepEqual(result.pilotEvidence.rows[0].destination, { zoneId: placed.originZoneId, slot: placed.originSlot });
  assert(result.evidence.some(row => row.kind === "floor" && row.placementId === placed.placementId && row.identified));
  assert.equal(storeInventory.floorItems.length, 0);
  assert.equal(storeInventory.shelfVacancies.length, 0);
});

test("opening, closing, and interruption respect missing evidence and preserve any held cargo", () => {
  const { run, inventory } = fixture();
  const open = run("check-opening");
  assert.equal(open.status, "needs-review");
  assert.equal(open.evidence.rows.length, 3);
  assert.equal(open.evidence.rows.find(row => row.zoneId === "milk").coolerDoorOpen, true);
  assert.deepEqual(run("check-closing").calls.drives.at(-1), ["dock", "dock"]);
  inventory.carrying = { itemId: "milk", placementId: "floor-1", originZoneId: "milk", originSlot: 1, condition: "intact" };
  assert.equal(run("check-closing").calls.drives.some(([id]) => id === "dock"), false);
  assert.equal(run("review-interruption").evidence.rows[0].verifiedReturn, false);
  inventory.shelfVacancies = [{ zoneId: "milk", itemId: "milk", slot: 1 }];
  assert.equal(run("review-interruption").evidence.rows[0].verifiedReturn, true);
  assert.equal(inventory.carrying.placementId, "floor-1");
});

test("shift handoff includes unresolved custody and inspection issues with attributed acknowledgment", () => {
  const { run, sample } = fixture();
  run("approve-exception-handoff", { ref: "DAMAGE-42" });
  const result = run("handoff-shift-issues");
  assert.equal(result.status, "needs-review");
  assert.equal(result.evidence.acknowledged, true);
  assert(result.evidence.outstanding.find(row => row.zoneId === "stockroom").checks.some(note => note.includes("DAMAGE-42")));
  assert.equal(sample.shiftHandoffs[0].recipient, "Shift lead");
  const noAck = fixture({ acknowledged: false });
  assert.equal(noAck.run("handoff-shift-issues", { zoneId: "milk" }).evidence.acknowledged, false);
  assert.equal(noAck.sample.shiftHandoffs.length, 0);
});
