import { capture } from "../autonomy/vision.js";
import { FIXTURES } from "./layout.js";
import { occupiedShelfSlots, restoreShelfUnit, SHELF_CAPACITY } from "./inventory.js";

export const inventoryOperations = {
  "find-stock": { label: "Find stock across locations", item: "required", zone: "optional", examples: ["Find all displays for oats", "Find stock across the store for 2 percent milk", "Find whole grain oats in the stockroom"] },
  "cycle-count": { label: "Cycle count visible stock", item: "optional", zone: "optional", examples: ["Cycle count whole grain oats", "Cycle count Aisle 8", "Cycle count the store"] },
  "reconcile-stock": { label: "Reconcile counted stock", item: "optional", zone: "optional", examples: ["Reconcile stock for oats", "Compare observed and expected stock in Electronics"] },
  "audit-planogram": { label: "Audit shelf layout", item: "optional", zone: "required", examples: ["Check the planogram in Aisle 8", "Audit the shelf layout in Dairy"] },
  "audit-price-tags": { label: "Audit shelf tags and prices", item: "optional", zone: "required", examples: ["Verify shelf prices in Aisle 8", "Check shelf tags at the milk cooler"] },
  "audit-promotion": { label: "Audit promotion readiness", item: "optional", zone: "required", examples: ["Check the promotion in Aisle 8", "Audit the endcap promotion in Aisle 8"] },
  "prioritize-restock": { label: "Prioritize replenishment", item: "optional", zone: "optional", examples: ["Show replenishment priorities", "Prioritize restock for whole grain oats"] },
  "verify-restock": { label: "Verify a completed restock", item: "required", zone: "optional", qty: "optional", examples: ["Verify restock for oats in Aisle 8", "Verify the milk restock"] },
  "restock-stock": { label: "Restock from reserve and verify", item: "required", zone: "optional", qty: "optional", examples: ["Restock whole grain oats from the back room", "Restock oats in Aisle 8", "Restock two units of oats"] },
};

// These are part of the authored simulator fixture data. Reserve availability
// for every item and bin outside this seed remains unverified.
const reserveBins = [
  { binId: "stock-pallet-a", label: "Reserve bin A", itemId: "rolled-oats", units: 0, packSize: 2 },
  { binId: "stock-pallet-b", label: "Reserve bin B", itemId: "rolled-oats", units: 2, packSize: 2 },
];
const retailFixtureData = {
  "aisle-08:rolled-oats": { expectedPrice: 329, priceLabel: 349, promotionRequired: true, promotionSign: false },
  "milk:milk": { expectedPrice: 349, priceLabel: 349 },
  "milk:2-percent-milk": { expectedPrice: 349, priceLabel: null },
  "milk:skim-milk": { expectedPrice: 329, priceLabel: 329 },
  "electronics:rechargeable-aa": { expectedPrice: 1299, priceLabel: 1299 },
};

function pilotState(storeInventory) {
  return storeInventory.pilot ??= {};
}

export function pilotReserveUnits(storeInventory, itemId, binId = "stock-pallet-b") {
  const bin = reserveBins.find(entry => entry.binId === binId && entry.itemId === itemId);
  return bin ? storeInventory.pilot?.reserveUnits?.[binId] ?? bin.units : null;
}

function writeReserveUnits(storeInventory, binId, units) {
  const pilot = pilotState(storeInventory);
  (pilot.reserveUnits ??= {})[binId] = units;
}

function reserveLocation(bin, ctx) {
  const fixture = FIXTURES.find(({ id }) => id === bin.binId);
  if (!fixture || !ctx.items.has(bin.itemId)) return null;
  const [x, z, , depth] = fixture.rect;
  return {
    kind: "reserve", zoneId: ctx.reserve.id, target: { id: bin.binId, name: bin.label, rect: fixture.rect, approach: [x - 1.1, z + depth / 2] },
    item: ctx.items.get(bin.itemId), itemId: bin.itemId, expectedUnits: bin.units, packSize: bin.packSize,
    initialQty: pilotReserveUnits(ctx.storeInventory, bin.itemId, bin.binId),
  };
}

function inventoryLocations(ctx, args) {
  const sales = ctx.productLocations.map(entry => ({
    ...entry, zoneId: entry.target.id, kind: "shelf", initialQty: SHELF_CAPACITY, expectedUnits: SHELF_CAPACITY,
  }));
  const aisle = ctx.targets.get("aisle-08");
  if (aisle && ctx.items.has("rolled-oats")) {
    const [x, z, width, depth] = aisle.rect;
    sales.push({
      kind: "endcap", zoneId: aisle.id, itemId: "rolled-oats", item: ctx.items.get("rolled-oats"), initialQty: 1, expectedUnits: 1,
      target: { ...aisle, id: "aisle-08-endcap", name: "Aisle 8 endcap", rect: [x + width - .35, z, .35, depth] },
    });
  }
  const reserve = reserveBins.map(bin => reserveLocation(bin, ctx)).filter(Boolean);
  return [...sales, ...reserve].filter(row => (!args.itemId || args.itemId === row.itemId) && (!args.zoneId || args.zoneId === row.zoneId));
}

function locationLabel(location) {
  return location.target.name ?? location.target.label ?? location.target.id;
}

function observation(location, ctx, verified, reason = null) {
  const { state, storeInventory } = ctx;
  const { target, item, kind, itemId, zoneId, expectedUnits, packSize } = location;
  const visibleUnits = verified?.visibleQty ?? null;
  const stockState = visibleUnits === null ? "unverified" : visibleUnits === 0 ? "empty" : kind === "reserve" ? "staged" : "on display";
  return {
    itemId, sku: item.sku, label: item.label, kind, zoneId, locationId: target.id, location: locationLabel(location),
    visibleUnits, expectedUnits, stockState, capturedAt: verified?.capturedAt ?? state.elapsed, mapRevision: state.mapRevision,
    source: verified ? "virtual camera" : "unavailable", reason, locationVerified: Boolean(verified), observedFacings: [],
    systemUnits: kind === "reserve" ? pilotReserveUnits(storeInventory, itemId, target.id)
      : occupiedShelfSlots(storeInventory, target.id, itemId, location.initialQty).length,
    ...(packSize ? { unitsPerCase: packSize, fullCases: visibleUnits === null ? null : Math.floor(visibleUnits / packSize), looseUnits: visibleUnits === null ? null : visibleUnits % packSize } : {}),
  };
}

function scanLocation(location, ctx, done) {
  const { drive, scan, state } = ctx;
  const onUnverified = () => {
    const row = observation(location, ctx, null, "The location marker or product label could not be verified.");
    const detections = state.frame?.detections ?? [];
    row.locationVerified = detections.some(hit => hit.index === 0 && hit.value === `ST:BAY:${location.target.id.toUpperCase()}`);
    if (row.locationVerified) row.observedFacings = detections.filter(hit => hit.index > 0).map(hit => ({ slot: hit.index, label: hit.value }));
    done(row);
  };
  drive(location.target, () => scan(location.target, location.item, evidence => {
    const row = observation(location, ctx, evidence);
    row.observedFacings = (state.frame?.detections ?? []).filter(hit => hit.index > 0).map(hit => ({ slot: hit.index, label: hit.value }));
    done(row);
  }, { initialQty: location.initialQty, phaseKind: location.kind === "reserve" ? "stock" : "shelf", onUnverified }),
  "travel", () => done(observation(location, ctx, null, "The cart could not reach the mapped location.")));
}

function scanLocations(locations, ctx, done) {
  const rows = [];
  const remaining = [...locations];
  function next() {
    if (!remaining.length) return done(rows);
    const { position } = ctx.state;
    const range = ({ target }) => Math.hypot(position[0] - target.approach[0], position[1] - target.approach[1]);
    remaining.sort((a, b) => range(a) - range(b));
    scanLocation(remaining.shift(), ctx, row => { rows.push(row); next(); });
  }
  next();
}

function missingReserveRows(rows, args, ctx) {
  if (args.zoneId && args.zoneId !== ctx.reserve.id) return [];
  const ids = new Set(args.itemId ? [args.itemId] : rows.map(row => row.itemId));
  return [...ids].filter(id => !reserveBins.some(bin => bin.itemId === id)).map(itemId => ({
    itemId, sku: ctx.items.get(itemId).sku, label: ctx.items.get(itemId).label, kind: "reserve", zoneId: ctx.reserve.id,
    location: "Reserve stockroom", visibleUnits: null, systemUnits: null, expectedUnits: null, stockState: "unverified",
    source: "unavailable", reason: "Reserve-bin inventory for this SKU is outside the simulator seed.",
  }));
}

function finishCounts(operation, locations, args, ctx) {
  if (!locations.length && (!args.itemId || (args.zoneId && args.zoneId !== ctx.reserve.id))) {
    return ctx.finish("There is no mapped stock location for that selection.", "needs-review", { kind: operation, rows: [] });
  }
  scanLocations(locations, ctx, checked => {
    const rows = [...checked, ...missingReserveRows(checked, args, ctx)];
    const history = pilotState(ctx.storeInventory).stockCounts ??= {};
    for (const row of checked) {
      const key = `${row.locationId}:${row.itemId}`;
      const previous = history[key];
      if (operation === "cycle-count") row.previous = previous?.mapRevision === row.mapRevision ? previous : null;
      if (operation === "reconcile-stock") row.variance = row.visibleUnits === null ? null : row.visibleUnits - row.systemUnits;
      if (row.visibleUnits !== null) history[key] = { visibleUnits: row.visibleUnits, capturedAt: row.capturedAt, mapRevision: row.mapRevision };
    }
    const checkedLocations = rows.filter(row => row.visibleUnits !== null);
    const found = checkedLocations.filter(row => row.visibleUnits > 0);
    const unverified = rows.length - checkedLocations.length;
    const subject = args.itemId ? ctx.items.get(args.itemId).label : "the mapped stock";
    const highlights = found.slice(0, 4).map(row => `${row.location} (${row.visibleUnits})`).join(", ");
    const discrepancies = checkedLocations.filter(row => row.variance && row.variance !== 0).length;
    const outcome = operation === "find-stock" ? foundSummary(subject, highlights, found.length, checkedLocations.length)
      : `${operation === "cycle-count" ? "Cycle count" : "Reconciliation"} checked ${checkedLocations.length} item locations${operation === "reconcile-stock" ? ` and found ${discrepancies} system-count discrepancies` : ""}.`;
    ctx.finish(`${outcome}${unverified ? ` ${unverified} location entries remain unverified.` : ""}`, unverified || discrepancies ? "needs-review" : "complete", {
      kind: operation, source: "Virtual camera and simulated inventory ledger", rows, verifiedLocations: checkedLocations.length, unverifiedLocations: unverified, discrepancies,
    });
  });
}

function foundSummary(subject, highlights, found, verified) {
  if (highlights) return `I found ${subject} at ${highlights}${found > 4 ? " and other locations in the report" : ""}.`;
  if (verified) return `I found no visible units of ${subject} at the verified locations.`;
  return `I couldn’t verify any locations for ${subject}.`;
}

function auditPlanogram(locations, ctx) {
  const eligible = locations.filter(location => location.kind !== "reserve");
  if (!eligible.length) return ctx.finish("No seeded planogram covers that location.", "needs-review", { kind: "audit-planogram", rows: [] });
  scanLocations(eligible, ctx, rows => {
    let issues = 0;
    for (const row of rows) {
      row.exceptions = [];
      for (let slot = 1; slot <= row.expectedUnits; slot++) {
        const hit = row.observedFacings.find(facing => facing.slot === slot);
        if (!hit) row.exceptions.push({ slot, issue: "unreadable" });
        else if (hit.label === `ST:LOC:EMPTY-${slot}`) row.exceptions.push({ slot, issue: "empty facing" });
        else if (hit.label !== `ST:SKU:${row.sku}`) row.exceptions.push({ slot, issue: "unexpected label", label: hit.label });
      }
      for (const hit of row.observedFacings) {
        if (hit.slot > row.expectedUnits && hit.label !== `ST:LOC:EMPTY-${hit.slot}`) row.exceptions.push({ slot: hit.slot, issue: "unexpected additional facing", label: hit.label });
      }
      issues += row.exceptions.length || Number(row.visibleUnits === null);
    }
    ctx.finish(`Planogram audit checked ${rows.length} item displays and flagged ${issues} facing or evidence exceptions.`, issues ? "needs-review" : "complete", { kind: "audit-planogram", rows, issues });
  });
}

function auditLabels(operation, args, ctx) {
  const { targets, state, drive, wait, finish } = ctx;
  const isPrice = operation === "audit-price-tags";
  const fixture = targets.get(args.zoneId);
  const rows = Object.entries(retailFixtureData).filter(([key, values]) => {
    const [zoneId, itemId] = key.split(":");
    return zoneId === args.zoneId && (!args.itemId || itemId === args.itemId) && (isPrice || Object.hasOwn(values, "promotionRequired"));
  }).map(([key, values]) => ({ itemId: key.split(":")[1], ...values }));
  const unavailable = reason => finish(reason, "needs-review", { kind: operation, rows: [] });
  if (!fixture || !rows.length) return unavailable(`No seeded ${isPrice ? "price tags" : "promotion plan"} cover that selection.`);
  // Read markers rendered from the seeded fixtures. The expected values are
  // compared only after decoding and are never used as the observed values.
  drive(fixture, () => wait(isPrice ? "Read simulated price labels" : "Read simulated promotion signs", "shelf", 950, () => {
    const labels = [`ST:BAY:${fixture.id.toUpperCase()}`, ...rows.map(row => isPrice
      ? `ST:TAG:${row.itemId}:${row.priceLabel ?? "missing"}`
      : `ST:PROMO:${row.itemId}:${row.promotionSign ? "present" : "absent"}`)];
    state.frame = (ctx.captureFrame ?? capture)(labels);
    const locationVerified = state.frame.detections.some(hit => hit.index === 0 && hit.value === labels[0]);
    const report = rows.map((item, index) => {
      const prelude = `ST:${isPrice ? "TAG" : "PROMO"}:${item.itemId}:`;
      const observed = locationVerified ? state.frame.detections.find(hit => hit.index === index + 1 && hit.value.startsWith(prelude))?.value.slice(prelude.length) : undefined;
      const expected = isPrice ? String(item.expectedPrice) : item.promotionRequired ? "present" : "absent";
      return {
        itemId: item.itemId, zoneId: fixture.id, observed: observed ?? null, expected, source: "simulated fixture-marker scan", capturedAt: state.elapsed,
        outcome: observed === undefined ? "unverified" : observed === expected ? "matches" : observed === "missing" ? "missing label" : "mismatch",
      };
    });
    const issues = report.filter(row => row.outcome !== "matches").length;
    if (locationVerified && !state.visited.includes(fixture.id)) state.visited.push(fixture.id);
    state.stage++;
    state.evidence.push({ kind: operation, targetId: fixture.id, source: "simulated fixture-marker scan", locationVerified, issues, capturedAt: state.elapsed });
    finish(`${isPrice ? "Price-tag" : "Promotion"} audit checked ${report.length} seeded labels and flagged ${issues} exceptions.`, issues ? "needs-review" : "complete", {
      kind: operation, unit: isPrice ? "cents" : "sign presence", locationVerified, rows: report, issues,
    });
  }), "travel", () => unavailable("The label fixtures could not be reached."));
}

function prioritize(locations, args, ctx) {
  const shelf = locations.filter(location => location.kind === "shelf");
  if (!shelf.length) return ctx.finish("There are no mapped primary shelves in that scope.", "needs-review", { kind: "prioritize-restock", proposals: [] });
  scanLocations(shelf, ctx, observations => {
    const candidates = observations.filter(row => row.visibleUnits !== null && row.visibleUnits < row.expectedUnits)
      .sort((a, b) => a.visibleUnits - b.visibleUnits || a.location.localeCompare(b.location));
    const ids = new Set(candidates.map(row => row.itemId));
    scanLocations(inventoryLocations(ctx, { itemId: args.itemId, zoneId: ctx.reserve.id }).filter(location => ids.has(location.itemId)), ctx, reserve => {
      const available = new Map(reserve.map(bin => [bin.locationId, bin.visibleUnits ?? 0]));
      const proposals = candidates.map(row => {
        const source = reserve.find(bin => bin.itemId === row.itemId && available.get(bin.locationId) > 0);
        const need = row.expectedUnits - row.visibleUnits;
        const proposedUnits = source ? Math.min(need, available.get(source.locationId)) : 0;
        if (source) available.set(source.locationId, available.get(source.locationId) - proposedUnits);
        return { itemId: row.itemId, zoneId: row.zoneId, destination: row.location, need, visibleUnits: row.visibleUnits,
          reserveLocation: source?.location ?? null, proposedUnits,
          priority: row.visibleUnits === 0 ? "empty shelf" : "low shelf" };
      }).sort((a, b) => a.visibleUnits - b.visibleUnits || b.proposedUnits - a.proposedUnits || a.destination.localeCompare(b.destination));
      const actionable = proposals.filter(row => row.proposedUnits > 0).length;
      const unresolved = observations.filter(row => row.visibleUnits === null).length + proposals.filter(row => row.proposedUnits < row.need).length;
      ctx.finish(`I found ${proposals.length} shelves needing stock. ${actionable} have a verified source and ${unresolved} need a further check.`,
        unresolved ? "needs-review" : "complete", { kind: "prioritize-restock", proposals, observations, reserve });
    });
  });
}

function verifyRestock(locations, args, ctx) {
  const eligible = locations.filter(location => location.kind === "shelf");
  const primary = ctx.items.get(args.itemId)?.zoneId;
  const shelf = eligible.find(location => location.zoneId === primary) ?? (eligible.length === 1 ? eligible[0] : null);
  if (!shelf) return ctx.finish("Name an exact mapped shelf for the restock check.", "needs-review", { kind: "verify-restock" });
  scanLocation(shelf, ctx, row => {
    const expected = args.qty ?? row.expectedUnits;
    const satisfied = row.visibleUnits !== null && row.visibleUnits >= expected;
    const pilot = pilotState(ctx.storeInventory);
    const pending = pilot.pendingRestockVerification;
    if (pending?.slotReceipt?.itemId === row.itemId && pending.slotReceipt.destination === row.zoneId) {
      const transfer = pending.slotReceipt;
      if (!confirmedPlacement(row, transfer)) {
        return ctx.finish(`I could not confirm the recorded placement in ${row.location}, slot ${transfer.slot}.`, "needs-review", {
          kind: "verify-restock", expectedUnits: expected, verifiedCount: satisfied, observation: row, pendingTransfer: transfer,
        });
      }
      saveVerifiedPlacement(pilot, row, transfer, pending.verifiedTransfers.length + 1);
    }
    const existing = pilot.lastRestock;
    const linked = existing?.itemId === row.itemId && existing.zoneId === row.zoneId && existing.mapRevision === row.mapRevision;
    const summary = row.visibleUnits === null ? `${row.location} could not be verified.`
      : `${row.location} shows ${row.visibleUnits} of ${expected} expected ${row.label} units.${linked ? " The simulated transfer record matches this shelf." : ""}`;
    ctx.finish(summary, satisfied ? "complete" : "needs-review", { kind: "verify-restock", expectedUnits: expected, verifiedCount: satisfied, observation: row, transfer: linked ? existing : null });
  });
}

function confirmedPlacement(row, transfer) {
  return row.visibleUnits === transfer.beforeUnits + 1
    && row.observedFacings.some(hit => hit.slot === transfer.slot && hit.label === `ST:SKU:${row.sku}`);
}

function saveVerifiedPlacement(pilot, row, transfer, units) {
  const verified = { ...transfer, verifiedAt: row.capturedAt, afterUnits: row.visibleUnits };
  pilot.lastRestock = { itemId: row.itemId, zoneId: row.zoneId, mapRevision: row.mapRevision, units, transfer: verified };
  pilot.pendingRestockVerification = null;
  return verified;
}

function restock(locations, args, ctx) {
  const { state, storeInventory, items, wait, record, finish } = ctx;
  const item = items.get(args.itemId);
  const shelf = locations.find(location => location.kind === "shelf" && location.zoneId === (args.zoneId ?? item.zoneId));
  const toteId = "PILOT-TOTE-01";
  const transfers = [];
  const report = { kind: "restock-stock", source: "simulated cart and virtual camera", itemId: args.itemId, toteId, transfers };
  const pilot = pilotState(storeInventory);
  const pending = pilot.pendingRestockVerification;
  let holding = storeInventory.carrying;
  const recovering = holding?.restockProgress ?? pending;
  let requested = recovering?.requestedUnits ?? args.qty;
  let shelfBefore = recovering?.shelfBefore;
  let shelfAfter;
  const complete = (text, status = "complete") => finish(text, status, { ...report, requestedUnits: requested, shelfBefore, shelfAfter });
  if (!shelf) return complete("The cart needs a mapped shelf for this exact SKU.", "needs-review");
  if (holding && (holding.itemId !== args.itemId || holding.pilotRestock?.destination !== shelf.target.id)) {
    return complete("The cart is already carrying an item for another task.", "needs-review");
  }
  if (pending && (pending.slotReceipt.itemId !== args.itemId || pending.slotReceipt.destination !== shelf.target.id)) {
    return complete("A previous shelf placement still needs verification. Check that item and shelf before starting a new restock.", "needs-review");
  }
  transfers.push(...(recovering?.verifiedTransfers ?? []));

  function progress() {
    return { requestedUnits: requested, shelfBefore, verifiedTransfers: [...transfers] };
  }

  function showInventory(row, reserve = null) {
    state.inventory = { item: item.label, shelf: row.visibleUnits, expectedShelf: shelf.expectedUnits, reserve };
  }

  function unverified(row, stage) {
    return row.visibleUnits === null
      ? complete(`${stage} could not be verified. ${holding ? "The loaded item is still on the cart." : `${transfers.length} units were verified on earlier trips.`}`, "needs-review")
      : null;
  }

  function finishVerified() {
    const units = transfers.length;
    return complete(`I restocked ${units} ${units === 1 ? "unit" : "units"} of ${item.label} at ${locationLabel(shelf)} and verified each shelf slot.`);
  }

  function verifyPlaced(transfer) {
    scanLocation(shelf, ctx, row => {
      shelfAfter = row;
      showInventory(row, transfer.reserveAfter);
      if (!confirmedPlacement(row, transfer)) {
        return complete(`I set the item in ${locationLabel(shelf)}, slot ${transfer.slot}, but could not verify the placement. ${transfers.length} previous units were verified.`, "needs-review");
      }
      transfers.push(saveVerifiedPlacement(pilot, row, transfer, transfers.length + 1));
      record(`Verified ${item.label} in ${locationLabel(shelf)}, slot ${transfer.slot}.`, "evidence", "good");
      if (transfers.length >= requested) return finishVerified();
      nextTrip(row);
    });
  }

  function placeLoaded() {
    const transfer = holding.pilotRestock;
    scanLocation(shelf, ctx, row => {
      if (row.visibleUnits === null) return unverified(row, "The destination shelf");
      const empty = row.observedFacings.find(hit => hit.label === `ST:LOC:EMPTY-${hit.slot}` && hit.slot <= shelf.expectedUnits);
      if (!empty || !row.observedFacings.some(hit => hit.slot === transfer.slot && hit.label === `ST:LOC:EMPTY-${transfer.slot}`)) {
        return complete(`The assigned slot ${transfer.slot} at ${locationLabel(shelf)} is no longer available. The item is still on the cart.`, "needs-review");
      }
      wait("Place the verified unit in its assigned shelf slot", "restore", 1120, () => {
        if (storeInventory.carrying !== holding || !restoreShelfUnit(storeInventory, shelf.target.id, args.itemId, transfer.slot)) {
          return complete("The loaded item could not be reconciled with the destination slot. Review is required.", "needs-review");
        }
        state.shelfVacancies = storeInventory.shelfVacancies;
        state.cargo = storeInventory.carrying = holding = null;
        state.stage++;
        const placed = { ...transfer, beforeUnits: row.visibleUnits, placedAt: state.elapsed };
        pilot.pendingRestockVerification = { ...progress(), slotReceipt: placed };
        record(`Moved ${item.label} from ${transfer.sourceLabel} to ${locationLabel(shelf)}, slot ${transfer.slot}.`, "evidence", "good");
        verifyPlaced(placed);
      }, { itemId: args.itemId, label: item.label, originZoneId: shelf.target.id, originSlot: transfer.slot });
    });
  }

  function pickUp(source, available, slot) {
    const labels = [`ST:LOC:${source.target.id.toUpperCase()}`, `ST:TOTE:${toteId}`, `ST:SKU:${item.sku}`];
    wait("Verify source, exact SKU and tote before pickup", "pickup", 920, () => {
      state.frame = (ctx.captureFrame ?? capture)(labels);
      const identified = labels.every((value, index) => state.frame.detections.some(hit => hit.index === index && hit.value === value));
      state.evidence.push({ kind: "restock-pickup", targetId: source.target.id, identified, sku: item.sku, toteId, capturedAt: state.elapsed });
      const reserveBefore = pilotReserveUnits(storeInventory, args.itemId, source.target.id);
      if (!identified || storeInventory.carrying || reserveBefore !== available.visibleUnits || reserveBefore < 1) {
        return complete("I could not match the item, tote and reserve count at pickup. Nothing was loaded.", "needs-review");
      }
      const transfer = {
        itemId: args.itemId, source: source.target.id, sourceLabel: available.location, toteId,
        destination: shelf.target.id, slot, pickedUpAt: state.elapsed,
        reserveBefore, reserveAfter: reserveBefore - 1, massEvidence: "unavailable in the store simulator",
      };
      writeReserveUnits(storeInventory, source.target.id, transfer.reserveAfter);
      holding = { itemId: args.itemId, label: item.label, status: "carrying", pilotRestock: transfer, restockProgress: progress() };
      state.cargo = storeInventory.carrying = holding;
      state.stage++;
      record(`Loaded ${item.label} into ${toteId} at ${available.location}.`, "evidence", "good");
      placeLoaded();
    }, { itemId: args.itemId, label: item.label, originZoneId: source.target.id, originSlot: 1 });
  }

  function nextTrip(shelfObservation) {
    const slot = shelfObservation.observedFacings.find(hit => hit.label === `ST:LOC:EMPTY-${hit.slot}` && hit.slot <= shelf.expectedUnits)?.slot;
    if (!slot) return complete(`The shelf is full. ${transfers.length} of ${requested} requested units were moved and verified.`, "needs-review");
    const candidates = inventoryLocations(ctx, { itemId: args.itemId, zoneId: ctx.reserve.id });
    if (!candidates.length) return complete(`Reserve inventory for ${item.label} is unverified. I left the shelf as observed.`, "needs-review");
    scanLocations(candidates, ctx, reserve => {
      report.reserveObservations = reserve;
      const source = reserve.find(row => row.visibleUnits > 0);
      if (!source) {
        return complete(`I found no verified reserve units for the remaining ${requested - transfers.length} ${item.label} units. ${transfers.length} were verified on earlier trips.`, "needs-review");
      }
      const bin = candidates.find(entry => entry.target.id === source.locationId);
      // The multi-bin search may have ended away from the selected source.
      scanLocation(bin, ctx, fresh => {
        if (fresh.visibleUnits === null || fresh.visibleUnits < 1) return complete(`The count at ${fresh.location} could not be verified for pickup.`, "needs-review");
        pickUp(bin, fresh, slot);
      });
    });
  }

  if (holding) {
    requested ??= 1;
    return placeLoaded();
  }
  if (pending) return verifyPlaced(pending.slotReceipt);
  scanLocation(shelf, ctx, row => {
    shelfBefore = row;
    showInventory(row);
    if (row.visibleUnits === null) return unverified(row, "The shelf");
    requested ??= Math.max(0, shelf.expectedUnits - row.visibleUnits);
    if (requested === 0) return complete(`I verified that ${locationLabel(shelf)} already has ${row.visibleUnits} visible ${item.label} units.`);
    nextTrip(row);
  });
}

export function runPilotInventory(operation, args, ctx) {
  const locations = inventoryLocations(ctx, args);
  switch (operation) {
    case "find-stock":
    case "cycle-count":
    case "reconcile-stock": return finishCounts(operation, locations, args, ctx);
    case "audit-planogram": return auditPlanogram(locations, ctx);
    case "audit-price-tags":
    case "audit-promotion": return auditLabels(operation, args, ctx);
    case "prioritize-restock": return prioritize(locations, args, ctx);
    case "verify-restock": return verifyRestock(locations, args, ctx);
    case "restock-stock": return restock(locations, args, ctx);
  }
  return ctx.finish("That inventory workflow is unavailable.", "needs-review");
}
