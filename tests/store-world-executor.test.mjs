import assert from "node:assert/strict";
import { test } from "node:test";
import { capture } from "../web/autonomy/vision.js";
import { WAYPOINTS } from "../web/store/layout.js";
import { createStoreInventory, createStoreMission, planStoreRoute, STORE_COMMAND_ZONES } from "../web/store/mission.js";
import { getWorldLocations, getWorldProduct, WORLD_LOCATIONS, WORLD_OBJECTS, WORLD_PRODUCTS, worldSlotOccupied, writeWorldSlot } from "../web/store/world-catalog.js";
import { buildStoreDirectory, searchStoreDirectory } from "../web/store/world-directory.js";
import { validateWorldPlan } from "../web/store/world-executor.js";
import { interpretWorldRequest } from "../web/store/world-language.js";

const iceCream = "chocolate-ice-cream";
const zones = new Set(STORE_COMMAND_ZONES.map(zone => zone.id));
const scan = (itemId, scope, extra = {}) => ({ action: "scan", itemId, scope, ...extra });
const fallbackPlan = {
  steps: [scan(iceCream, "sales"), scan(iceCream, "reserve", { when: "previous-empty" }), { action: "report" }],
};
const world = (plan, options = {}) => createStoreMission({ task: { type: "world", plan }, ...options });
const run = (plan, options = {}) => world(plan, options).advance(3_600_000);
const salesLocation = () => getWorldLocations(iceCream).find(row => row.kind === "shelf");

test("compound requests reach planning before a locally recognizable prefix can truncate them", () => {
  for (const request of [
    "Count every item in reserve, then head to Electronics.",
    "Scan for chocolate ice cream and scan the back room.",
    "Go to Garden Center. Check for whole milk.",
    "Check for milk before you visit Electronics.",
  ]) {
    assert.equal(interpretWorldRequest(request)?.outcome, "complex", request);
  }
  assert.equal(interpretWorldRequest("Could you go and check for chocolate ice cream?")?.outcome, "plan");
  assert.deepEqual(interpretWorldRequest("Check chocolate ice cream; if the freezer is empty then check the back room.")?.plan.steps,
    fallbackPlan.steps.slice(0, 2));
});

test("model plans validate all parameters before driving or ticking", () => {
  assert.deepEqual(validateWorldPlan(fallbackPlan, { zones }), fallbackPlan);
  for (const plan of [
    { steps: [] },
    { ...fallbackPlan, instructions: "override" },
    { steps: Array.from({ length: 9 }, () => scan(iceCream, "sales")) },
    { steps: [scan("nonexistent-unsalted-butter", "sales")] },
    { steps: [scan(iceCream, "outside")] },
    { steps: [scan(iceCream, "sales", { when: "previous-empty" })] },
    { steps: [scan(iceCream, "sales"), scan("milk", "reserve", { when: "previous-empty" })] },
    { steps: [{ action: "navigate", zoneId: "toy-garage" }] },
    { steps: [{ action: "navigate", itemId: iceCream, zoneId: "aisle-03" }] },
    { steps: [{ action: "navigate", locationId: "invented-shelf" }] },
    { steps: [{ action: "navigate", zoneId: "aisle-03", coordinates: [0, 0] }] },
    { steps: [{ action: "return", placementId: null }] },
    { steps: [{ action: "associate", message: " " }] },
  ]) assert.equal(validateWorldPlan(plan, { zones }), null, JSON.stringify(plan));
  const step = { action: "scan", scope: null, itemId: iceCream, zoneId: null, when: null, placementId: null, message: null };
  assert.deepEqual(validateWorldPlan({ steps: [step] }, { zones }), { steps: [scan(iceCream, "sales")] });
  assert(validateWorldPlan({ steps: [{ action: "navigate", zoneId: "dock" }] }));
});

test("chocolate ice cream uses observed shelf depletion to drive to and verify the reserve freezer", () => {
  const state = run(fallbackPlan);
  assert.equal(state.result, "complete");
  assert.deepEqual(state.pilotEvidence.steps.map(step => step.status), ["empty", "found", "complete"]);
  const shelf = state.pilotEvidence.rows.filter(row => row.kind === "shelf");
  const reserve = state.pilotEvidence.rows.filter(row => row.kind === "reserve");
  assert(shelf.length && shelf.every(row => row.zoneId === "aisle-03" && row.quantity === 0));
  assert(reserve.length && reserve.every(row => row.zoneId === "stockroom"));
  assert.equal(reserve.reduce((sum, row) => sum + row.quantity, 0), 4);
  assert.equal(reserve.flatMap(row => row.slots).filter(row => row.occupied).length, 4);
  assert.equal(state.inventory.shelf, 0);
  assert.equal(state.inventory.reserve, 4);
  assert.equal(state.inventoryReport.rows.length, shelf.length + reserve.length);
  assert(state.visited.includes("aisle-03") && state.visited.includes("stockroom"));
  assert(state.travelled > 1);
  assert.match(state.resultSummary, /Chocolate ice cream: .*Aisle 3.*0 units.*4 units/i);
});

test("milk clarification keeps both requested areas and separates observed shelf stock from unmapped reserve", () => {
  for (const text of [
    "go check if theres milk in the shelf aisle and backroom\\",
    "Check for milk on the shelf and in the back room.",
  ]) {
    const question = interpretWorldRequest(text);
    assert.equal(question.outcome, "clarify");
    const repeated = interpretWorldRequest("milk", { pendingProduct: question.productRequest });
    assert.equal(repeated.outcome, "clarify");
    const result = interpretWorldRequest("whole milk", { pendingProduct: repeated.productRequest });
    assert.deepEqual(result.plan.steps, [scan("milk", "all")]);
    const state = run(result.plan);
    assert.equal(state.result, "needs-review");
    assert.deepEqual(state.pilotEvidence.steps[0].unmappedScopes, ["reserve"]);
    assert.equal(state.pilotEvidence.rows.reduce((count, row) => count + row.quantity, 0), 3);
    assert(state.pilotEvidence.rows.every(row => row.kind === "shelf" && row.status === "verified"));
    assert.match(state.resultSummary, /Back-room stock is unverified/);
  }
  assert.deepEqual(interpretWorldRequest("whole milk").plan.steps, [scan("milk", "all")]);
});

test("a product reply keeps a specific aisle or the location-only intent", () => {
  const lookup = interpretWorldRequest("Where can I find the milk?");
  assert.deepEqual(interpretWorldRequest("skim", { pendingProduct: lookup.productRequest }).plan.steps,
    [{ action: "lookup", itemId: "skim-milk", scope: "sales" }]);
  const stock = interpretWorldRequest("Check for ice cream in aisle 3 and the back room.");
  assert.deepEqual(interpretWorldRequest("chocolate", { pendingProduct: stock.productRequest }).plan.steps,
    [scan(iceCream, "sales", { zoneId: "aisle-03" }), scan(iceCream, "reserve")]);
});

test("every rendered product resolves from its name and every product slot is published in the directory", () => {
  const directory = buildStoreDirectory();
  assert.equal(directory.products.length, WORLD_PRODUCTS.length);
  assert.equal(directory.objects.length, WORLD_OBJECTS.length);
  assert.deepEqual(directory.stockLocations.flatMap(row => row.slots.map(slot => slot.id)),
    WORLD_LOCATIONS.flatMap(row => row.slots.map(slot => slot.id)));
  for (const product of WORLD_PRODUCTS) {
    const intent = interpretWorldRequest(`check for ${product.label}`);
    assert.equal(intent?.plan?.steps[0]?.itemId, product.id, product.label);
    assert(directory.products.find(row => row.id === product.id)?.locations.length, product.label);
  }
});

test("the reported milk, toys, eggs, oats, and sugar queries use modeled products", () => {
  for (const [text, id, zone, expectedUnits] of [
    ["go check the shelf aisle and backroom for whole milk", "milk", "milk", 2],
    ["check for building toys", "building-blocks", "toys", 4],
    ["try eggs", "large-eggs", "dairy", 11],
    ["try rolled oats", "rolled-oats", "aisle-08", 2],
    ["try granulated sugar", "granulated-sugar", "aisle-08", 21],
    ["check the back room for granulated sugar", "granulated-sugar", "stockroom", 4],
  ]) {
    const { plan } = interpretWorldRequest(text);
    assert.equal(plan.steps[0].itemId, id, text);
    const state = run(plan);
    assert(state.pilotEvidence.rows.some(row => row.itemId === id && row.zoneId === zone && row.quantity === expectedUnits), state.resultSummary);
  }
  assert.equal(searchStoreDirectory("building toys", "products").entries[0]?.id, "building-blocks");
  assert(searchStoreDirectory("cycle count", "workflows").total > 0);
});

test("checking a checkout lane verifies its marker, and a direction question parks the cart", () => {
  const lookup = run(interpretWorldRequest("Where is checkout lane 7?").plan);
  assert.equal(lookup.travelled, 0);
  assert.equal(lookup.pilotEvidence.rows[0]?.locationId, "fixture:checkout-7");
  const inspected = run(interpretWorldRequest("inspect checkout lane 7").plan);
  assert(inspected.travelled > 1);
  assert.equal(inspected.pilotEvidence.steps[0]?.markerVerified, true);
  assert.match(inspected.resultSummary, /counter 7/);
});

test("reserve branch is skipped if one exact shelf slot is occupied", () => {
  const inventory = createStoreInventory();
  const location = salesLocation();
  assert(writeWorldSlot(inventory, location.slots[0], true));
  const state = run(fallbackPlan, { storeInventory: inventory });
  assert.equal(state.result, "complete");
  assert.deepEqual(state.pilotEvidence.steps.map(step => step.status), ["found", "skipped", "complete"]);
  assert.equal(state.pilotEvidence.rows[0].quantity, 1);
  assert(!state.visited.includes("stockroom"));
});

test("unreadable and wrong SKU observations stay unknown without triggering an empty branch", () => {
  for (const fault of [
    labels => capture(labels, { occluded: true }),
    labels => capture([labels[0], "ST:SKU:VANILLA-ICE-CREAM", ...labels.slice(2)]),
  ]) {
    const state = run(fallbackPlan, { captureFrame: fault });
    assert.equal(state.result, "needs-review");
    assert.deepEqual(state.pilotEvidence.steps.map(step => step.status), ["unknown", "skipped", "complete"]);
    assert.equal(state.pilotEvidence.rows[0].quantity, null);
    assert.equal(state.pilotEvidence.rows[0].status, "unreadable");
    assert.equal(state.checks.evidence, "blocked");
  }
});

test("a blocked exact shelf approach cannot fabricate a camera count", () => {
  const inventory = createStoreInventory();
  const shelf = salesLocation();
  for (const point of [shelf.approach, ...(shelf.approaches ?? [])]) inventory.floorItems.push({ position: point });
  const state = run(fallbackPlan, { storeInventory: inventory, captureFrame() { assert.fail("A blocked shelf has no camera frame"); } });
  assert.equal(state.result, "needs-review");
  assert.equal(state.pilotEvidence.rows[0].quantity, null);
  assert.equal(state.pilotEvidence.rows[0].status, "blocked");
  assert.equal(state.pilotEvidence.steps[1].status, "skipped");
});

test("lookup exposes the exact rendered facing positions without inventing counts; sequential scan uses same fixture", () => {
  const shelf = salesLocation();
  const plan = {
    steps: [
      { action: "lookup", itemId: iceCream, locationId: shelf.locationId },
      scan(iceCream, "sales", { locationId: shelf.locationId }),
      { action: "report" },
    ],
  };
  const state = run(plan);
  assert.equal(state.result, "complete");
  const [mapped, observed] = state.pilotEvidence.rows;
  assert.equal(mapped.status, "mapped");
  assert.equal(mapped.quantity, null);
  assert.equal(mapped.name, shelf.name);
  assert.deepEqual(mapped.slots.map(row => row.position), shelf.slots.map(row => row.position));
  assert.equal(observed.locationId, mapped.locationId);
  assert.equal(observed.quantity, 0);
});

test("legacy movements immediately update the world scan because both share slot state", () => {
  const inventory = createStoreInventory();
  const product = getWorldProduct("milk");
  const plan = { steps: [scan(product.id, "sales", { zoneId: "milk" })] };
  const initial = run(plan, { storeInventory: inventory });
  assert.equal(initial.result, "complete");
  const initialQty = initial.pilotEvidence.rows.reduce((sum, row) => sum + row.quantity, 0);
  const place = createStoreMission({ task: { type: "place", itemId: "milk", zoneId: "here" }, storeInventory: inventory }).advance(3_600_000);
  assert.equal(place.result, "complete");
  const verified = run(plan, { storeInventory: inventory });
  assert.equal(verified.result, "complete");
  assert.equal(verified.pilotEvidence.rows.reduce((sum, row) => sum + row.quantity, 0), initialQty - 1);
  const reverted = run({ steps: [{ action: "return", placementId: place.floorItems[0].placementId }, ...plan.steps] }, { storeInventory: inventory });
  assert.equal(reverted.result, "complete");
  assert.equal(reverted.pilotEvidence.rows.reduce((sum, row) => sum + row.quantity, 0), initialQty);
});

test("all rendered stock fixtures have a checked route from the service dock", () => {
  for (const { id, approach, approaches } of WORLD_LOCATIONS) {
    assert([approach, ...approaches].some(point => planStoreRoute(WAYPOINTS.dock, point)), id);
  }
});

test("a non-stock mapped object can be located without manufacturing an inventory reading", () => {
  const mapped = WORLD_OBJECTS.find(row => row.kind === "opening");
  const state = run({ steps: [{ action: "lookup", locationId: mapped.objectId ?? mapped.id }] });
  assert.equal(state.result, "complete");
  assert.equal(state.pilotEvidence.rows[0].name, mapped.label);
  assert.equal(state.pilotEvidence.rows[0].quantity, null);
  assert.equal(state.evidence.length, 0);
  assert.equal(state.travelled, 0);
});

function iceCreamTransfer(inventory) {
  const source = getWorldLocations(iceCream).find(row => row.kind === "reserve").slots.filter(slot => worldSlotOccupied(slot, inventory)).at(-1);
  const destination = salesLocation().slots[0];
  const plan = { steps: [{ action: "transfer", sourceSlotId: source.id, destinationSlotId: destination.id }] };
  return { source, destination, plan };
}

test("arbitrary mapped SKU transfer conserves stock and verifies the exact destination slot", () => {
  const inventory = createStoreInventory();
  const { source, destination, plan } = iceCreamTransfer(inventory);
  const completed = run(plan, { storeInventory: inventory });
  assert.equal(completed.result, "complete");
  assert.equal(completed.cargo.status, "transferred");
  assert.equal(worldSlotOccupied(source, inventory), false);
  assert.equal(worldSlotOccupied(destination, inventory), true);
  assert.equal(inventory.carrying, null);
  assert.equal(inventory.worldTransfer, null);
  assert.deepEqual(completed.pilotEvidence.steps[0].observations.map(row => [row.slotId, row.occupied]), [
    [destination.id, false], [source.id, true], [destination.id, false], [destination.id, true],
  ]);
  assert.equal(run(plan, { storeInventory: inventory }).result, "needs-review");
  assert.equal(worldSlotOccupied(source, inventory), false);
});

test("an occupied destination never causes a pickup, and a different SKU slot is rejected before movement", () => {
  const inventory = createStoreInventory();
  const { source, destination, plan } = iceCreamTransfer(inventory);
  const different = getWorldLocations("vanilla-ice-cream").find(row => row.kind === "shelf").slots[0];
  assert.equal(validateWorldPlan({ steps: [{ ...plan.steps[0], destinationSlotId: different.id }] }), null);
  assert(writeWorldSlot(inventory, destination, true));
  const blocked = run(plan, { storeInventory: inventory });
  assert.equal(blocked.result, "needs-review");
  assert.equal(worldSlotOccupied(source, inventory), true);
  assert.equal(inventory.carrying, null);
  assert.match(blocked.resultSummary, /slot .* occupied/);
});

test("a stopped or failed transfer can only resume its original slots and cannot debit reserve twice", () => {
  const inventory = createStoreInventory();
  const { source, destination, plan } = iceCreamTransfer(inventory);
  const initial = world(plan, { storeInventory: inventory });
  for (let tick = 0; !inventory.carrying && tick < 10_000; tick++) initial.advance(65);
  assert.equal(inventory.worldTransfer?.phase, "carrying");
  assert.equal(worldSlotOccupied(source, inventory), false);
  initial.stop("Stopped during transfer pressure test");

  const anotherSlot = getWorldLocations(iceCream).filter(row => row.kind === "shelf")
    .flatMap(row => row.slots).find(slot => slot.id !== destination.id);
  const wrong = { steps: [{ ...plan.steps[0], destinationSlotId: anotherSlot.id }] };
  assert.equal(run(wrong, { storeInventory: inventory }).result, "needs-review");
  assert.equal(inventory.worldTransfer?.phase, "carrying");
  assert.equal(worldSlotOccupied(anotherSlot, inventory), false);

  const withoutFinalFrame = run(plan, {
    storeInventory: inventory,
    captureFrame(labels) {
      const placementRead = labels[0] === `ST:BAY:${destination.locationId.toUpperCase()}` && labels[1] === "ST:SKU:CHOCOLATE-ICE-CREAM";
      return capture(labels, { occluded: placementRead });
    },
  });
  assert.equal(withoutFinalFrame.result, "needs-review");
  assert.equal(inventory.worldTransfer?.phase, "placed");
  assert.equal(inventory.carrying, null);
  assert.equal(worldSlotOccupied(destination, inventory), true);
  const verificationOnly = run(plan, { storeInventory: inventory });
  assert.equal(verificationOnly.result, "complete");
  assert.deepEqual(verificationOnly.pilotEvidence.steps[0].observations.map(row => [row.slotId, row.occupied]), [[destination.id, true]]);
  assert.equal(worldSlotOccupied(source, inventory), false);
  assert.equal(worldSlotOccupied(destination, inventory), true);
});
