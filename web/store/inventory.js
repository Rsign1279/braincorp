export const SHELF_CAPACITY = 2;

export function createStoreInventory() {
  return {
    pickedByZone: new Map(), shelfVacancies: [], floorItems: [], carrying: null,
    lastPlacedId: null, nextPlacementNumber: 1,
  };
}

export function occupiedShelfSlots(inventory, zoneId, itemId, initialQty = SHELF_CAPACITY) {
  const vacancies = inventory.shelfVacancies;
  return Array.from({ length: initialQty }, (_, index) => index + 1).filter(slot =>
    !vacancies.some(vacancy => vacancy.zoneId === zoneId && vacancy.itemId === itemId && vacancy.slot === slot));
}

export function removeShelfUnit(inventory, zoneId, itemId, slot) {
  if (!occupiedShelfSlots(inventory, zoneId, itemId).includes(slot)) return false;
  inventory.shelfVacancies = [...inventory.shelfVacancies, { zoneId, itemId, slot }];
  inventory.pickedByZone.set(zoneId, (inventory.pickedByZone.get(zoneId) ?? 0) + 1);
  return true;
}

export function restoreShelfUnit(inventory, zoneId, itemId, slot) {
  const vacancies = inventory.shelfVacancies;
  const next = vacancies.filter(vacancy => vacancy.zoneId !== zoneId || vacancy.itemId !== itemId || vacancy.slot !== slot);
  if (next.length === vacancies.length) return false;
  inventory.shelfVacancies = next;
  const count = (inventory.pickedByZone.get(zoneId) ?? 1) - 1;
  if (count) inventory.pickedByZone.set(zoneId, count);
  else inventory.pickedByZone.delete(zoneId);
  return true;
}

export function layDown(inventory, cargo, position, zoneId, pickupPosition) {
  const placed = {
    placementId: cargo.placementId ?? `floor-${inventory.nextPlacementNumber++}`,
    itemId: cargo.itemId, label: cargo.label, position, zoneId, pickupPosition: [...pickupPosition],
    originZoneId: cargo.originZoneId ?? null,
    originZoneLabel: cargo.originZoneLabel ?? null,
    originSlot: cargo.originSlot ?? null,
    condition: cargo.condition ?? "intact",
    conditionSource: cargo.conditionSource ?? "simulated placement ledger",
  };
  inventory.floorItems = [...inventory.floorItems, placed];
  inventory.lastPlacedId = placed.placementId;
  inventory.carrying = null;
  return placed;
}

export function findFloorReturn(inventory, { itemId = null, placementId = null } = {}) {
  const available = [...inventory.floorItems];
  const carried = inventory.carrying?.placementId ? inventory.carrying : null;
  if (carried) available.push(carried);
  const candidates = available.filter(item => itemId === null || item.itemId === itemId);
  const heldId = carried && (itemId === null || itemId === carried.itemId) ? carried.placementId : null;
  const exact = placementId ?? heldId ?? (itemId === null ? inventory.lastPlacedId : null);
  if (exact !== null) {
    const placed = candidates.find(item => item.placementId === exact);
    if (!placed) throw new Error("That item is no longer waiting for a shelf return.");
    return placed;
  }
  if (candidates.length > 1) throw new Error("More than one matching item is on the floor. Choose the placement to return.");
  if (!candidates.length) throw new Error("There is no matching floor item to return.");
  return candidates[0];
}
