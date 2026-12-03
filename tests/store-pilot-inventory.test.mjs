import assert from "node:assert/strict";
import { test } from "node:test";
import { capture } from "../web/autonomy/vision.js";
import { interpretStoreCommand } from "../web/store/commands.js";
import { occupiedShelfSlots, removeShelfUnit } from "../web/store/inventory.js";
import { createStoreInventory, createStoreMission } from "../web/store/mission.js";
import { pilotCatalogByBarcode, pilotReserveUnits } from "../web/store/pilot-inventory.js";

const oats = "rolled-oats";
const aisle = "aisle-08";

function mission(sentence, storeInventory, captureFrame) {
  const intent = interpretStoreCommand(sentence);
  assert.equal(intent.action, "pilot", sentence);
  const { operation, itemId, zoneId, ref, qty } = intent;
  return createStoreMission({ task: { type: "pilot", operation, itemId, zoneId, ref, qty }, storeInventory, captureFrame });
}

function run(sentence, storeInventory = createStoreInventory(), captureFrame) {
  const { state, advance } = mission(sentence, storeInventory, captureFrame);
  advance(3_600_000);
  assert.equal(state.done, true, sentence);
  return state;
}

test("exact lookup visits the shelf, endcap and alternate reserve bins and distinguishes zero from unverified", () => {
  const state = run("Find all displays for oats");
  assert.equal(state.result, "complete");
  const rows = state.pilotEvidence.rows;
  assert.deepEqual(Object.fromEntries(rows.map(row => [row.locationId, row.visibleUnits])), {
    "aisle-08": 2, "aisle-08-endcap": 1, "stock-pallet-a": 0, "stock-pallet-b": 2,
  });
  assert(rows.every(row => state.visited.includes(row.locationId) && row.itemId === oats && row.source === "virtual camera"));
  assert.equal(rows.find(row => row.locationId === "stock-pallet-b").unitsPerCase, 2);
  assert.equal(rows.find(row => row.locationId === "stock-pallet-b").fullCases, 1);

  const missing = run("Find stock across the store for 2 percent milk");
  assert.equal(missing.result, "needs-review");
  assert(missing.pilotEvidence.rows.every(row => row.itemId === "2-percent-milk"));
  assert(missing.pilotEvidence.rows.some(row => row.kind === "reserve" && row.visibleUnits === null && row.source === "unavailable"));
});

test("the cycle count retains a previous reading and the reconciliation flags a camera-versus-ledger mismatch", () => {
  const inventory = createStoreInventory();
  run("Cycle count whole grain oats", inventory);
  assert(removeShelfUnit(inventory, aisle, oats, 1));
  const after = run("Cycle count whole grain oats", inventory).pilotEvidence.rows.find(row => row.locationId === aisle);
  assert.equal(after.previous.visibleUnits, 2);
  assert.equal(after.visibleUnits, 1);

  const fixture = labels => labels[0] === "ST:BAY:AISLE-08" ? capture([labels[0], "ST:LOC:EMPTY-1", "ST:LOC:EMPTY-2"]) : capture(labels);
  const mismatch = run("Reconcile stock for oats", inventory, fixture);
  assert.equal(mismatch.result, "needs-review");
  assert.equal(mismatch.pilotEvidence.discrepancies, 1);
  assert.equal(mismatch.pilotEvidence.rows.find(row => row.locationId === aisle).variance, -1);
});

test("shelf audits distinguish a vacant facing, wrong SKU, wrong price and missing promotion", () => {
  const inventory = createStoreInventory();
  assert(removeShelfUnit(inventory, aisle, oats, 2));
  const wrongSku = labels => labels[0] === "ST:BAY:AISLE-08" ? capture([labels[0], "ST:SKU:BROWN-RICE", labels[2]]) : capture(labels);
  const layout = run("Check the planogram in Aisle 8", inventory, wrongSku);
  assert.equal(layout.result, "needs-review");
  assert.deepEqual(layout.pilotEvidence.rows.find(row => row.locationId === aisle).exceptions, [
    { slot: 1, issue: "unexpected label", label: "ST:SKU:BROWN-RICE" }, { slot: 2, issue: "empty facing" },
  ]);
  const prices = run("Verify shelf prices in Aisle 8", inventory);
  assert.equal(prices.result, "needs-review");
  assert.equal(prices.pilotEvidence.rows[0].outcome, "mismatch");
  assert.equal(prices.pilotEvidence.rows[0].observed, "349");
  assert.equal(prices.pilotEvidence.rows[0].expected, "329");
  const promotion = run("Check the promotion in Aisle 8", inventory);
  assert.equal(promotion.result, "needs-review");
  assert.equal(promotion.pilotEvidence.rows[0].observed, "absent");
  assert.equal(promotion.pilotEvidence.rows[0].expected, "present");
});

test("prioritization uses verified reserve capacity and does not assume an unseeded source", () => {
  const inventory = createStoreInventory();
  assert(removeShelfUnit(inventory, aisle, oats, 1));
  assert(removeShelfUnit(inventory, aisle, oats, 2));
  assert(removeShelfUnit(inventory, "milk", "2-percent-milk", 1));
  const state = run("Show replenishment priorities", inventory);
  const { proposals } = state.pilotEvidence;
  assert.equal(state.result, "needs-review");
  assert.equal(proposals[0].itemId, oats);
  assert.equal(proposals[0].priority, "empty shelf");
  assert.equal(proposals[0].proposedUnits, 2);
  const milk = proposals.find(row => row.itemId === "2-percent-milk");
  assert.equal(milk.reserveLocation, null);
  assert.equal(milk.proposedUnits, 0);
  assert.equal(pilotReserveUnits(inventory, oats), 2);
});

test("restock verifies each exact placement and conserves the simulated shelf and reserve inventory", () => {
  const inventory = createStoreInventory();
  assert(removeShelfUnit(inventory, aisle, oats, 1));
  assert(removeShelfUnit(inventory, aisle, oats, 2));
  const completed = run("Restock two units of oats", inventory);
  assert.equal(completed.result, "complete");
  const { shelfBefore, shelfAfter, transfers } = completed.pilotEvidence;
  assert.equal(shelfBefore.visibleUnits, 0);
  assert.equal(shelfAfter.visibleUnits, 2);
  assert.deepEqual(transfers.map(row => [row.slot, row.reserveBefore, row.reserveAfter, row.afterUnits]), [[1, 2, 1, 1], [2, 1, 0, 2]]);
  assert.deepEqual(occupiedShelfSlots(inventory, aisle, oats), [1, 2]);
  assert.equal(pilotReserveUnits(inventory, oats), 0);
  assert.equal(inventory.carrying, null);
  assert(completed.evidence.filter(row => row.kind === "restock-pickup").every(row => row.identified && row.toteId === "PILOT-TOTE-01"));
  const verified = run("Verify restock for oats in Aisle 8", inventory);
  assert.equal(verified.result, "complete");
  assert.equal(verified.pilotEvidence.transfer.units, 2);
});

test("stock movement holds a loaded sample on route or shelf failure and can finish from its checked state", () => {
  const inventory = createStoreInventory();
  assert(removeShelfUnit(inventory, aisle, oats, 1));
  let checks = 0;
  const unreadableDestination = labels => labels[0] === "ST:BAY:AISLE-08" && ++checks === 2 ? capture(labels, { occluded: true }) : capture(labels);
  const stalled = run("Restock oats in Aisle 8", inventory, unreadableDestination);
  assert.equal(stalled.result, "needs-review");
  assert.equal(stalled.pilotEvidence.transfers.length, 0);
  assert.equal(inventory.carrying.itemId, oats);
  assert.equal(pilotReserveUnits(inventory, oats), 1);
  assert.deepEqual(occupiedShelfSlots(inventory, aisle, oats), [2]);
  const resumed = run("Restock oats in Aisle 8", inventory);
  assert.equal(resumed.result, "complete");
  assert.equal(resumed.pilotEvidence.transfers.length, 1);
  assert.equal(inventory.carrying, null);
  assert.equal(pilotReserveUnits(inventory, oats), 1);
  assert.deepEqual(occupiedShelfSlots(inventory, aisle, oats), [1, 2]);
});

test("reissuing a restock after its slot scan was blocked verifies the receipt and finishes only the original remaining units", () => {
  const inventory = createStoreInventory();
  assert(removeShelfUnit(inventory, aisle, oats, 1));
  assert(removeShelfUnit(inventory, aisle, oats, 2));
  let checks = 0;
  const blockAfterPlacement = labels => labels[0] === "ST:BAY:AISLE-08" && ++checks === 3 ? capture(labels, { occluded: true }) : capture(labels);
  const stalled = run("Restock two units of oats", inventory, blockAfterPlacement);
  assert.equal(stalled.result, "needs-review");
  assert.equal(stalled.pilotEvidence.transfers.length, 0);
  assert.equal(inventory.carrying, null);
  assert.equal(inventory.pilot.pendingRestockVerification.slotReceipt.slot, 1);
  assert.equal(pilotReserveUnits(inventory, oats), 1);
  assert.deepEqual(occupiedShelfSlots(inventory, aisle, oats), [1]);

  const resumed = run("Restock two units of oats", inventory);
  assert.equal(resumed.result, "complete");
  assert.deepEqual(resumed.pilotEvidence.transfers.map(transfer => transfer.slot), [1, 2]);
  assert.equal(resumed.evidence.filter(row => row.kind === "restock-pickup").length, 1);
  assert.equal(inventory.pilot.pendingRestockVerification, null);
  assert.equal(pilotReserveUnits(inventory, oats), 0);
});

test("wrong-tote pickup and an unreadable search leave quantities unverified or unchanged as appropriate", () => {
  const inventory = createStoreInventory();
  assert(removeShelfUnit(inventory, aisle, oats, 1));
  const wrongTote = labels => labels[1] === "ST:TOTE:PILOT-TOTE-01" ? capture([labels[0], "ST:TOTE:T02", labels[2]]) : capture(labels);
  const blocked = run("Restock oats in Aisle 8", inventory, wrongTote);
  assert.equal(blocked.result, "needs-review");
  assert.equal(blocked.evidence.find(row => row.kind === "restock-pickup").identified, false);
  assert.equal(pilotReserveUnits(inventory, oats), 2);
  assert.equal(inventory.carrying, null);
  assert.deepEqual(occupiedShelfSlots(inventory, aisle, oats), [2]);

  const search = run("Find all displays for oats", inventory, labels => capture(labels, { occluded: true }));
  assert.equal(search.result, "needs-review");
  assert.equal(search.pilotEvidence.verifiedLocations, 0);
  assert(search.pilotEvidence.rows.every(row => row.visibleUnits === null));
  assert.match(search.resultSummary, /couldn’t verify any locations/i);
});

test("the registered numeric catalog resolves exact products, preserves variants, and retains each verified camera frame", () => {
  const product = pilotCatalogByBarcode("0291042600031");
  assert.deepEqual(product, { itemId: "2-percent-milk", barcode: "0291042600031", variant: "2% reduced-fat milk", size: "1 L", packCount: 1 });
  assert.equal(pilotCatalogByBarcode("0291042600032"), null);
  assert.equal(interpretStoreCommand("Find barcode 0291042600032").action, "unsupported");
  const state = run("Find barcode 0291042600031");
  assert.equal(state.pilotEvidence.product.itemId, "2-percent-milk");
  assert(state.pilotEvidence.rows.every(row => row.itemId === product.itemId));
  const verified = state.pilotEvidence.rows.find(row => row.locationId === "milk");
  assert.equal(verified.cameraImage.width, 99);
  assert.equal(verified.cameraImage.darkPixels.length, Math.ceil(verified.cameraImage.width * verified.cameraImage.height / 4));
  assert.match(verified.cameraImage.darkPixels, /[^0]/);
});

test("evidence-backed recount checks exact discrepancies and keeps earlier evidence", () => {
  const inventory = createStoreInventory();
  const mismatch = labels => labels[0] === "ST:BAY:AISLE-08" ? capture([labels[0], labels[1], "ST:LOC:EMPTY-2"]) : capture(labels);
  const before = run("Reconcile stock for oats", inventory, mismatch);
  assert.equal(before.pilotEvidence.discrepancies, 1);
  const recount = run("Recount discrepancies for oats", inventory);
  assert.equal(recount.result, "complete");
  assert.deepEqual(recount.pilotEvidence.rows.map(row => [row.locationId, row.previousDiscrepancy.variance, row.variance]), [[aisle, -1, 0]]);
  const history = run("Show stock count history for oats", inventory);
  assert.deepEqual(history.pilotEvidence.rows.filter(row => row.locationId === aisle).map(row => [row.sequence, row.visibleUnits]), [[1, 1], [2, 2]]);
  assert.deepEqual(history.pilotEvidence.pending, []);
});

test("wrong-slot search reports exact and unknown observations and only corrects a verified, vacant destination", () => {
  const inventory = createStoreInventory();
  const unknown = labels => labels[0] === "ST:BAY:AISLE-08" && labels.length === 3
    ? capture([labels[0], "ST:SKU:UNTRACKED", labels[2]]) : capture(labels);
  const found = run("Find misplaced merchandise across the sales floor", inventory, unknown);
  assert(found.pilotEvidence.rows.some(row => row.itemId === null && row.skuLabel === "ST:SKU:UNTRACKED" && row.status === "associate review"));
  assert(found.pilotEvidence.rows.some(row => row.id === "MISPLACED-103" && row.verified));
  assert.equal(run("Return misplaced item MISPLACED-101 to its shelf", inventory).result, "needs-review");
  assert.equal(run("Return misplaced item MISPLACED-102 to its shelf", inventory).result, "needs-review");
  assert.equal(inventory.carrying, null);
  const returned = run("Return misplaced item MISPLACED-103 to its shelf", inventory);
  assert.equal(returned.result, "complete");
  assert.equal(returned.pilotEvidence.rows[0].placement.slot, 1);
  assert.equal(inventory.pilot.displayUnits["toys-endcap"], 1);
  assert.equal(run("Return misplaced item MISPLACED-103 to its shelf", inventory).result, "needs-review");
  assert.equal(inventory.pilot.displayUnits["toys-endcap"], 1);
});

test("endcap and promotion replenishment preserve exact shelf counts, source inventory, and route allocations", () => {
  for (const sentence of ["Restock the endcap with jigsaw puzzles", "Replenish the jigsaw puzzle promotion"]) {
    const inventory = createStoreInventory();
    const planned = run("Plan replenishment routes", inventory);
    assert(planned.pilotEvidence.routePlan.some(plan => plan.sourceId === "stock-pallet-c"
      && plan.stops.some(stop => stop.destinationId === "toys-endcap" && stop.trips === 1)));
    const promoted = run(sentence, inventory);
    assert.equal(promoted.result, "complete", promoted.resultSummary);
    assert.equal(promoted.pilotEvidence.shelfAfter.locationId, "toys-endcap");
    assert.equal(promoted.pilotEvidence.shelfAfter.visibleUnits, 1);
    assert.equal(pilotReserveUnits(inventory, "puzzle", "stock-pallet-c"), 0);
    assert.deepEqual(occupiedShelfSlots(inventory, "toys", "puzzle"), [1, 2]);
    const verified = run("Verify restock for jigsaw puzzle", inventory);
    assert.equal(verified.pilotEvidence.transfer.transfer.destination, "toys-endcap");
  }
});

test("an interrupted restock declines a changed amount and can return the loaded unit to its exact reserve bin", () => {
  const inventory = createStoreInventory();
  assert(removeShelfUnit(inventory, aisle, oats, 1));
  assert(removeShelfUnit(inventory, aisle, oats, 2));
  let scans = 0;
  const blockSecondShelfRead = labels => labels[0] === "ST:BAY:AISLE-08" && ++scans === 2 ? capture(labels, { occluded: true }) : capture(labels);
  const interrupted = run("Restock two units of oats", inventory, blockSecondShelfRead);
  assert.equal(interrupted.result, "needs-review");
  assert.equal(inventory.carrying.itemId, oats);
  const changed = run("Restock one unit of oats", inventory);
  assert.equal(changed.result, "needs-review");
  assert.match(changed.resultSummary, /interrupted restock was for 2 units/);
  assert.equal(inventory.carrying.itemId, oats);
  assert.deepEqual(occupiedShelfSlots(inventory, aisle, oats), []);
  assert.equal(pilotReserveUnits(inventory, oats), 1);
  const returned = run("Return the leftover restock unit to reserve", inventory);
  assert.equal(returned.result, "complete", returned.resultSummary);
  assert.equal(returned.pilotEvidence.receipt.toteId, "PILOT-TOTE-01");
  assert.equal(returned.pilotEvidence.receipt.binId, "stock-pallet-b");
  assert.equal(pilotReserveUnits(inventory, oats), 2);
  assert.equal(inventory.carrying, null);
});

test("a separate receipt verification preserves the original interrupted restock progress", () => {
  const inventory = createStoreInventory();
  assert(removeShelfUnit(inventory, aisle, oats, 1));
  assert(removeShelfUnit(inventory, aisle, oats, 2));
  let scans = 0;
  const blockPlacementCheck = labels => labels[0] === "ST:BAY:AISLE-08" && ++scans === 3 ? capture(labels, { occluded: true }) : capture(labels);
  assert.equal(run("Restock two units of oats", inventory, blockPlacementCheck).result, "needs-review");
  assert.equal(run("Verify restock for oats in Aisle 8", inventory).result, "needs-review");
  const resumed = run("Restock two units of oats", inventory);
  assert.equal(resumed.result, "complete", resumed.resultSummary);
  assert.equal(resumed.pilotEvidence.shelfBefore.visibleUnits, 0);
  assert.deepEqual(resumed.pilotEvidence.transfers.map(row => row.slot), [1, 2]);
  assert.equal(pilotReserveUnits(inventory, oats), 0);
});

test("overstock placement stays pending on a failed rescan and cannot be deposited twice", () => {
  const inventory = createStoreInventory();
  let bins = 0;
  const unreadable = labels => labels[0] === "ST:BAY:STOCK-PALLET-C" && ++bins === 3 ? capture(labels, { occluded: true }) : capture(labels);
  const interrupted = run("Return jigsaw puzzle overstock to reserve", inventory, unreadable);
  assert.equal(interrupted.result, "needs-review");
  assert.equal(inventory.pilot.pendingReserveReturn.binId, "stock-pallet-c");
  assert.equal(pilotReserveUnits(inventory, "puzzle", "stock-pallet-c"), 2);
  assert.equal(inventory.carrying, null);
  const returned = run("Return jigsaw puzzle overstock to reserve", inventory);
  assert.equal(returned.result, "complete", returned.resultSummary);
  assert.equal(inventory.pilot.pendingReserveReturn, null);
  assert.equal(pilotReserveUnits(inventory, "puzzle", "stock-pallet-c"), 2);
  assert.match(run("Return jigsaw puzzle overstock to reserve", inventory).resultSummary, /No tagged overstock/);
  assert.equal(pilotReserveUnits(inventory, "puzzle", "stock-pallet-c"), 2);
});
