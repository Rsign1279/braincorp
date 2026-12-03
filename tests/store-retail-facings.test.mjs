import assert from "node:assert/strict";
import test from "node:test";
import { Scene } from "three";
import { buildFixtures } from "../web/store/scene-fixtures.js";
import { createStoreInventory, STORE_COMMAND_ITEMS } from "../web/store/mission.js";
import { getWorldLocations, worldSlotOccupied, writeWorldSlot } from "../web/store/world-catalog.js";

test("shared world slots render the two legacy facings, exact vacancies and live reserve counts", t => {
  const noop = () => {};
  const gradient = () => ({ addColorStop: noop });
  const context = new Proxy({ createLinearGradient: gradient, createRadialGradient: gradient }, {
    get(target, method) { return target[method] ?? noop; },
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { createElement: () => ({ getContext: () => context }) },
  });
  t.after(() => { delete globalThis.document; });
  const scene = new Scene();
  const furniture = buildFixtures(scene, true);
  const shelf = scene.getObjectByName("Store catalog merchandise");
  const wholeSlot = scene.getObjectByName("Whole milk · Slot 1");
  const otherSlot = scene.getObjectByName("Whole milk · Slot 2");
  const genericItem = { zoneId: "aisle-04", itemId: "whole-grain-pasta", slot: 1 };
  for (const { id, zoneId } of STORE_COMMAND_ITEMS.filter(item => item.zoneId)) {
    const first = furniture.getFacing(zoneId, id, 1);
    const second = furniture.getFacing(zoneId, id, 2);
    assert.ok(first && second, id);
    assert.ok(first.distanceTo(second) > .17, id);
    const slotPositions = getWorldLocations(id).flatMap(location => location.slots)
      .filter(slot => slot.legacy?.kind === "shelf" && slot.zoneId === zoneId).map(slot => slot.position);
    assert.deepEqual([first.toArray(), second.toArray()], slotPositions, id);
  }

  const shelfIndices = shelf.geometry.drawRange.count;
  const transfer = { itemId: genericItem.itemId, originZoneId: genericItem.zoneId, originSlot: genericItem.slot };
  furniture.setInventory("command", [], transfer, "pickup");
  assert.equal(shelf.geometry.drawRange.count, shelfIndices - 36);
  furniture.setInventory("command", [genericItem], null, "travel");
  assert.equal(shelf.geometry.drawRange.count, shelfIndices - 36);
  furniture.setInventory("command", [], null, "complete");
  assert.equal(shelf.geometry.drawRange.count, shelfIndices);

  const milk = { zoneId: "milk", itemId: "milk", slot: 1 };
  furniture.setInventory("command", [milk], null, "travel");
  assert.equal(wholeSlot.visible, false);
  assert.equal(otherSlot.visible, true);
  furniture.setInventory("command", [], null, "complete");
  assert.equal(wholeSlot.visible, true);
  furniture.setInventory("stock", [], null, "ready");
  assert.equal(shelf.geometry.drawRange.count, shelfIndices - 72);

  const inventory = createStoreInventory();
  const chocolate = getWorldLocations("chocolate-ice-cream");
  const salesSlot = chocolate.find(location => location.kind === "shelf").slots[0];
  const reserveSlot = chocolate.find(location => location.kind === "reserve").slots[0];
  assert(!worldSlotOccupied(salesSlot, inventory));
  assert(worldSlotOccupied(reserveSlot, inventory));
  assert(writeWorldSlot(inventory, salesSlot, true));
  furniture.setInventory("command", inventory.shelfVacancies, null, "ready", inventory);
  const additionalFacing = shelf.geometry.drawRange.count - shelfIndices;
  assert(additionalFacing > 0);
  furniture.setInventory("command", inventory.shelfVacancies, { slotId: salesSlot.id }, "pickup", inventory);
  assert.equal(shelf.geometry.drawRange.count, shelfIndices);
  assert(writeWorldSlot(inventory, salesSlot, false));
  assert(writeWorldSlot(inventory, reserveSlot, false));
  furniture.setInventory("command", inventory.shelfVacancies, null, "travel", inventory);
  assert.equal(shelf.geometry.drawRange.count, shelfIndices - additionalFacing);
});
