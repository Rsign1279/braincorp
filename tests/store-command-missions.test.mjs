import assert from "node:assert/strict";
import { test } from "node:test";
import { capture } from "../web/autonomy/vision.js";
import { AISLES, DEPARTMENTS, WAYPOINTS, floorContains } from "../web/store/layout.js";
import { STORE_COMMAND_ITEMS, STORE_COMMAND_ZONES, createStoreInventory, createStoreMission } from "../web/store/mission.js";

const distance = ([a, b], [x, z]) => Math.hypot(a - x, b - z);

test("command catalogs identify every named zone and use canonical sample item IDs", () => {
  const zoneIds = STORE_COMMAND_ZONES.map(zone => zone.id);
  assert.equal(new Set(zoneIds).size, zoneIds.length);
  assert.equal(new Set(STORE_COMMAND_ZONES.map(zone => zone.label)).size, zoneIds.length);
  for (const { id } of [...AISLES, ...DEPARTMENTS]) assert(zoneIds.includes(id), id);
  for (const id of ["dock", "entrance-west", "entrance-east", "cross-aisle"]) assert(zoneIds.includes(id), id);
  const items = Object.fromEntries(STORE_COMMAND_ITEMS.map(item => [item.id, item.zoneId]));
  assert.equal(items["rolled-oats"], "aisle-08");
  assert.equal(items["rechargeable-aa"], "electronics");
  assert.equal(items.cereal, null);
  assert.equal(items.milk, "milk");
});

test("directed scans use the matching sample frame and park at the named zone", () => {
  for (const [zoneId, alias, canonical, sku] of [
    ["aisle-08", "rolled-oats", "rolled-oats", "ROLLED-OATS"],
    ["electronics", "batteries", "rechargeable-aa", "RECHARGEABLE-AA"],
    ["stockroom", "oats", "rolled-oats", "ROLLED-OATS"],
    ["milk", "milk", "milk", "MILK"],
  ]) {
    const mission = createStoreMission({ task: { type: "scan", zoneId, itemId: alias } });
    const state = mission.advance(1_000_000);
    assert.equal(state.scenario, "command");
    assert.equal(state.result, "complete");
    assert.equal(state.task.itemId, canonical);
    assert.equal(state.focus.id, zoneId);
    assert.deepEqual(state.visited, [zoneId]);
    assert.deepEqual(state.frame.detections.map(detection => detection.value), [
      `ST:BAY:${zoneId.toUpperCase()}`, `ST:SKU:${sku}`, `ST:SKU:${sku}`,
    ]);
    assert.equal(state.evidence[0].visibleQty, 2);
    assert.equal(state.checks.evidence, "passed");
    assert(distance(state.position, state.focus.position) < .6);
    assert.equal(state.payload, null);
    if (canonical === "milk") assert.match(state.resultSummary, /found 2 cartons of milk in the cooler/);
  }
});

test("a full sweep and directed shelf checks use the same stock after a pickup", () => {
  const storeInventory = createStoreInventory();
  const place = createStoreMission({ task: { type: "place", zoneId: "here", itemId: "milk" }, storeInventory });
  assert.equal(place.advance(1_000_000).result, "complete");
  const sweep = createStoreMission({ scenario: "sweep", storeInventory }).advance(1_000_000);
  assert.equal(sweep.result, "complete");
  for (const [zoneId, itemId, expected] of [["milk", "milk", 1], ["aisle-08", "rolled-oats", 2], ["electronics", "rechargeable-aa", 2]]) {
    const scan = createStoreMission({ task: { type: "scan", zoneId, itemId }, storeInventory }).advance(1_000_000);
    assert.equal(scan.inventory.shelf, expected, zoneId);
    assert.equal(sweep.evidence.find(frame => frame.targetId === zoneId).visibleQty, expected, zoneId);
  }
});

test("a missing identity or a different sample cannot complete the requested item scan", () => {
  const task = { type: "scan", zoneId: "electronics", itemId: "rolled-oats" };
  const wrong = createStoreMission({ task }).advance(1_000_000);
  assert.equal(wrong.result, "needs-review");
  assert.equal(wrong.evidence[0].sku, "RECHARGEABLE-AA");
  assert.equal(wrong.checks.evidence, "blocked");
  assert.equal(wrong.inventory, null);
  assert.match(wrong.observation, /did not identify Whole Grain Oats/i);
  const incomplete = createStoreMission({
    task: { ...task, itemId: "rechargeable-aa" },
    captureFrame: labels => capture([null, ...labels.slice(1)]),
  }).advance(1_000_000);
  assert.equal(incomplete.result, "needs-review");
  assert.equal(incomplete.evidence[0].identified, false);
  assert.equal(incomplete.payload, null);
});

test("navigation parks without fabricating a scan and subsequent commands preserve the pose", () => {
  const first = createStoreMission({ task: { type: "navigate", zoneId: "entrance-east" } }).advance(1_000_000);
  assert.equal(first.result, "complete");
  assert.deepEqual(first.visited, ["entrance-east"]);
  assert.equal(first.counters.shelves, 0);
  assert.equal(first.evidence.length, 0);
  assert.equal(first.cargo, null);
  assert.equal(first.payload, null);
  assert(distance(first.position, WAYPOINTS.entranceEast) < .6);

  const next = createStoreMission({
    task: { type: "navigate", zoneId: "cross-aisle" },
    initialPosition: first.position,
    initialHeading: first.heading,
  });
  assert.deepEqual(next.state.position, first.position);
  assert.equal(next.state.heading, first.heading);
  const second = next.advance(1_000_000);
  assert.equal(second.result, "complete");
  assert.deepEqual(second.trail[0], first.position);
  assert(second.trail.every(floorContains));
  assert(distance(second.position, WAYPOINTS.crossAisle) < .6);
});

test("delivery returns to the dock for pickup and waits at the target until the simulated acknowledgment", () => {
  const mission = createStoreMission({
    task: { type: "handoff", zoneId: "entrance-west", itemId: "cereal" },
    initialPosition: WAYPOINTS.electronics,
  });
  assert.equal(mission.state.cargo.status, "staged");
  for (let step = 0; !mission.state.cargo.pickedUpAt && step < 6000; step++) mission.advance(25);
  assert.equal(mission.state.cargo.status, "carrying");
  assert(distance(mission.state.position, WAYPOINTS.dock) < .6);
  for (let step = 0; !mission.state.payload && step < 6000; step++) mission.advance(25);
  const sent = mission.state.payload.sentAt;
  assert.equal(mission.state.payload.status, "sent");
  assert.equal(mission.state.cargo.status, "carrying");
  assert.equal(mission.state.cargo.deliveredAt, null);
  assert.equal(mission.state.counters.handoffs, 0);
  assert.equal(mission.state.done, false);
  assert(distance(mission.state.position, WAYPOINTS.entranceWest) < .6);
  assert(floorContains(mission.state.actors.coworker.position));
  assert(distance(mission.state.position, mission.state.actors.coworker.position) < 1.5);
  const state = mission.advance(2_000);
  assert.equal(state.result, "complete");
  assert.equal(state.payload.channel, "simulated phone");
  assert.equal(state.payload.status, "acknowledged");
  assert(state.payload.acknowledgedAt > sent);
  assert.equal(state.cargo.status, "delivered");
  assert.equal(state.cargo.deliveredAt, state.payload.acknowledgedAt);
  assert.equal(state.counters.handoffs, 1);
  assert.equal(state.evidence.length, 0);
  assert.match(state.resultSummary, /Simulated delivery complete/);
  assert.doesNotMatch(state.resultSummary, /restock|verified/i);
});

test("a loaded handoff survives interruption and can be redirected without a second pickup", () => {
  const storeInventory = createStoreInventory();
  const task = { type: "handoff", zoneId: "entrance-west", itemId: "cereal" };
  const first = createStoreMission({ task, storeInventory });
  first.advance(2_500);
  assert.equal(first.state.cargo.status, "carrying");
  assert.equal(storeInventory.carrying?.itemId, "cereal");

  const move = createStoreMission({
    task: { type: "navigate", zoneId: "cross-aisle" }, initialPosition: first.state.position, storeInventory,
  }).advance(1_000_000);
  assert.equal(move.cargo?.status, "carrying");
  assert.throws(() => createStoreMission({ task: { ...task, itemId: "milk" }, storeInventory }), /already carrying Cereal/);

  const continued = createStoreMission({ task: { ...task, zoneId: "electronics" }, initialPosition: move.position, storeInventory });
  const done = continued.advance(1_000_000);
  assert.deepEqual(done.visited, ["electronics"]);
  assert.equal(done.result, "complete");
  assert.equal(done.cargo.status, "delivered");
  assert.equal(done.cargo.pickedUpAt, 0);
  assert(done.cargo.deliveredAt > done.cargo.pickedUpAt);
  assert.equal(done.log.some(entry => entry.text.startsWith("Simulated pickup")), false);
  assert.equal(storeInventory.carrying, null);
  assert.equal(first.state.cargo.status, "carrying");
});

test("invalid destinations, loadouts, and starting poses are rejected explicitly", () => {
  const task = { type: "navigate", zoneId: "dock" };
  assert.throws(() => createStoreMission({ task: { ...task, zoneId: "unknown" } }), /Unknown store zone/);
  assert.throws(() => createStoreMission({ task: { ...task, type: "unknown" } }), /Unknown store command type/);
  assert.throws(() => createStoreMission({ task: { ...task, type: "handoff" } }), /Choose a sample item/);
  assert.throws(() => createStoreMission({ task: { ...task, itemId: "unknown" } }), /Unknown store item/);
  assert.throws(() => createStoreMission({ task, initialPosition: [500, 500] }), /outside the accessible route grid/);
  assert.throws(() => createStoreMission({ task, initialHeading: Infinity }), /heading must be finite/);
});

test("associate exchanges acknowledge voice and phone requests without moving or claiming inventory", () => {
  for (const channel of ["voice", "text", "phone"]) {
    const mission = createStoreMission({
      task: { type: "associate", channel, text: "Please check the oat shelf." },
      initialPosition: WAYPOINTS.electronics,
    });
    const position = mission.state.position;
    const sent = mission.advance(2_000);
    assert.equal(sent.payload.channel, `simulated ${channel}`);
    assert.equal(sent.payload.status, "sent");
    assert.equal(sent.done, false);
    assert.equal(Boolean(sent.actors.coworker), channel === "voice");
    const state = mission.advance(2_000);
    assert.equal(state.payload.status, "acknowledged");
    assert(state.payload.acknowledgedAt > state.payload.sentAt);
    assert.equal(state.result, "complete");
    assert.deepEqual(state.position, position);
    assert.deepEqual(state.trail, [position]);
    assert.equal(state.inventory, null);
    assert.deepEqual(state.evidence, []);
    assert.equal(state.dialogue[1].text, "Please check the oat shelf.");
    assert.equal(state.dialogue[1].channel, channel);
    assert.equal(state.dialogue[0].channel, channel === "voice" ? "voice" : "text");
  }
  assert.throws(() => createStoreMission({ task: { type: "associate", channel: "sms", text: "Hello" } }), /virtual channel/);
});

test("floor placement picks up verified shelf stock and returns to the accepted cart spot", () => {
  const storeInventory = createStoreInventory();
  const task = { type: "place", zoneId: "here", itemId: "milk" };
  const mission = createStoreMission({ task, storeInventory });
  const original = mission.state.position;
  const first = mission.advance(1_000_000);
  assert.equal(first.result, "complete");
  assert.equal(first.cargo.status, "placed");
  assert.equal(first.evidence[0].identified, true);
  assert.equal(first.evidence[0].sku, "MILK");
  assert.equal(first.evidence[0].visibleQty, 2);
  assert.equal(first.floorItems.length, 1);
  assert.equal(first.floorItems[0].itemId, "milk");
  assert(floorContains(first.floorItems[0].position));
  assert(distance(first.floorItems[0].position, original) < 2);
  assert(distance(first.position, original) < .6);
  assert.match(first.resultSummary, /put one carton of milk on the floor/);

  const scan = createStoreMission({ task: { type: "scan", zoneId: "milk", itemId: "milk" }, storeInventory }).advance(1_000_000);
  assert.equal(scan.inventory.shelf, 1);
  assert.equal(scan.floorItems.length, 1);
  const second = createStoreMission({ task, storeInventory }).advance(1_000_000);
  assert.equal(second.result, "complete");
  assert.equal(second.floorItems.length, 2);
  assert(distance(...second.floorItems.map(item => item.position)) >= .45);
  const empty = createStoreMission({ task, storeInventory }).advance(1_000_000);
  assert.equal(empty.result, "needs-review");
  assert.match(empty.resultSummary, /both facings are empty/i);
  assert.equal(empty.floorItems.length, 2);
});

test("after an interrupted pickup the next placement finishes carrying the same item", () => {
  const storeInventory = createStoreInventory();
  const task = { type: "place", zoneId: "here", itemId: "milk" };
  const pickup = createStoreMission({ task, storeInventory });
  for (let step = 0; !storeInventory.carrying && step < 2000; step++) pickup.advance(100);
  assert.equal(pickup.state.cargo?.status, "carrying");
  assert.throws(() => createStoreMission({ task: { ...task, itemId: "rolled-oats" }, storeInventory }), /already carrying/i);
  const continued = createStoreMission({ task, initialPosition: pickup.state.position, storeInventory }).advance(1_000_000);
  assert.equal(continued.result, "complete");
  assert.equal(continued.evidence.length, 0);
  assert.equal(storeInventory.pickedByZone.get("milk"), 1);
  assert.equal(storeInventory.carrying, null);
});
