import assert from "node:assert/strict";
import { test } from "node:test";
import { capture, shelfEvidence } from "../web/autonomy/vision.js";
import { createStoreInventory, occupiedShelfSlots, removeShelfUnit } from "../web/store/inventory.js";
import { createPilotOpsState, opsOperations, runPilotOps } from "../web/store/pilot-ops.js";

function harness({ secondary = false } = {}) {
  const inventory = createStoreInventory();
  const ledger = createPilotOpsState();
  inventory.pilot = { ops: ledger };
  const targets = new Map(Object.entries({ dock: "Service dock", stockroom: "Reserve stockroom", "customer-service": "Customer Service", "aisle-08": "Aisle 08", electronics: "Electronics", milk: "Milk cooler", registers: "Checkout" }).map(([id, name]) => [id, { id, name }]));
  if (secondary) {
    targets.get("aisle-08").rect = [0, 0, 3, 2];
    targets.set("dairy", { id: "dairy", name: "Dairy", rect: [4, 0, 3, 2] });
  }
  const items = new Map(Object.entries({ "rolled-oats": "Whole grain oats", milk: "Whole milk", "2-percent-milk": "2% milk", "skim-milk": "Skim milk", "rechargeable-aa": "Rechargeable AA batteries" }).map(([id, label]) => [id, { sku: id.toUpperCase(), label }]));
  const productLocations = [["rolled-oats", "aisle-08"], ["milk", "milk"], ["2-percent-milk", "milk"], ["skim-milk", "milk"], ["rechargeable-aa", "electronics"]].map(([itemId, zone]) => ({ itemId, item: items.get(itemId), target: targets.get(zone) }));
  const blocked = new Set();
  const privateOnly = new Set(["stockroom"]);
  const notifications = [];
  const options = { captureFrame: capture, acknowledgmentRecipient: null };

  function start(operation, args = {}) {
    const pending = [];
    const log = [];
    const state = { elapsed: 950, visited: [], stage: 0, counters: { stock: 0 }, checks: {}, evidence: [], focus: targets.get("dock") };
    let result;
    const enqueue = (label, next, duration = 600) => pending.push({ label, run: () => { state.elapsed += duration; next(); } });
    const ctx = {
      state, storeInventory: inventory, items, targets, productLocations, dock: targets.get("dock"), captureFrame: options.captureFrame,
      planRoute(target, options) {
        return blocked.has(target.id) || (options?.publicOnly && privateOnly.has(target.id)) ? null : [[0, 0], [1, 0]];
      },
      drive(target, after, phase, fail, options) {
        enqueue("drive", () => {
          if (blocked.has(target.id) || (options?.publicOnly && privateOnly.has(target.id))) return fail();
          state.focus = target;
          after();
        });
      },
      scan(target, item, after, { initialQty = 2, onUnverified } = {}) {
        enqueue("scan", () => {
          const bayLabel = `ST:BAY:${target.id.toUpperCase()}`;
          const occupied = item && occupiedShelfSlots(inventory, target.id, item.sku.toLowerCase(), initialQty);
          const labels = [bayLabel, ...(item ? [1, 2].map(slot => occupied.includes(slot) ? `ST:SKU:${item.sku}` : `ST:LOC:EMPTY-${slot}`) : [])];
          state.frame = options.captureFrame(labels);
          if (!labels.every((label, index) => state.frame.detections.some(hit => index === hit.index && label === hit.value))) {
            if (onUnverified) return onUnverified();
            result = { status: "needs-review", message: "Scan was unverified" };
            return;
          }
          after(shelfEvidence(state.frame, state.elapsed));
        });
      },
      wait(label, phase, duration, next) { enqueue(label, next, duration); },
      notify(asset, message, next, reply, channel, recipient) {
        enqueue("acknowledgment", () => {
          notifications.push({ asset: asset.label, recipient });
          state.payload = { status: "acknowledged", recipient: options.acknowledgmentRecipient ?? recipient ?? "Jordan" };
          next();
        });
      },
      record(message) { log.push(message); },
      finish(message, status, evidence) { result = { message, status, evidence }; },
    };
    runPilotOps(operation, { ref: null, itemId: null, zoneId: null, qty: null, ...args }, ctx);
    return {
      state,
      step() { pending.shift()?.run(); },
      until(predicate) { for (let i = 0; !predicate() && pending.length && i < 150; i++) pending.shift().run(); },
      run() {
        this.until(() => result);
        assert(result, `${operation} must finalize the mission`);
        return result;
      },
    };
  }

  return { ledger, blocked, privateOnly, notifications, inventory, options, start, run: (operation, args) => start(operation, args).run() };
}

test("receiving compares independently seeded tags and quantities before posting once", () => {
  const { run, ledger } = harness();
  assert.equal(run("receiving-audit", { ref: "SHIP-101" }).evidence.verifiedCases.length, 2);
  assert.equal(ledger.containers.some(asset => asset.id === "CASE-101A"), false);
  const receipt = run("receive-shipment", { ref: "SHIP-101" });
  assert.equal(receipt.evidence.posted, true);
  assert.match(receipt.message, /10 sellable units/);
  const previous = ledger.containers.length;
  assert.match(run("receive-shipment", { ref: "SHIP-101" }).message, /already received/);
  assert.equal(ledger.containers.length, previous);
  assert.equal(run("locate-container", { ref: "CASE-101A" }).evidence.asset.manifestId, "SHIP-101");
});

test("receiving holds missing, wrong, extra, damaged, duplicate, and unreadable evidence", () => {
  const { run, ledger, options } = harness();
  const failures = run("receive-shipment", { ref: "SHIP-102" });
  assert.equal(failures.status, "needs-review");
  assert.equal(failures.evidence.posted, false);
  assert.deepEqual(new Set(failures.evidence.exceptions.map(row => row.reason)), new Set(["quantity mismatch", "unreadable or wrong SKU", "condition review", "missing", "unexpected case"]));
  assert(!ledger.containers.some(row => row.manifestId === "SHIP-102"));
  ledger.manifests[1].observed.push({ ...ledger.manifests[1].observed[0] });
  assert(run("receiving-audit", { ref: "SHIP-102" }).evidence.exceptions.some(row => row.reason === "duplicate"));
  options.captureFrame = labels => capture(labels, { occluded: true });
  assert.equal(run("receive-shipment", { ref: "SHIP-101" }).status, "needs-review");
  assert(!ledger.containers.some(row => row.manifestId === "SHIP-101"));
});

test("a blocked or interrupted container transfer preserves custody until verified arrival and acknowledgment", () => {
  const { run, start, blocked, inventory, ledger } = harness();
  blocked.add("stockroom");
  assert.equal(run("transfer-container", { ref: "TOTE-101", zoneId: "stockroom" }).status, "needs-review");
  const asset = ledger.containers.find(row => row.id === "TOTE-101");
  assert.equal(asset.zoneId, null);
  assert.equal(asset.status, "in transit");
  assert.equal(inventory.carrying.assetId, asset.id);
  assert.match(run("locate-container", { ref: asset.id }).message, /verified arrival yet/);
  assert.equal(run("transfer-container", { ref: asset.id, zoneId: "electronics" }).status, "needs-review");
  blocked.clear();
  const receipt = run("transfer-container", { ref: asset.id, zoneId: "stockroom" }).evidence.receipt;
  assert.deepEqual([receipt.from, receipt.to, asset.zoneId], ["dock", "stockroom", "stockroom"]);
  assert.equal(inventory.carrying, null);
  assert.equal(asset.status, "awaiting handoff");
  const ack = start("confirm-handoff", { ref: asset.id });
  ack.step();
  ack.step();
  assert.equal(asset.status, "awaiting handoff");
  assert.match(ack.run().message, /Jordan confirmed/);
  assert.equal(asset.status, "staged");
  assert.deepEqual(ledger.events.filter(row => row.assetId === asset.id).map(row => row.kind), ["picked-up", "arrived", "handoff"]);
});

test("wrong manifest contents, oversized loads, and nonempty totes cannot be transferred by the wrong workflow", () => {
  const { run, ledger, inventory } = harness();
  assert.match(run("locate-container", { ref: "JACK-101" }).message, /parked/);
  assert.equal(run("transfer-container", { ref: "PALLET-101", zoneId: "stockroom" }).status, "needs-review");
  assert.equal(run("return-container", { ref: "TOTE-101" }).status, "needs-review");
  const asset = ledger.containers.find(row => row.id === "TOTE-101");
  asset.observedQty = 1;
  assert.equal(run("transfer-container", { ref: asset.id, zoneId: "stockroom" }).status, "needs-review");
  assert.equal(asset.zoneId, "dock");
  assert.equal(inventory.carrying, null);
  assert.match(run("return-container", { ref: "TOTE-103" }).message, /Service dock/);
});

test("staging reports known occupancy, expired dwell, and unreadable tags separately", () => {
  const { run, ledger } = harness();
  run("transfer-container", { ref: "TOTE-101", zoneId: "stockroom" });
  ledger.clockMs += 6 * 60_000;
  ledger.containers.find(row => row.id === "TOTE-102").barcode = null;
  const stage = run("staging-audit", { zoneId: "stockroom" });
  assert.equal(stage.evidence.pendingHandoffs, 1);
  assert.deepEqual(stage.evidence.overdue, ["TOTE-101"]);
  assert.equal(stage.evidence.inspected.find(row => row.id === "TOTE-102").identified, false);
  assert.equal(stage.evidence.inspected.find(row => row.id === "TOTE-104").stagedForMs, null);
  assert.equal(stage.status, "needs-review");
});

test("order picking consumes verified shelf units once and stages only in the assigned bay", () => {
  const { inventory, run, start } = harness();
  assert.equal(run("stage-order", { ref: "ORDER-101" }).status, "needs-review");
  const picking = start("pick-order", { ref: "ORDER-101" });
  picking.until(() => inventory.carrying?.opsOrderId === "ORDER-101");
  assert.equal(inventory.shelfVacancies.length, 1);
  const picked = run("pick-order", { ref: "ORDER-101" });
  assert.match(picked.message, /verified 2 units/);
  assert.equal(inventory.shelfVacancies.length, 2);
  assert.equal(run("stage-order", { ref: "ORDER-101", zoneId: "electronics" }).status, "needs-review");
  assert.equal(run("stage-order", { ref: "ORDER-101", zoneId: "customer-service" }).status, "complete");
  assert.equal(run("fulfillment-status", { ref: "ORDER-101" }).evidence.status, "staged");
  assert.match(run("pick-order", { ref: "ORDER-101" }).message, /No additional merchandise/);
  assert.equal(inventory.shelfVacancies.length, 2);
});

test("approved reserve totes can fulfill a short shelf, and unapproved substitutions are rejected", () => {
  const seeded = harness();
  removeShelfUnit(seeded.inventory, "aisle-08", "rolled-oats", 1);
  removeShelfUnit(seeded.inventory, "aisle-08", "rolled-oats", 2);
  const filled = seeded.run("pick-order", { ref: "ORDER-101" });
  assert.equal(filled.status, "complete");
  assert.equal(filled.evidence.lines[0].picks[0].assetId, "TOTE-104");
  const { run, ledger, inventory } = harness();
  const partial = run("pick-order", { ref: "ORDER-102" });
  assert.equal(partial.status, "needs-review");
  assert.equal(partial.evidence.lines[0].picked, 2);
  assert.equal(run("stage-order", { ref: "ORDER-102" }).status, "needs-review");
  assert.deepEqual(run("suggest-substitution", { ref: "ORDER-102" }).evidence.options.map(row => row.itemId), ["2-percent-milk", "skim-milk"]);
  assert.equal(run("approve-substitution", { ref: "ORDER-102", itemId: "rolled-oats" }).status, "needs-review");
  assert.equal(ledger.orders[1].lines[0].substitute, null);
  assert.equal(run("approve-substitution", { ref: "ORDER-102", itemId: "2-percent-milk" }).status, "complete");
  assert.equal(run("pick-order", { ref: "ORDER-102" }).status, "complete");
  assert.equal(inventory.shelfVacancies.filter(row => row.itemId === "2-percent-milk").length, 1);
  assert.equal(run("stage-order", { ref: "ORDER-102" }).status, "complete");
});

test("associate requests preserve queue custody and reports remain snapshots", () => {
  const { start, run, ledger } = harness();
  const first = start("associate-request", { zoneId: "electronics" });
  assert.equal(ledger.requests[0].status, "open");
  assert.equal(run("associate-close", { ref: "REQ-1" }).status, "needs-review");
  assert.equal(first.run().evidence.request.status, "acknowledged");
  const before = run("shift-summary");
  assert.equal(run("associate-escalate", { ref: "REQ-1" }).evidence.request.status, "escalated");
  assert.equal(run("associate-ack", { ref: "REQ-1" }).evidence.request.status, "acknowledged");
  assert.equal(run("associate-close", { ref: "REQ-1" }).evidence.closure.operationalWorkVerified, false);
  assert.equal(run("shift-summary").evidence.outstanding.length, 0);
  assert.equal(before.evidence.outstanding[0].status, "acknowledged");
  assert.match(run("checkout-escalate").message, /Checkout/);
});

test("a customer guide scans the exact variant and checkout reports simulated station states", () => {
  const { run, inventory } = harness();
  removeShelfUnit(inventory, "milk", "2-percent-milk", 1);
  const guidance = run("customer-guide", { itemId: "2-percent-milk" });
  assert.equal(guidance.evidence.visibleUnits, 1);
  assert.equal(guidance.evidence.reserve, null);
  assert.deepEqual(run("checkout-assist").evidence.open, ["LANE-01"]);
  assert.equal(run("toString").status, "needs-review");
  assert.equal(run("receive-shipment", { ref: "SHIP-101", qty: 2 }).status, "needs-review");
  assert(Object.values(opsOperations).every(spec => spec.label && spec.examples.length));
});

test("receiving rejects inactive, empty, and duplicate expected manifests without posting a case", () => {
  const corruptions = [
    manifest => { manifest.status = "cancelled"; },
    manifest => { manifest.expected = []; manifest.observed = []; },
    manifest => { manifest.expected.push({ ...manifest.expected[0] }); },
  ];
  for (const corrupt of corruptions) {
    const { ledger, run } = harness();
    corrupt(ledger.manifests[0]);
    assert.equal(run("receive-shipment", { ref: "SHIP-101" }).status, "needs-review");
    assert(!ledger.containers.some(asset => asset.manifestId === "SHIP-101"));
  }
});

test("shipment trace keeps unposted, in-flight, and verified custody distinguishable", () => {
  const { ledger, run, blocked } = harness();
  const expected = run("trace-shipment", { ref: "CASE-101A" });
  assert.equal(expected.status, "needs-review");
  assert.equal(expected.evidence.lines[0].status, "receipt unverified");
  assert.equal(expected.evidence.lines[0].currentZoneId, null);
  run("receive-shipment", { ref: "SHIP-101" });
  blocked.add("stockroom");
  run("transfer-container", { ref: "CASE-101A", zoneId: "stockroom" });
  const trace = run("trace-shipment", { ref: "CASE-101A" }).evidence.lines[0];
  assert.deepEqual([trace.status, trace.currentZoneId, trace.lastVerifiedZoneId, trace.destinationZoneId], ["in transit", null, "dock", "stockroom"]);
  assert(trace.receivedAt > 0);
  blocked.clear();
  run("transfer-container", { ref: "CASE-101A", zoneId: "stockroom" });
  run("confirm-handoff", { ref: "CASE-101A" });
  const receipt = run("trace-shipment", { ref: "SHIP-101" });
  assert.equal(receipt.evidence.lines[0].currentZoneId, "stockroom");
  assert.deepEqual(receipt.evidence.lines[0].trail.map(row => row.kind), ["picked-up", "arrived", "handoff"]);
  assert.equal(receipt.evidence.lines[1].currentZoneId, "dock");
  assert.equal(ledger.containers.filter(asset => asset.manifestId === "SHIP-101").length, 2);
});

test("waiting stock and custody counts separate receiving, damage, holds, and unverified locations", () => {
  const { ledger, blocked, run } = harness();
  const dock = run("waiting-stock", { itemId: "rolled-oats", zoneId: "dock" });
  assert.equal(dock.status, "complete");
  assert(dock.evidence.observations.some(row => row.assetId === "PALLET-101" && row.verifiedUnits === 12));
  run("pick-order", { ref: "ORDER-101" });
  ledger.containers.find(asset => asset.id === "TOTE-101").condition = "damaged";
  ledger.containers.find(asset => asset.id === "PALLET-101").status = "on hold";
  blocked.add("stockroom");
  const custody = run("inventory-states", { itemId: "rolled-oats" });
  assert.equal(custody.status, "needs-review");
  assert.deepEqual(custody.evidence.inaccessible, ["stockroom"]);
  assert.deepEqual(custody.evidence.checkedZones, ["dock"]);
  assert.equal(custody.evidence.byState["reserved for an order"], 1);
  assert.equal(custody.evidence.byState.damaged, 1);
  assert.equal(custody.evidence.byState["on hold"], 1);
  assert.equal(custody.evidence.observations.find(row => row.assetId === "TOTE-104").verifiedUnits, null);
  assert.equal(run("transfer-container", { ref: "TOTE-101", zoneId: "electronics" }).status, "needs-review");
});

test("supply and equipment handoffs require prior approval and finish with the assigned virtual team", () => {
  const { run, ledger, blocked, notifications, options } = harness();
  const request = { ref: "SUPPLY-101", zoneId: "electronics" };
  assert.equal(run("deliver-supplies", request).status, "needs-review");
  assert.equal(run("transfer-container", request).status, "needs-review");
  assert.equal(run("approve-handoff", { ...request, zoneId: "registers" }).status, "needs-review");
  const approval = run("approve-handoff", request).evidence.approval;
  assert.equal(approval.recipient, "Electronics team");
  blocked.add("electronics");
  assert.equal(run("deliver-supplies", request).status, "needs-review");
  assert.equal(run("approve-handoff", { ...request, zoneId: "customer-service" }).status, "needs-review");
  assert.equal(notifications.length, 0);
  blocked.clear();
  options.acknowledgmentRecipient = "Front-end team";
  assert.equal(run("deliver-supplies", request).status, "needs-review");
  assert.equal(ledger.containers.find(asset => asset.id === request.ref).status, "awaiting handoff");
  options.acknowledgmentRecipient = null;
  const delivery = run("deliver-supplies", request);
  assert.equal(delivery.evidence.receipt.approvalSequence, approval.sequence);
  assert.deepEqual(notifications, Array.from({ length: 2 }, () => ({ asset: "SUPPLY-101", recipient: "Electronics team" })));
  assert.equal(run("deliver-supplies", request).evidence.receipt.sequence, delivery.evidence.receipt.sequence);
  assert.equal(ledger.events.filter(event => event.kind === "handoff" && event.assetId === request.ref).length, 1);
  assert.equal(run("approve-handoff", { ref: "JACK-101", zoneId: "electronics" }).status, "needs-review");
  assert.equal(run("approve-handoff", { ref: "SUPPLY-102", zoneId: "registers" }).status, "complete");
});

test("secondary-display order picking consumes the shared display state before resorting to reserve totes", () => {
  const { run, inventory } = harness({ secondary: true });
  removeShelfUnit(inventory, "aisle-08", "rolled-oats", 1);
  removeShelfUnit(inventory, "aisle-08", "rolled-oats", 2);
  const picked = run("pick-order", { ref: "ORDER-101" });
  assert.equal(picked.evidence.lines[0].picks[0].zoneId, "aisle-08-endcap");
  assert.equal(inventory.pilot.displayUnits["aisle-08-endcap"], 0);
  assert.equal(picked.evidence.lines[0].picks[0].assetId, null);
});

test("customer guidance follows a public path, scans exact alternatives, and never visits reserve", () => {
  const { run, start, privateOnly, inventory } = harness({ secondary: true });
  removeShelfUnit(inventory, "milk", "milk", 1);
  removeShelfUnit(inventory, "milk", "milk", 2);
  const secondDisplay = start("customer-guide", { itemId: "milk" });
  const guidance = secondDisplay.run();
  assert.equal(guidance.evidence.location, "dairy-secondary-cooler");
  assert.equal(guidance.evidence.accessibleRoute.verified, true);
  assert.equal(guidance.evidence.visibleUnits, 1);
  assert(!secondDisplay.state.visited.includes("stockroom"));
  privateOnly.add("milk");
  const restricted = run("customer-guide", { itemId: "skim-milk" });
  assert.equal(restricted.status, "needs-review");
  assert.equal(restricted.evidence.observations[0].reason, "no clear public route");
  assert.equal(run("guide-associate", { zoneId: "stockroom" }).evidence.team, "Stockroom team");
});

test("customer availability checks approved reserve and routes unresolved requests to the department", () => {
  const { run, inventory, notifications, options } = harness();
  for (const itemId of ["2-percent-milk", "skim-milk"]) {
    removeShelfUnit(inventory, "milk", itemId, 1);
    removeShelfUnit(inventory, "milk", itemId, 2);
  }
  const stocked = run("customer-availability", { itemId: "2-percent-milk" });
  assert.equal(stocked.status, "complete");
  assert.deepEqual([stocked.evidence.visibleUnits, stocked.evidence.reserveUnits], [0, 2]);
  assert.equal(stocked.evidence.reserve[0].locationId, "TOTE-102");
  assert.equal(notifications[0].recipient, "Dairy team");
  const unknown = run("customer-availability", { itemId: "skim-milk" });
  assert.equal(unknown.status, "needs-review");
  assert.equal(unknown.evidence.reserveUnits, null);
  options.captureFrame = labels => capture(labels, { occluded: true });
  const unreadable = run("customer-availability", { itemId: "2-percent-milk" });
  assert.equal(unreadable.status, "needs-review");
  assert.deepEqual([unreadable.evidence.visibleUnits, unreadable.evidence.reserveUnits], [null, null]);
  assert.equal(notifications.length, 2);
});

test("the open-work queue assigns roles and retains escalations through retries", () => {
  const { run, start, ledger, notifications } = harness();
  const active = start("associate-request", { zoneId: "electronics" });
  assert.equal(ledger.requests[0].assignedTo, "Electronics team");
  assert.equal(run("associate-escalate", { ref: "REQ-1" }).evidence.request.status, "escalated");
  assert.equal(active.run().evidence.request.status, "escalated");
  assert.equal(run("associate-request", { zoneId: "electronics" }).evidence.request.id, "REQ-1");
  assert.equal(notifications.length, 1);
  const queue = run("open-work", { zoneId: "electronics" }).evidence;
  assert.equal(queue.total, 1);
  assert.deepEqual([queue.tasks[0].id, queue.tasks[0].assignee, queue.tasks[0].priority], ["REQ-1", "Virtual shift lead", 1]);
  assert.equal(run("associate-close", { ref: "REQ-1" }).evidence.closure.operationalWorkVerified, false);
  assert.equal(run("open-work", { zoneId: "electronics" }).evidence.total, 0);
});

test("the shift lead handles unavailable departments and sees verified open evidence from other workflows", () => {
  const { run, ledger, notifications, inventory } = harness();
  ledger.unavailableTeams.push("Electronics team");
  const request = run("associate-request", { zoneId: "electronics" });
  assert.equal(request.evidence.request.status, "escalated");
  assert.equal(notifications[0].recipient, "Virtual shift lead");
  inventory.pilot.exceptions = { reported: [{ id: "FIX-E1", zoneId: "electronics" }] };
  inventory.pilot.stockDiscrepancies = { aa: { itemId: "rechargeable-aa", locationId: "electronics", zoneId: "electronics" } };
  inventory.pilot.pendingRestockVerification = { slotReceipt: { destination: "electronics" } };
  const queue = run("open-work", { zoneId: "electronics" }).evidence;
  assert.deepEqual(queue.tasks.map(row => row.id), ["FIX-E1", "PILOT-TOTE-01", "REQ-1", "electronics/rechargeable-aa"]);
});
