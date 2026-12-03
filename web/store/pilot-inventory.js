import { capture } from "../autonomy/vision.js";
import { FIXTURES } from "./layout.js";
import { occupiedShelfSlots, restoreShelfUnit, SHELF_CAPACITY } from "./inventory.js";

export const inventoryOperations = {
  "catalog-product": { label: "Look up an exact product", item: "required", zone: "optional", examples: ["Look up the product details for whole milk"] },
  "find-stock": { label: "Find stock across locations", item: "required", zone: "optional", examples: ["Find all displays for oats", "Find stock across the store for 2 percent milk", "Find whole grain oats in the stockroom"] },
  "cycle-count": { label: "Cycle count visible stock", item: "optional", zone: "optional", examples: ["Cycle count whole grain oats", "Cycle count Aisle 8", "Cycle count the store"] },
  "reconcile-stock": { label: "Reconcile counted stock", item: "optional", zone: "optional", examples: ["Reconcile stock for oats", "Compare observed and expected stock in Electronics"] },
  "recount-discrepancies": { label: "Recount unresolved stock discrepancies", item: "optional", zone: "optional", examples: ["Recount discrepancies for oats"] },
  "stock-history": { label: "Review stock count history", item: "optional", zone: "optional", examples: ["Show stock count history for oats"] },
  "stock-lifecycle": { label: "Review inventory by stock state", item: "optional", zone: "optional", examples: ["Show inventory stock states for oats"] },
  "audit-planogram": { label: "Audit shelf layout", item: "optional", zone: "required", examples: ["Check the planogram in Aisle 8", "Audit the shelf layout in Dairy"] },
  "find-misplaced": { label: "Find misplaced merchandise", item: "optional", zone: "optional", ref: "optional", examples: ["Find misplaced merchandise across the sales floor", "Find misplaced oats"] },
  "correct-misplaced": { label: "Correct a verified wrong-slot placement", item: "optional", zone: "optional", ref: "optional", examples: ["Return misplaced item MISPLACED-101 to its shelf"] },
  "audit-price-tags": { label: "Audit shelf tags and prices", item: "optional", zone: "required", examples: ["Verify shelf prices in Aisle 8", "Check shelf tags at the milk cooler"] },
  "audit-promotion": { label: "Audit promotion readiness", item: "optional", zone: "required", examples: ["Check the promotion in Aisle 8", "Audit the endcap promotion in Aisle 8"] },
  "prioritize-restock": { label: "Prioritize replenishment", item: "optional", zone: "optional", examples: ["Show replenishment priorities", "Prioritize restock for whole grain oats"] },
  "plan-restock-routes": { label: "Plan verified replenishment stops", item: "optional", zone: "optional", examples: ["Plan replenishment routes"] },
  "verify-restock": { label: "Verify a completed restock", item: "required", zone: "optional", qty: "optional", examples: ["Verify restock for oats in Aisle 8", "Verify the milk restock"] },
  "restock-stock": { label: "Restock from reserve and verify", item: "required", zone: "optional", qty: "optional", examples: ["Restock whole grain oats from the back room", "Restock oats in Aisle 8", "Restock two units of oats"] },
  "restock-endcap": { label: "Replenish an endcap from reserve", item: "required", zone: "optional", qty: "optional", examples: ["Restock the endcap with jigsaw puzzles"] },
  "replenish-promotion": { label: "Replenish a promotional display from reserve", item: "required", zone: "optional", qty: "optional", examples: ["Replenish the jigsaw puzzle promotion"] },
  "return-overstock": { label: "Move verified overstock to reserve", item: "optional", zone: "optional", qty: "optional", examples: ["Return jigsaw puzzle overstock to reserve"] },
  "return-leftovers": { label: "Return the loaded restock leftover to reserve", item: "optional", zone: "optional", qty: "optional", examples: ["Return the leftover restock unit to reserve"] },
};

// 02-prefix restricted-circulation codes identify the simulator's own sample
// packages. They are separate from external UPC and pricing systems.
const productCatalog = [
  ["0291042600017", "rolled-oats", "Plain rolled oats", "510 g", 1],
  ["0291042600024", "milk", "Whole milk", "1 L", 1],
  ["0291042600031", "2-percent-milk", "2% reduced-fat milk", "1 L", 1],
  ["0291042600048", "skim-milk", "Skim milk", "1 L", 1],
  ["0291042600055", "rechargeable-aa", "Rechargeable NiMH AA", "AA", 4],
  ["0291042600062", "brown-rice", "Long-grain brown rice", "907 g", 1],
  ["0291042600079", "puzzle", "Landscape jigsaw", "500 pieces", 1],
].map(([barcode, itemId, variant, size, packCount]) => Object.freeze({ barcode, itemId, variant, size, packCount }));

export function pilotCatalogByBarcode(value) {
  return productCatalog.find(product => product.barcode === value) ?? null;
}

// These are part of the authored simulator fixture data. Reserve availability
// for every item and bin outside this seed remains unverified.
const reserveBins = [
  { binId: "stock-pallet-a", label: "Reserve bin A", itemId: "rolled-oats", units: 0, packSize: 2 },
  { binId: "stock-pallet-b", label: "Reserve bin B", itemId: "rolled-oats", units: 2, packSize: 2 },
  { binId: "stock-pallet-c", label: "Reserve bin C", itemId: "puzzle", units: 1, packSize: 2 },
];
const secondaryDisplays = [
  { zoneId: "aisle-08", id: "aisle-08-endcap", name: "Aisle 8 endcap", itemId: "rolled-oats", kind: "endcap", initialQty: 1, expectedUnits: 1, promotion: true },
  { zoneId: "toys", id: "toys-endcap", name: "Toys endcap", itemId: "puzzle", kind: "endcap", initialQty: 0, expectedUnits: 1, promotion: true },
  { zoneId: "dairy", id: "dairy-secondary-cooler", name: "Dairy secondary cooler", itemId: "milk", kind: "cooler", initialQty: 1, expectedUnits: 1 },
];
const retailFixtureData = {
  "aisle-08:rolled-oats": { expectedPrice: 329, priceLabel: 349, promotionRequired: true, promotionSign: false },
  "milk:milk": { expectedPrice: 349, priceLabel: 349 },
  "milk:2-percent-milk": { expectedPrice: 349, priceLabel: null },
  "milk:skim-milk": { expectedPrice: 329, priceLabel: 329 },
  "electronics:rechargeable-aa": { expectedPrice: 1299, priceLabel: 1299 },
  "toys:puzzle": { expectedPrice: 899, priceLabel: 899, promotionRequired: true, promotionSign: true },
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
  if (!fixture || !ctx.reserve || !ctx.items.has(bin.itemId)) return null;
  const [x, z, , depth] = fixture.rect;
  return {
    kind: "reserve", zoneId: ctx.reserve.id, target: { id: bin.binId, name: bin.label, rect: fixture.rect, approach: [x - 1.1, z + depth / 2] },
    item: ctx.items.get(bin.itemId), itemId: bin.itemId, expectedUnits: bin.units, packSize: bin.packSize,
    initialQty: pilotReserveUnits(ctx.storeInventory, bin.itemId, bin.binId),
  };
}

export function pilotInventoryLocations(ctx, args = {}) {
  const sales = ctx.productLocations.map(entry => ({
    ...entry, zoneId: entry.target.id, kind: "shelf", initialQty: SHELF_CAPACITY, expectedUnits: SHELF_CAPACITY,
  }));
  for (const display of secondaryDisplays) {
    const zone = ctx.targets.get(display.zoneId);
    const item = ctx.items.get(display.itemId);
    if (!zone?.rect || !item) continue;
    const [x, z, width, depth] = zone.rect;
    sales.push({
      ...display, item,
      target: { ...zone, id: display.id, name: display.name, rect: [x + width - .35, z, .35, depth] },
    });
  }
  const reserve = reserveBins.map(bin => reserveLocation(bin, ctx)).filter(Boolean);
  return [...sales, ...reserve].filter(row => (!args.itemId || args.itemId === row.itemId) && (!args.zoneId || args.zoneId === row.zoneId));
}

export function pilotInventoryLocationUnits(location, storeInventory) {
  if (location.kind === "reserve") return pilotReserveUnits(storeInventory, location.itemId, location.target.id);
  return storeInventory.pilot?.displayUnits?.[location.target.id] ?? location.initialQty;
}

export function takePilotDisplayUnit(storeInventory, location, slot) {
  const qty = pilotInventoryLocationUnits(location, storeInventory);
  if (slot !== qty || slot < 1 || location.kind === "shelf" || location.kind === "reserve") return false;
  (pilotState(storeInventory).displayUnits ??= {})[location.target.id] = qty - 1;
  return true;
}

function putInSlot(storeInventory, location, slot) {
  const { itemId, target, kind, expectedUnits } = location;
  if (kind === "shelf") return restoreShelfUnit(storeInventory, target.id, itemId, slot);
  const qty = pilotInventoryLocationUnits(location, storeInventory);
  if (slot !== qty + 1 || slot > expectedUnits) return false;
  (pilotState(storeInventory).displayUnits ??= {})[target.id] = slot;
  return true;
}

function locationLabel(location) {
  return location.target.name ?? location.target.label ?? location.target.id;
}

// Store a compact image of the actual virtual marker frame alongside the
// decoded labels without retaining one full RGBA buffer per count.
function cameraEvidence(frame) {
  if (!frame?.data || !frame.width || !frame.height) return null;
  const width = Math.floor(frame.width / 4);
  const height = Math.floor(frame.height / 4);
  let pixels = "";
  let nibble = 0;
  let count = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      nibble = (nibble << 1) | Number(frame.data[4 * ((y * 4 + 2) * frame.width + x * 4 + 2)] < 128);
      if (++count % 4 === 0) {
        pixels += nibble.toString(16);
        nibble = 0;
      }
    }
  }
  if (count % 4) pixels += (nibble << (4 - count % 4)).toString(16);
  return { width, height, encoding: "1-bit hex, high bit first", darkPixels: pixels };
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
    evidenceRef: verified ? `camera-${state.mapRevision}-${Math.round(state.elapsed)}-${target.id}` : null,
    cameraImage: verified ? cameraEvidence(state.frame) : null,
    systemUnits: kind === "reserve" ? pilotReserveUnits(storeInventory, itemId, target.id)
      : occupiedShelfSlots(storeInventory, target.id, itemId, pilotInventoryLocationUnits(location, storeInventory)).length,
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
    row.stockState = row.locationVerified ? "scan inconclusive" : "unverified";
    row.cameraImage = cameraEvidence(state.frame);
    done(row);
  };
  drive(location.target, () => scan(location.target, location.item, evidence => {
    const row = observation(location, ctx, evidence);
    row.observedFacings = (state.frame?.detections ?? []).filter(hit => hit.index > 0).map(hit => ({ slot: hit.index, label: hit.value }));
    done(row);
  }, { initialQty: pilotInventoryLocationUnits(location, ctx.storeInventory), phaseKind: location.kind === "reserve" ? "stock" : "shelf", onUnverified }),
  "travel", () => done({ ...observation(location, ctx, null, "The cart could not reach the mapped location."), stockState: "blocked" }));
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

const scopeMatches = (row, args) => (!args.itemId || args.itemId === row.itemId) && (!args.zoneId || args.zoneId === row.zoneId);
const countKey = row => `${row.locationId}:${row.itemId}`;
const HISTORY_LIMIT = 250;

function finishCounts(operation, locations, args, ctx) {
  if (!locations.length && (!args.itemId || (args.zoneId && args.zoneId !== ctx.reserve.id))) {
    return ctx.finish("There is no mapped stock location for that selection.", "needs-review", { kind: operation, rows: [] });
  }
  scanLocations(locations, ctx, checked => {
    const recount = operation === "recount-discrepancies";
    const reconcile = operation === "reconcile-stock" || recount;
    const rows = recount ? checked : [...checked, ...missingReserveRows(checked, args, ctx)];
    const pilot = pilotState(ctx.storeInventory);
    const history = pilot.stockCounts ??= {};
    const countLog = pilot.countLog ??= [];
    const pending = pilot.stockDiscrepancies ??= {};
    const sequence = pilot.countSequence = (pilot.countSequence ?? 0) + 1;
    for (const row of checked) {
      const key = countKey(row);
      const previous = history[key];
      if (operation === "cycle-count") row.previous = previous?.mapRevision === row.mapRevision ? previous : null;
      if (reconcile) {
        row.variance = row.visibleUnits === null ? null : row.visibleUnits - row.systemUnits;
        if (recount) row.previousDiscrepancy = pending[key] ?? null;
        if (row.variance === 0) delete pending[key];
        else pending[key] = { ...row, sequence, previousDiscrepancy: undefined };
      }
      if (row.visibleUnits !== null) history[key] = { visibleUnits: row.visibleUnits, capturedAt: row.capturedAt, mapRevision: row.mapRevision };
      countLog.push({ ...row, sequence, operation });
    }
    if (countLog.length > HISTORY_LIMIT) countLog.splice(0, countLog.length - HISTORY_LIMIT);
    const checkedLocations = rows.filter(row => row.visibleUnits !== null);
    const found = checkedLocations.filter(row => row.visibleUnits > 0);
    const unverified = rows.length - checkedLocations.length;
    const subject = args.itemId ? ctx.items.get(args.itemId).label : "the mapped stock";
    const highlights = found.slice(0, 4).map(row => `${row.location} (${row.visibleUnits})`).join(", ");
    const discrepancies = checkedLocations.filter(row => row.variance && row.variance !== 0).length;
    const outcome = operation === "find-stock" || operation === "catalog-product" ? foundSummary(subject, highlights, found.length, checkedLocations.length)
      : `${recount ? "Recount" : operation === "cycle-count" ? "Cycle count" : "Reconciliation"} checked ${checkedLocations.length} item locations${reconcile ? ` and found ${discrepancies} system-count discrepancies` : ""}.`;
    const product = args.itemId ? productCatalog.find(item => item.itemId === args.itemId) ?? { itemId: args.itemId } : undefined;
    ctx.finish(`${outcome}${unverified ? ` ${unverified} location entries remain unverified.` : ""}`, unverified || discrepancies ? "needs-review" : "complete", {
      kind: operation, source: "Virtual camera and simulated inventory ledger", rows, verifiedLocations: checkedLocations.length, unverifiedLocations: unverified, discrepancies, product,
    });
  });
}

function countHistory(operation, locations, args, ctx) {
  const pilot = pilotState(ctx.storeInventory);
  if (operation === "recount-discrepancies") {
    const pending = pilot.stockDiscrepancies ?? {};
    const current = locations.filter(location => pending[`${location.target.id}:${location.itemId}`]?.mapRevision === ctx.state.mapRevision);
    if (current.length) return finishCounts(operation, current, args, ctx);
    return ctx.finish("There are no unresolved count discrepancies recorded for this map and scope. Run a reconciliation to look for new differences.", "complete", { kind: operation, rows: [] });
  }
  const rows = (pilot.countLog ?? []).filter(row => scopeMatches(row, args));
  return ctx.finish(rows.length ? `I have ${rows.length} simulated count observations in this session.` : "There are no observations in this session for that selection.",
    "complete", { kind: operation, rows, pending: Object.values(pilot.stockDiscrepancies ?? {}).filter(row => scopeMatches(row, args)) });
}

function stockLifecycle(locations, args, ctx) {
  scanLocations(locations, ctx, checked => {
    const { ops, exceptions } = ctx.storeInventory.pilot ?? {};
    const rows = [...checked, ...missingReserveRows(checked, args, ctx)].map(row => ({
      ...row, lifecycle: row.visibleUnits === null ? "unverified" : row.visibleUnits === 0 ? "empty" : "available",
    }));
    const custody = (ops?.containers ?? []).flatMap(asset => {
      const contents = new Map();
      const order = ops.orders?.find(row => row.id === asset.orderId);
      if (asset.itemId && asset.qty > 0) contents.set(asset.itemId, asset.qty);
      for (const line of order?.lines ?? []) {
        for (const pick of line.picks ?? []) contents.set(pick.itemId, (contents.get(pick.itemId) ?? 0) + 1);
      }
      return [...contents].map(([itemId, units]) => ({
        itemId, zoneId: asset.zoneId, reference: asset.id, location: asset.zoneId, units,
        lifecycle: asset.status === "in transit" ? "in transit" : asset.condition === "damaged" ? "damaged"
          : asset.condition !== "intact" || asset.status === "on hold" ? "on hold" : order ? "reserved for an order"
          : asset.status === "awaiting handoff" ? "awaiting handoff" : "available",
        source: "simulated custody ledger",
      }));
    }).filter(row => scopeMatches(row, args));
    const holds = (exceptions?.custody ?? []).filter(row => scopeMatches(row, args))
      .map(row => ({ itemId: row.itemId, zoneId: row.zoneId, reference: row.id, lot: row.lot,
        lifecycle: row.acknowledged && row.observedBin === row.expectedBin && row.observedUnitId === row.sourceUnitId ? "on hold" : "unverified",
        source: "simulated hold ledger", lastRecordedAt: row.readAt }));
    const damaged = (exceptions?.damages ?? []).filter(row => scopeMatches(row, args))
      .map(row => ({ itemId: row.itemId, zoneId: row.zoneId, reference: row.id, units: 1, lifecycle: "damaged", source: "simulated exception ledger" }));
    const held = ctx.storeInventory.carrying;
    if (held?.itemId && !held.assetId && scopeMatches({ itemId: held.itemId }, args)) {
      custody.push({ itemId: held.itemId, units: 1, lifecycle: "in transit", location: "StockTrace cart", source: "simulated cart ledger" });
    }
    const unverified = rows.filter(row => row.lifecycle === "unverified").length;
    const suffix = unverified ? ` ${unverified} stock locations remain unverified.` : "";
    return ctx.finish(`I reviewed ${rows.length} shelf and reserve entries and ${custody.length + holds.length + damaged.length} custody records.${suffix}`, rows.length === 0 || unverified ? "needs-review" : "complete", {
      kind: "stock-lifecycle", rows, custody, holds, damaged, sources: { custody: ops ? "session ledger" : "unavailable", holds: exceptions ? "session ledger" : "unavailable" },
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

function prioritize(operation, locations, args, ctx) {
  const shelf = locations.filter(location => operation === "plan-restock-routes" ? location.kind !== "reserve" : location.kind === "shelf");
  if (!shelf.length) return ctx.finish("There are no mapped shelf locations in that scope.", "needs-review", { kind: operation, proposals: [] });
  scanLocations(shelf, ctx, observations => {
    const candidates = observations.filter(row => row.visibleUnits !== null && row.visibleUnits < row.expectedUnits)
      .sort((a, b) => a.visibleUnits - b.visibleUnits || a.location.localeCompare(b.location));
    const ids = new Set(candidates.map(row => row.itemId));
    scanLocations(pilotInventoryLocations(ctx, { itemId: args.itemId, zoneId: ctx.reserve.id }).filter(location => ids.has(location.itemId)), ctx, reserve => {
      const available = new Map(reserve.map(bin => [bin.locationId, bin.visibleUnits ?? 0]));
      const proposals = candidates.map(row => {
        const source = reserve.find(bin => bin.itemId === row.itemId && available.get(bin.locationId) > 0);
        const need = row.expectedUnits - row.visibleUnits;
        const proposedUnits = source ? Math.min(need, available.get(source.locationId)) : 0;
        if (source) available.set(source.locationId, available.get(source.locationId) - proposedUnits);
        return { itemId: row.itemId, zoneId: row.zoneId, destination: row.location, destinationId: row.locationId, need, visibleUnits: row.visibleUnits,
          reserveLocation: source?.location ?? null, sourceId: source?.locationId ?? null, proposedUnits,
          priority: row.visibleUnits === 0 ? "empty shelf" : "low shelf" };
      }).sort((a, b) => a.visibleUnits - b.visibleUnits || b.proposedUnits - a.proposedUnits || a.destination.localeCompare(b.destination));
      const actionable = proposals.filter(row => row.proposedUnits > 0).length;
      const unresolved = observations.filter(row => row.visibleUnits === null).length + proposals.filter(row => row.proposedUnits < row.need).length;
      const groups = new Map();
      for (const proposal of proposals.filter(row => row.proposedUnits)) {
        if (!groups.has(proposal.sourceId)) groups.set(proposal.sourceId, []);
        groups.get(proposal.sourceId).push({ destinationId: proposal.destinationId, itemId: proposal.itemId, trips: proposal.proposedUnits });
      }
      const routePlan = [...groups].map(([sourceId, stops]) => ({ sourceId, stops, unitsPerTrip: 1, checkpoints: ["source and tote match", "exact destination slot", "fresh placement scan"] }));
      ctx.finish(`I found ${proposals.length} shelves needing stock. ${actionable} have a verified source and ${unresolved} need a further check.`,
        unresolved ? "needs-review" : "complete", { kind: operation, proposals, observations, reserve, routePlan });
    });
  });
}

function verifyRestock(locations, args, ctx) {
  const eligible = locations.filter(location => location.kind !== "reserve");
  const primary = ctx.items.get(args.itemId)?.zoneId;
  const pilot = pilotState(ctx.storeInventory);
  const recorded = pilot.pendingRestockVerification?.slotReceipt ?? pilot.lastRestock?.transfer;
  const shelf = eligible.find(location => recorded?.itemId === args.itemId && location.target.id === recorded.destination)
    ?? eligible.find(location => location.kind === "shelf" && location.zoneId === primary) ?? (eligible.length === 1 ? eligible[0] : null);
  if (!shelf) return ctx.finish("Name an exact mapped shelf for the restock check.", "needs-review", { kind: "verify-restock" });
  scanLocation(shelf, ctx, row => {
    const expected = args.qty ?? row.expectedUnits;
    const satisfied = row.visibleUnits !== null && row.visibleUnits >= expected;
    const pending = pilot.pendingRestockVerification;
    if (pending?.slotReceipt?.itemId === row.itemId && pending.slotReceipt.destination === row.locationId) {
      const transfer = pending.slotReceipt;
      if (!confirmedPlacement(row, transfer)) {
        return ctx.finish(`I could not confirm the recorded placement in ${row.location}, slot ${transfer.slot}.`, "needs-review", {
          kind: "verify-restock", expectedUnits: expected, verifiedCount: satisfied, observation: row, pendingTransfer: transfer,
        });
      }
      const verified = saveVerifiedPlacement(pilot, row, transfer, pending.verifiedTransfers.length + 1);
      if (pending.verifiedTransfers.length + 1 < pending.requestedUnits) {
        const { requestedUnits, shelfBefore } = pending;
        (pilot.openRestocks ??= {})[countKey(row)] = {
          requestedUnits, shelfBefore, verifiedTransfers: [...pending.verifiedTransfers, verified],
        };
      }
    }
    const existing = pilot.lastRestock;
    const matchingReceipt = existing?.itemId === row.itemId && existing.transfer.destination === row.locationId && existing.mapRevision === row.mapRevision;
    const linked = matchingReceipt && row.visibleUnits !== null
      && row.observedFacings.some(hit => hit.slot === existing.transfer.slot && hit.label === `ST:SKU:${row.sku}`);
    const summary = row.visibleUnits === null ? `${row.location} could not be verified.`
      : `${row.location} shows ${row.visibleUnits} of ${expected} expected ${row.label} units.${linked ? " The simulated transfer record matches this shelf." : matchingReceipt ? " The exact receipt slot could not be reverified." : ""}`;
    ctx.finish(summary, satisfied && (!matchingReceipt || linked) ? "complete" : "needs-review", { kind: "verify-restock", expectedUnits: expected, verifiedCount: satisfied, observation: row, transfer: linked ? existing : null });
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

function restock(operation, locations, args, ctx) {
  const { state, storeInventory, items, wait, record, finish } = ctx;
  const item = items.get(args.itemId);
  const shelf = operation === "restock-stock"
    ? locations.find(location => location.kind === "shelf" && location.zoneId === (args.zoneId ?? item.zoneId))
    : locations.find(location => operation === "restock-endcap" ? location.kind === "endcap" : location.promotion);
  const toteId = "PILOT-TOTE-01";
  const transfers = [];
  const report = { kind: operation, source: "simulated cart and virtual camera", itemId: args.itemId, toteId, transfers };
  const pilot = pilotState(storeInventory);
  const pending = pilot.pendingRestockVerification;
  const openKey = shelf && `${shelf.target.id}:${args.itemId}`;
  const openRestocks = pilot.openRestocks ??= {};
  let holding = storeInventory.carrying;
  const recovering = holding?.restockProgress ?? pending ?? openRestocks[openKey];
  let requested = recovering?.requestedUnits ?? args.qty;
  let shelfBefore = recovering?.shelfBefore;
  let shelfAfter;
  const complete = (text, status = "complete") => finish(text, status, { ...report, requestedUnits: requested, shelfBefore, shelfAfter });
  if (!shelf) return complete("The cart needs a mapped shelf for this exact SKU.", "needs-review");
  if (pilot.pendingReserveReturn?.itemId === args.itemId) {
    return complete("A reserve return for this SKU still needs a fresh count. Verify that return before taking another unit.", "needs-review");
  }
  if (holding && (holding.itemId !== args.itemId || holding.pilotRestock?.destination !== shelf.target.id)) {
    return complete("The cart is already carrying an item for another task.", "needs-review");
  }
  if (pending && (pending.slotReceipt.itemId !== args.itemId || pending.slotReceipt.destination !== shelf.target.id)) {
    return complete("A previous shelf placement still needs verification. Check that item and shelf before starting a new restock.", "needs-review");
  }
  if (recovering?.requestedUnits != null && args.qty != null && args.qty !== recovering.requestedUnits) {
    return complete(`The interrupted restock was for ${recovering.requestedUnits} units. Resume that quantity or return the loaded unit to reserve before starting a different request.`, "needs-review");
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
    delete openRestocks[openKey];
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
      openRestocks[openKey] = progress();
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
        if (storeInventory.carrying !== holding || !putInSlot(storeInventory, shelf, transfer.slot)) {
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
    const candidates = pilotInventoryLocations(ctx, { itemId: args.itemId, zoneId: ctx.reserve.id });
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
    shelfBefore ??= row;
    showInventory(row);
    if (row.visibleUnits === null) return unverified(row, "The shelf");
    requested ??= Math.max(0, shelf.expectedUnits - row.visibleUnits);
    if (requested === 0) return complete(`I verified that ${locationLabel(shelf)} already has ${row.visibleUnits} visible ${item.label} units.`);
    nextTrip(row);
  });
}

const misplacedFixtures = [
  { id: "MISPLACED-101", itemId: "rolled-oats", zoneId: "aisle-07", sourceSlot: 1, destination: "aisle-08", destinationSlot: 2, condition: "intact" },
  { id: "MISPLACED-102", itemId: "milk", zoneId: "aisle-07", sourceSlot: 2, destination: "milk", destinationSlot: 1, condition: "temperature-sensitive" },
  { id: "MISPLACED-103", itemId: "puzzle", zoneId: "aisle-07", sourceSlot: 3, destination: "toys-endcap", destinationSlot: 1, condition: "intact" },
];

function markedCheckpoint(ctx, target, labels, label, phase, done, unavailable) {
  const { state, drive, wait } = ctx;
  drive(target, () => wait(label, phase, 900, () => {
    state.frame = (ctx.captureFrame ?? capture)(labels);
    const verified = labels.every((value, index) => state.frame.detections.some(hit => hit.index === index && hit.value === value));
    if (verified && !state.visited.includes(target.id)) state.visited.push(target.id);
    state.evidence.push({ kind: phase, targetId: target.id, identified: verified, labels: state.frame.detections.map(hit => hit.value), capturedAt: state.elapsed });
    done(verified);
  }), "travel", unavailable);
}

function checkMisplaced(row, ctx, complete) {
  const { targets, items, state } = ctx;
  const target = targets.get(row.zoneId);
  const item = items.get(row.itemId);
  const unverified = () => complete({ ...row, verified: false, source: "unavailable", capturedAt: state.elapsed });
  if (!target || !item) return unverified();
  return markedCheckpoint(ctx, target, [
    `ST:BAY:${target.id.toUpperCase()}`, `ST:LOC:${row.id}`, `ST:SKU:${item.sku}`,
    `ST:SLOT:${row.sourceSlot}`, `ST:COND:${row.condition}`,
  ], "Read misplaced shelf marker and SKU", "shelf", verified => complete({
    ...row, label: item.label, verified, source: verified ? "virtual side-rack marker scan" : "unavailable", capturedAt: state.elapsed,
  }), unverified);
}

function findMisplaced(operation, args, ctx) {
  const { storeInventory, items, state, finish, wait, record } = ctx;
  const pilot = pilotState(storeInventory);
  const fixtures = pilot.misplaced ??= misplacedFixtures.map(entry => ({ ...entry, status: "on wrong shelf" }));
  const candidates = fixtures.filter(row => row.status !== "verified" && scopeMatches(row, args) && (!args.ref || row.id === args.ref));
  const report = (message, status, rows) => finish(message, status, { kind: operation, rows });
  if (operation === "find-misplaced") {
    const rows = [];
    return scanFixtures();

    function scanFixtures() {
      const row = candidates.shift();
      if (row) {
        if (row.status !== "on wrong shelf") {
          rows.push({ ...row, verified: false, source: "simulated movement ledger" });
          return scanFixtures();
        }
        return checkMisplaced(row, ctx, observed => { rows.push(observed); scanFixtures(); });
      }
      if (args.ref) return summarize([]);
      return scanLocations(pilotInventoryLocations(ctx, { zoneId: args.zoneId }).filter(location => location.kind !== "reserve"), ctx, summarize);
    }

    function summarize(observations) {
      for (const observed of observations) {
        for (const facing of observed.observedFacings.filter(hit => hit.label.startsWith("ST:SKU:") && hit.label !== `ST:SKU:${observed.sku}`)) {
          const itemId = facing.label.slice(7).toLowerCase();
          if (args.itemId && args.itemId !== itemId) continue;
          rows.push({ itemId: items.has(itemId) ? itemId : null, skuLabel: facing.label, expectedSku: observed.sku,
            zoneId: observed.zoneId, sourceSlot: facing.slot, location: observed.location, status: "associate review",
            verified: true, source: "virtual shelf marker scan", capturedAt: observed.capturedAt });
        }
      }
      const verified = rows.filter(row => row.verified).length;
      const incomplete = rows.length - verified + rows.filter(row => row.status === "associate review").length
        + observations.filter(row => row.visibleUnits === null && row.observedFacings.length < SHELF_CAPACITY).length;
      const highlights = rows.filter(row => row.verified && row.id).slice(0, 3).map(row => `${row.id} (${items.get(row.itemId)?.label})`).join(", ");
      return report(`I found ${verified} wrong-slot observations.${highlights ? ` Tagged items\u00a0${highlights}.` : ""}${incomplete ? ` ${incomplete} checks need review.` : ""}`,
        incomplete || (args.ref && !verified) ? "needs-review" : "complete", rows);
    }
  }

  const row = candidates.length === 1 ? candidates[0] : null;
  if (!row) return report(candidates.length ? `Choose one misplaced item by reference: ${candidates.map(entry => entry.id).join(", ")}.` : "There is no outstanding misplaced item for that selection.", "needs-review", candidates.map(entry => ({ ...entry })));
  const item = items.get(row.itemId);
  const destination = pilotInventoryLocations(ctx, { itemId: row.itemId }).find(location => location.target.id === row.destination);
  const holding = () => storeInventory.carrying?.pilotInventoryMove === row.id;
  const close = (message, status = "needs-review") => report(message, status, [{ ...row }]);
  if (!item || !destination || row.condition !== "intact") return close("The exact route, slot, or item condition needs associate review before I can move it.");
  if (pilot.pendingRestockVerification?.slotReceipt?.destination === destination.target.id) {
    return close("A restock placement at this destination still needs verification before another unit can be moved there.");
  }
  if (storeInventory.carrying && !holding()) return close("The cart already has a load for another task.");
  const empty = observed => observed.visibleUnits !== null && observed.observedFacings.some(hit => hit.slot === row.destinationSlot && hit.label === `ST:LOC:EMPTY-${row.destinationSlot}`);
  if (row.status === "placed, scan pending") return verifyPlacement();
  if (holding()) return place();

  return scanLocation(destination, ctx, observed => {
    if (!empty(observed)) return close(`The assigned destination at ${locationLabel(destination)}, slot ${row.destinationSlot}, is occupied or unverified. The item will stay on the wrong shelf for associate review.`);
    return checkMisplaced(row, ctx, observedSource => {
      if (!observedSource.verified || storeInventory.carrying || row.status !== "on wrong shelf") {
        return close("The source shelf, item, or condition could not be verified for pickup.");
      }
      wait("Pick up the identified wrong-slot item", "pickup", 900, () => {
        if (storeInventory.carrying || row.status !== "on wrong shelf") return close("The source item changed before pickup.");
        row.status = "in transit";
        row.pickedUpAt = state.elapsed;
        storeInventory.carrying = state.cargo = { itemId: row.itemId, label: item.label, status: "carrying", pilotInventoryMove: row.id };
        state.stage++;
        place();
      }, { itemId: row.itemId, label: item.label, originZoneId: row.zoneId, originSlot: row.sourceSlot });
    });
  });

  function place() {
    return scanLocation(destination, ctx, observed => {
      if (!empty(observed)) return close(`I couldn’t verify a vacancy at ${locationLabel(destination)}, slot ${row.destinationSlot}. The unit remains on the cart.`);
      wait("Return item to its verified shelf slot", "restore", 950, () => {
        if (!holding() || !putInSlot(storeInventory, destination, row.destinationSlot)) return close("The cart or destination changed before placement.");
        storeInventory.carrying = state.cargo = null;
        state.shelfVacancies = storeInventory.shelfVacancies;
        row.status = "placed, scan pending";
        row.placement = { beforeUnits: observed.visibleUnits, slot: row.destinationSlot, placedAt: state.elapsed };
        state.stage++;
        verifyPlacement();
      }, { itemId: row.itemId, label: item.label, originZoneId: row.destination, originSlot: row.destinationSlot });
    });
  }

  function verifyPlacement() {
    return scanLocation(destination, ctx, observed => {
      if (!confirmedPlacement(observed, row.placement)) return close("I placed the item and retained the exact slot receipt. The fresh scan could not confirm it yet.");
      row.status = "verified";
      row.placement = { ...row.placement, afterUnits: observed.visibleUnits, verifiedAt: observed.capturedAt };
      record(`Verified ${item.label} back in ${locationLabel(destination)}, slot ${row.destinationSlot}.`, "evidence", "good");
      return close(`I recovered ${row.id} and verified ${item.label} in ${locationLabel(destination)}, slot ${row.destinationSlot}.`, "complete");
    });
  }
}

function returnToReserve(operation, args, ctx) {
  const { storeInventory, state, items, dock, reserve, finish, wait, record } = ctx;
  const pilot = pilotState(storeInventory);
  const leftovers = operation === "return-leftovers";
  const overstock = pilot.overstock ??= { id: "OVERSTOCK-101", itemId: "puzzle", source: dock.id, reserve: "stock-pallet-c", status: "staged" };
  const pending = pilot.pendingReserveReturn;
  const holding = storeInventory.carrying;
  const transfer = leftovers ? holding?.pilotRestock : holding?.pilotInventoryMove === overstock.id ? overstock : null;
  const itemId = leftovers ? transfer?.itemId ?? pending?.itemId : overstock.itemId;
  const binId = leftovers ? transfer?.source ?? pending?.binId : overstock.reserve;
  const item = items.get(itemId);
  const destination = pilotInventoryLocations(ctx, { itemId, zoneId: reserve.id }).find(row => row.target.id === binId);
  const complete = (message, status = "needs-review", receipt = pending) => finish(message, status, {
    kind: operation, source: "simulated cart and virtual camera", itemId, binId, receipt: receipt ?? null,
  });

  if (args.qty != null && args.qty !== 1) return complete("This workflow handles one identified unit at a time.");
  if ((args.itemId && args.itemId !== itemId) || (args.zoneId && ![dock.id, reserve.id].includes(args.zoneId))) {
    return complete("The exact return item or approved route does not match this request.");
  }
  if (pending && (pending.operation !== operation || pending.itemId !== itemId || pending.binId !== binId)) {
    return complete("A previous reserve return needs verification before another transfer.");
  }
  if (!item || !destination) return complete(leftovers ? "There is no loaded restock unit with a verified reserve origin." : "No verified overstock matches this selection.");
  if (pending) return verifyReturn(pending);
  if (holding && !transfer) return complete("The cart is holding another load. Finish its assigned handoff first.");
  if (!leftovers && !holding && overstock.status !== "staged") return complete("No tagged overstock remains at the service dock.", "complete");
  if (holding) return unload(holding);
  const toteId = overstock.id;
  const sourceLabels = [`ST:BAY:${dock.id.toUpperCase()}`, `ST:TOTE:${toteId}`, `ST:SKU:${item.sku}`, "ST:COND:intact"];
  return scanLocation(destination, ctx, row => {
    if (!hasRoom(row)) return complete(`I couldn’t verify available space in ${locationLabel(destination)}. The overstock remains at the dock.`);
    return markedCheckpoint(ctx, dock, sourceLabels, "Read staged overstock label and condition", "pickup", identified => {
      if (!identified || storeInventory.carrying || overstock.status !== "staged") return complete("The tagged overstock could not be verified for pickup.");
      const load = { itemId, label: item.label, status: "carrying", pilotInventoryMove: overstock.id };
      overstock.status = "in transit";
      overstock.pickedUpAt = state.elapsed;
      storeInventory.carrying = state.cargo = load;
      state.stage++;
      return unload(load);
    }, () => complete("The cart couldn’t reach the staged overstock."));
  });

  function hasRoom(row) {
    return row.visibleUnits !== null && row.visibleUnits === pilotReserveUnits(storeInventory, itemId, binId) && row.visibleUnits < SHELF_CAPACITY;
  }

  function unload(load) {
    return scanLocation(destination, ctx, row => {
      if (!hasRoom(row)) return complete(`I couldn’t verify space in ${locationLabel(destination)}. The unit remains on the cart.`);
      const toteId = leftovers ? transfer.toteId : overstock.id;
      const labels = [`ST:LOC:${binId.toUpperCase()}`, `ST:TOTE:${toteId}`, `ST:SKU:${item.sku}`];
      return wait("Verify tote, SKU and exact reserve return location", "restore", 920, () => {
        state.frame = (ctx.captureFrame ?? capture)(labels);
        const identified = labels.every((value, index) => state.frame.detections.some(hit => hit.index === index && hit.value === value));
        if (!identified || storeInventory.carrying !== load || !hasRoom(row)) return complete("The reserve return labels or count did not match. The unit remains on the cart.");
        const receipt = { operation, itemId, binId, toteId, beforeUnits: row.visibleUnits, placedAt: state.elapsed,
          ...(leftovers && { restockDestination: transfer.destination }) };
        pilot.pendingReserveReturn = receipt;
        writeReserveUnits(storeInventory, binId, row.visibleUnits + 1);
        storeInventory.carrying = state.cargo = null;
        if (!leftovers) overstock.status = "placed, scan pending";
        state.stage++;
        return verifyReturn(receipt);
      }, { itemId, label: item.label, originZoneId: binId, originSlot: row.visibleUnits + 1 });
    });
  }

  function verifyReturn(receipt) {
    return scanLocation(destination, ctx, row => {
      if (row.visibleUnits !== receipt.beforeUnits + 1) return complete("I left the unit at its reserve bin. Its placement remains open until a fresh count confirms it.", "needs-review", receipt);
      const verified = { ...receipt, afterUnits: row.visibleUnits, verifiedAt: row.capturedAt };
      pilot.pendingReserveReturn = null;
      pilot.lastReserveReturn = verified;
      if (receipt.restockDestination) delete pilot.openRestocks?.[`${receipt.restockDestination}:${itemId}`];
      if (!leftovers) overstock.status = "verified";
      record(`Verified ${item.label} returned to ${locationLabel(destination)}.`, "evidence", "good");
      return complete(`I returned one unit of ${item.label} to ${locationLabel(destination)} and verified its new count of ${row.visibleUnits}.`, "complete", verified);
    });
  }
}

export function runPilotInventory(operation, args, ctx) {
  const locations = pilotInventoryLocations(ctx, args);
  switch (operation) {
    case "catalog-product":
    case "find-stock":
    case "cycle-count":
    case "reconcile-stock": return finishCounts(operation, locations, args, ctx);
    case "recount-discrepancies":
    case "stock-history": return countHistory(operation, locations, args, ctx);
    case "stock-lifecycle": return stockLifecycle(locations, args, ctx);
    case "find-misplaced":
    case "correct-misplaced": return findMisplaced(operation, args, ctx);
    case "audit-planogram": return auditPlanogram(locations, ctx);
    case "audit-price-tags":
    case "audit-promotion": return auditLabels(operation, args, ctx);
    case "prioritize-restock":
    case "plan-restock-routes": return prioritize(operation, locations, args, ctx);
    case "verify-restock": return verifyRestock(locations, args, ctx);
    case "restock-stock":
    case "restock-endcap":
    case "replenish-promotion": return restock(operation, locations, args, ctx);
    case "return-overstock":
    case "return-leftovers": return returnToReserve(operation, args, ctx);
  }
  return ctx.finish("That inventory workflow is unavailable.", "needs-review");
}
