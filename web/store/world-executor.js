import { findFloorReturn, SHELF_CAPACITY } from "./inventory.js";
import { WORLD_LOCATIONS, WORLD_OBJECTS, WORLD_PRODUCT_LOCATIONS, WORLD_ZONES, getFixtureLocations, getWorldProduct, worldSlotOccupied, writeWorldSlot } from "./world-catalog.js";

const actionFields = {
  scan: ["itemId", "zoneId", "locationId", "scope", "when"],
  lookup: ["itemId", "zoneId", "locationId", "scope", "when"],
  inspect: ["zoneId", "locationId", "when"],
  navigate: ["zoneId", "locationId", "when"],
  report: ["when"],
  return: ["placementId", "when"],
  transfer: ["sourceSlotId", "destinationSlotId", "when"],
  associate: ["zoneId", "message", "when"],
};
const knownFields = new Set(["action", ...Object.values(actionFields).flat()]);
const scopes = new Set(["sales", "reserve", "all"]);
const stepConditions = new Set(["previous-empty", "previous-found", "previous-unknown"]);
const worldZones = new Set(WORLD_ZONES.map(row => row.id));
const worldLocations = new Map(WORLD_LOCATIONS.map(row => [row.id, row]));
const worldObjects = new Map(WORLD_OBJECTS.map(row => [row.objectId ?? row.id, row]));
const worldSlots = new Map(WORLD_PRODUCT_LOCATIONS.flatMap(location => location.slots.map(slot => [slot.id, { location, slot }])));
const maxSteps = 8;
const frameSlots = 8;

const isRecord = value => value && typeof value === "object" && !Array.isArray(value);

function mappedLocation(id) {
  const location = worldLocations.get(id);
  if (location) return location;
  const object = worldObjects.get(id);
  if (!object) return null;
  const fixture = getFixtureLocations(object.id)[0];
  return { ...object, name: object.label, object: true, approach: object.approach ?? fixture?.approach
    ?? (object.kind === "zone" ? object.position : undefined), approaches: object.approaches ?? fixture?.approaches };
}

export function validateWorldPlan(input, { zones = worldZones } = {}) {
  if (!isRecord(input) || Object.keys(input).some(key => key !== "steps")
      || !Array.isArray(input.steps) || !input.steps.length || input.steps.length > maxSteps) return null;
  const steps = [];
  let precedingScan;
  for (const raw of input.steps) {
    if (!isRecord(raw) || !Object.hasOwn(actionFields, raw.action)) return null;
    const fields = actionFields[raw.action];
    if (Object.entries(raw).some(([key, value]) =>
      !knownFields.has(key) || (key !== "action" && !fields.includes(key) && value != null))) return null;
    const step = { action: raw.action };
    if (fields.includes("itemId") && raw.itemId != null) {
      if (typeof raw.itemId !== "string" || !getWorldProduct(raw.itemId)) return null;
      step.itemId = raw.itemId;
    }
    if (fields.includes("zoneId") && raw.zoneId != null) {
      if (typeof raw.zoneId !== "string" || !zones.has(raw.zoneId)) return null;
      step.zoneId = raw.zoneId;
    }
    if (fields.includes("locationId") && raw.locationId != null) {
      const location = typeof raw.locationId === "string" && mappedLocation(raw.locationId);
      if (!location || (step.zoneId && location.zoneId !== step.zoneId)) return null;
      if (["navigate", "inspect"].includes(step.action) &&
          (!location.approach || (!zones.has(location.zoneId) && location.kind !== "waypoint"))) return null;
      if (step.action === "scan" && location.object && !getFixtureLocations(location.id).length) return null;
      step.locationId = raw.locationId;
    }
    if (fields.includes("scope")) {
      step.scope = raw.scope ?? (step.action === "lookup" ? "all" : "sales");
      if (!scopes.has(step.scope)) return null;
    }
    if (raw.when != null) {
      if (!stepConditions.has(raw.when) || !precedingScan || (
        ["scan", "lookup"].includes(step.action) && step.itemId !== precedingScan.itemId
      )) return null;
      step.when = raw.when;
    }
    if (["navigate", "inspect"].includes(step.action) && !step.zoneId && !step.locationId) return null;
    if (step.action === "return") {
      if (typeof raw.placementId !== "string" || !/^floor-[1-9]\d{0,8}$/.test(raw.placementId)) return null;
      step.placementId = raw.placementId;
    }
    if (step.action === "associate") {
      if (typeof raw.message !== "string" || !raw.message.trim() || raw.message.length > 220) return null;
      step.message = raw.message.trim();
    }
    if (step.action === "transfer") {
      const source = worldSlots.get(raw.sourceSlotId);
      const destination = worldSlots.get(raw.destinationSlotId);
      if (!source || !destination || source.slot.id === destination.slot.id || source.slot.itemId !== destination.slot.itemId
          || (step.when && precedingScan.itemId !== source.slot.itemId)) return null;
      step.sourceSlotId = source.slot.id;
      step.destinationSlotId = destination.slot.id;
    }
    if (step.action === "scan" && !step.when) precedingScan = step;
    steps.push(step);
  }
  if (steps.every(step => step.action === "report")) return null;
  return { steps };
}

export function summarizeWorldPlan(plan) {
  const scans = plan.steps.filter(step => step.action === "scan");
  const lookups = plan.steps.filter(step => step.action === "lookup");
  const subject = (scans.length ? scans : lookups).find(step => step.itemId)?.itemId;
  const name = subject && getWorldProduct(subject)?.label;
  if (scans.length) return name ? `Check modeled stock for ${name}` : "Check modeled store stock";
  if (lookups.length) return name ? `Find mapped locations for ${name}` : "Find mapped store products";
  if (plan.steps.some(step => step.action === "inspect")) return "Inspect mapped store locations";
  const transfer = plan.steps.find(step => step.action === "transfer");
  if (transfer) {
    const source = worldSlots.get(transfer.sourceSlotId);
    const destination = worldSlots.get(transfer.destinationSlotId);
    return `Transfer one ${getWorldProduct(source.slot.itemId).label} from ${source.location.name} to ${destination.location.name}`;
  }
  return "Run a store plan";
}

function scopedLocations(step) {
  const location = mappedLocation(step.locationId);
  return WORLD_PRODUCT_LOCATIONS.filter(row =>
    (!step.itemId || row.itemId === step.itemId) && (!step.zoneId || row.zoneId === step.zoneId) &&
    (!location || (location.object ? row.fixtureId === location.id : row.locationId === location.id)) &&
    (step.scope === "all" || row.kind === (step.scope === "sales" ? "shelf" : "reserve")));
}

function locationRow(location) {
  const { locationId, fixtureId, zoneId, kind, name, itemId, slots } = location;
  return { locationId, fixtureId, zoneId, kind, name, itemId, label: getWorldProduct(itemId).label, slotCount: slots.length };
}

function subjects(step, result) {
  const label = step.itemId ? getWorldProduct(step.itemId).label : null;
  const scope = { sales: "sales-floor", reserve: "back-room", all: "store" }[step.scope];
  if (!result.rows.length) return `There’s no modeled ${scope} location${label ? ` for ${label}` : ""} in that scope.`;
  if (step.action === "lookup") {
    const names = [...new Set(result.rows.map(row => row.name))];
    if (!label && step.locationId) {
      const address = mappedLocation(step.locationId);
      const kind = address?.object ? address.kind : "stock location";
      return `${address.name} is a mapped ${kind}. Stock and operating status require a fresh check.`;
    }
    return `${label ? `${label} is` : "Products are"} mapped at ${names.slice(0, 5).join(", ")}${names.length > 5 ? ` and ${names.length - 5} other locations` : ""}. Stock requires a scan.`;
  }
  if (!label) {
    return `Checked ${result.rows.length} ${scope} product placements. ${result.rows.filter(row => row.status === "verified").length} counts verified. See the evidence for each product.`;
  }
  const lines = result.rows.slice(0, 6).map(row => row.status === "verified"
    ? `${row.name} · ${row.quantity} ${row.quantity === 1 ? "unit" : "units"}`
    : `${row.name} · ${row.status === "blocked" ? "route blocked" : "count unverified"}`);
  const remaining = result.rows.length - lines.length;
  const missing = result.unmappedScopes?.map(scope => scope === "reserve"
    ? "Back-room stock is unverified because this product has no mapped reserve bin."
    : "Sales-floor stock is unverified because this product has no mapped shelf.");
  return [`${label}: ${lines.join(". ")}${remaining ? `. ${remaining} more in the evidence` : ""}.`, ...(missing ?? [])].join(" ");
}

export function executeWorldPlan(plan, ctx) {
  const { state, storeInventory, targets, drive, wait, focus, captureFrame, record, finish, items, returnFloorItem, notify, planRoute } = ctx;
  const results = [];
  let priorScan;
  let needsReview = false;
  let index = 0;

  function finishPlan() {
    const summary = results.map(result => result.summary).filter(Boolean).join(" ");
    const latest = new Map();
    for (const result of results.filter(row => row.action === "scan")) {
      for (const row of result.rows ?? []) latest.set(`${row.locationId}:${row.itemId}`, row);
    }
    const scanRows = [...latest.values()];
    if (scanRows.length) {
      state.inventoryReport = {
        source: "Most recent simulated camera read at each scanned product placement",
        rows: scanRows.map(row => ({
          itemId: row.itemId, label: row.label, zoneId: row.zoneId, zoneLabel: row.name,
          shelf: row.kind === "shelf" ? row.quantity : null, aisle: null, reserve: row.kind === "reserve" ? row.quantity : null,
        })),
      };
      if (new Set(scanRows.map(row => row.itemId)).size === 1 && !state.cargo) {
        const sum = kind => {
          const rows = scanRows.filter(row => row.kind === kind);
          return rows.length && rows.every(row => row.quantity !== null) ? rows.reduce((total, row) => total + row.quantity, 0) : null;
        };
        state.inventory = {
          item: scanRows[0].label, shelf: sum("shelf"), reserve: sum("reserve"),
          expectedShelf: scanRows.filter(row => row.kind === "shelf").reduce((total, row) => total + row.slotCount, 0),
        };
      }
    }
    const report = {
      kind: "world-plan", mode: "simulation", source: "Virtual cart observations and mapped product placements", mapRevision: state.mapRevision,
      steps: results, rows: results.flatMap(result => result.rows ?? []), lastScan: state.evidence.at(-1) ?? null,
    };
    if (results.some(result => result.action === "scan" && result.unverified)) state.checks.evidence = "blocked";
    return finish(summary || "No additional steps were needed.", needsReview ? "needs-review" : "complete", report);
  }

  function recordStep(step, result) {
    const entry = { step: index + 1, action: step.action, ...result };
    results.push(entry);
    if (["blocked", "failed", "unknown", "unmapped"].includes(result.status)) needsReview = true;
    if (step.action === "scan" && !step.when) priorScan = result;
    index++;
    next();
  }

  function next() {
    if (index >= plan.steps.length) return finishPlan();
    const step = plan.steps[index];
    if (step.when && step.when !== `previous-${priorScan?.status}`) {
      return recordStep(step, { status: "skipped", condition: step.when, observed: priorScan?.status ?? null });
    }
    if (step.action === "report") return recordStep(step, { status: "complete" });
    if (step.action === "scan" || step.action === "lookup") return inspect(step);
    if (step.action === "return") return returnPlacement(step);
    if (step.action === "transfer") return transferUnit(step);
    if (step.action === "associate") return contactAssociate(step);
    const location = mappedLocation(step.locationId);
    const zoneId = location?.zoneId ?? step.zoneId;
    const target = targets.get(zoneId) ?? { id: location.id, name: location.name, approach: location.approach };
    const name = location?.name ?? target.name;
    const arrival = { zoneId: zoneId ?? null, locationId: step.locationId ?? null };
    const arrive = scanTarget => {
      if (zoneId && !state.visited.includes(zoneId)) state.visited.push(zoneId);
      if (step.action === "inspect") {
        return ctx.scan(scanTarget ?? target, null, () => recordStep(step, {
          ...arrival, status: "complete", markerVerified: true, summary: `Verified the simulated location marker at ${name}.`,
        }), { onUnverified: () => recordStep(step, {
          ...arrival, status: "unknown", markerVerified: false, summary: `I reached ${name}, but its location marker was unreadable.`,
        }) });
      }
      return recordStep(step, { ...arrival, status: "complete", summary: `Arrived at ${name}.` });
    };
    const blocked = () => recordStep(step, { ...arrival, status: "blocked", summary: `There’s no clear route to ${name}.` });
    return location ? driveLocation(location, target, arrive, blocked) : drive(target, arrive, "travel", blocked);
  }

  function driveLocation(location, parent, arrive, blocked, scanFace = false) {
    const approach = location.approach ?? parent.approach;
    let target = { ...parent, id: location.locationId ?? location.id, name: location.name, approach, number: null };
    if (planRoute && !planRoute(target)) {
      target = ((scanFace ? location.scanApproaches : location.approaches) ?? [])
        .map(point => ({ ...target, approach: point }))
        .find(candidate => planRoute(candidate));
      if (!target) return blocked();
    }
    return drive(target, () => arrive(target), "travel", blocked);
  }

  function inspect(step) {
    const locations = scopedLocations(step);
    const rows = [];
    function finishInspection() {
      const unmappedScopes = step.action === "scan" && step.itemId && step.scope === "all" && !step.zoneId && !step.locationId
        ? [["sales", "shelf"], ["reserve", "reserve"]].filter(([, kind]) => !locations.some(row => row.kind === kind)).map(([scope]) => scope)
        : [];
      const unverified = step.action === "scan" && (!rows.length || unmappedScopes.length > 0 || rows.some(row => row.status !== "verified"));
      const verifiedUnits = rows.reduce((sum, row) => sum + (row.verifiedUnits ?? 0), 0);
      const status = step.action === "lookup" ? rows.length ? "complete" : "unmapped"
        : !rows.length || unverified && !verifiedUnits ? "unknown" : verifiedUnits > 0 ? "found" : "empty";
      const outcome = { itemId: step.itemId ?? null, zoneId: step.zoneId ?? null, locationId: step.locationId ?? null, scope: step.scope, status, unverified, rows };
      if (unmappedScopes.length) outcome.unmappedScopes = unmappedScopes;
      if (step.action === "scan" && unverified) needsReview = true;
      recordStep(step, { ...outcome, summary: subjects(step, outcome) });
    }
    if (step.action === "lookup") {
      const object = mappedLocation(step.locationId);
      if (!step.itemId && object?.object) {
        const { name, kind, zoneId, position, rect } = object;
        rows.push({ name, kind, zoneId, position, rect, locationId: step.locationId, status: "mapped", quantity: null });
      }
      rows.push(...locations.map(location => ({
        ...locationRow(location), status: "mapped", quantity: null, slots: location.slots.map(({ id, slot, position }) => ({ id, slot, position })),
      })));
      return finishInspection();
    }
    let cursor = 0;
    function nextLocation() {
      const location = locations[cursor++];
      if (!location) return finishInspection();
      const parent = targets.get(location.zoneId);
      const blocked = () => {
        rows.push({ ...locationRow(location), status: "blocked", quantity: null, verifiedUnits: 0, slots: [], at: Math.round(state.elapsed) });
        record(`Could not reach ${location.name}; stock remains unverified.`, "evidence", "warn");
        nextLocation();
      };
      if (!parent) return blocked();
      return driveLocation(location, parent, target => scanLocation(location, target, row => {
        rows.push(row);
        nextLocation();
      }), blocked, true);
    }
    return nextLocation();
  }

  function scanLocation(location, target, done, exactSlot) {
    focus(target);
    const product = getWorldProduct(location.itemId);
    const scanSlots = exactSlot ? [exactSlot] : location.slots;
    const [x, , z] = scanSlots[Math.floor(scanSlots.length / 2)].position;
    const spot = exactSlot ? `${location.name}, slot ${exactSlot.slot}` : location.name;
    state.focus.scanPoint = [x, z];
    state.heading = Math.atan2(x - state.position[0], z - state.position[1]);
    const phaseKind = location.kind === "reserve" ? "stock" : "shelf";
    const markers = [];
    let cursor = 0;
    const bay = `ST:BAY:${location.locationId.toUpperCase()}`;
    const sku = `ST:SKU:${product.sku}`;

    function batch() {
      const slots = scanSlots.slice(cursor, cursor + frameSlots);
      state.hardware.npu = "inference";
      state.hardware.servoUs = phaseKind === "stock" ? 1320 : 1680;
      wait(`Scan ${spot} for ${product.label}`, phaseKind, 1080, () => {
        const empty = slots.map(slot => `ST:LOC:EMPTY-${slot.slot}`);
        state.frame = captureFrame([bay, ...slots.map((slot, index) => worldSlotOccupied(slot, storeInventory) ? sku : empty[index])]);
        const hits = new Map(state.frame.detections.map(hit => [hit.index, hit.value]));
        const bayVerified = hits.get(0) === bay;
        for (const [index, slot] of slots.entries()) {
          const marker = hits.get(index + 1);
          const observed = !bayVerified ? null : marker === sku ? true : marker === empty[index] ? false : null;
          markers.push({ id: slot.id, slot: slot.slot, position: slot.position, occupied: observed });
        }
        cursor += slots.length;
        if (cursor < scanSlots.length) return batch();
        const verifiedUnits = markers.filter(slot => slot.occupied === true).length;
        const identified = markers.every(slot => slot.occupied !== null);
        const row = { ...locationRow(location), status: identified ? "verified" : "unreadable", quantity: identified ? verifiedUnits : null,
          verifiedUnits, slots: markers, at: Math.round(state.elapsed), source: "virtual camera" };
        state.hardware.npu = "complete";
        state.hardware.servoUs = 1500;
        state.checks.evidence = identified ? "passed" : "blocked";
        state.observation = identified
          ? `${spot} · ${verifiedUnits} visible ${product.label}`
          : `${spot} · ${product.label} count unverified`;
        state.evidence.push({
          targetId: location.zoneId, locationId: location.locationId, kind: phaseKind, item: product.label, sku: product.sku,
          visibleQty: row.quantity, identified, capturedAt: row.at, source: row.source, ...(exactSlot && { slotId: exactSlot.id }),
        });
        if (identified) {
          state.stage++;
          if (!state.visited.includes(location.zoneId)) state.visited.push(location.zoneId);
          state.counters[phaseKind === "stock" ? "stock" : "shelves"]++;
        }
        record(state.observation, "evidence", identified ? "good" : "warn");
        done(row);
      });
    }
    batch();
  }

  function transferUnit(step) {
    const { sourceSlotId, destinationSlotId } = step;
    const source = worldSlots.get(sourceSlotId);
    const destination = worldSlots.get(destinationSlotId);
    const { itemId } = source.slot;
    const { label } = getWorldProduct(itemId);
    const observations = [];
    const identifier = { sourceSlotId, destinationSlotId, itemId };
    const fail = summary => recordStep(step, { status: "failed", ...identifier, summary, observations });
    const matches = job => job?.sourceSlotId === sourceSlotId && job?.destinationSlotId === destinationSlotId;
    const pending = storeInventory.worldTransfer;
    if (pending && !matches(pending)) return fail("Finish verifying the existing shelf transfer first.");
    if (storeInventory.carrying && !matches(storeInventory.carrying.worldTransfer)) {
      return fail("The cart is carrying a different verified load.");
    }

    function readSlot(address, expected, checked, atCurrentStop = false) {
      const { location, slot } = address;
      const parent = targets.get(location.zoneId);
      const blocked = () => fail(`There’s no clear route to ${location.name}.`);
      if (!parent) return blocked();
      const read = target => scanLocation(location, target, row => {
        const seen = row.slots.find(candidate => candidate.id === slot.id)?.occupied ?? null;
        observations.push({ locationId: row.locationId, slotId: slot.id, occupied: seen, at: row.at });
        if (seen === null) return fail(`Couldn’t verify the exact slot at ${location.name}.`);
        if (seen !== expected) return fail(`The slot at ${location.name} is ${seen ? "occupied" : "empty"}. The transfer is held.`);
        checked(target);
      }, slot);
      if (atCurrentStop) return read(atCurrentStop);
      return driveLocation(location, parent, read, blocked, true);
    }

    function verifyPlacement(currentTarget = false) {
      return readSlot(destination, true, () => {
        storeInventory.worldTransfer = null;
        state.cargo = { ...state.cargo, ...identifier, label, status: "transferred" };
        recordStep(step, { status: "complete", ...identifier, observations,
          summary: `Moved one unit of ${label} from ${source.location.name} to ${destination.location.name}. The new slot is verified.` });
      }, currentTarget);
    }

    function animationAt({ slot }) {
      return { itemId, label, slotId: slot.id, slotPosition: slot.position, originZoneId: slot.zoneId, originSlot: slot.slot };
    }

    function place() {
      const carried = storeInventory.carrying;
      if (!matches(carried?.worldTransfer)) return fail("The recorded transfer unit is no longer on the cart.");
      return readSlot(destination, false, target => wait("Place the unit in its verified slot", "restore", 1120, () => {
        if (storeInventory.carrying !== carried || !writeWorldSlot(storeInventory, destination.slot, true)) {
          return fail("The destination slot changed. The unit is still on the cart.");
        }
        storeInventory.worldTransfer = { ...identifier, phase: "placed" };
        storeInventory.carrying = null;
        state.shelfVacancies = storeInventory.shelfVacancies;
        state.cargo = { ...carried, status: "shelved" };
        state.stage++;
        verifyPlacement(target);
      }, animationAt(destination)));
    }

    function pickUp() {
      return readSlot(source, true, () => wait("Pick up the verified unit", "pickup", 950, () => {
        if (storeInventory.carrying || !writeWorldSlot(storeInventory, source.slot, false)) {
          return fail("The exact source unit is no longer available for pickup.");
        }
        storeInventory.worldTransfer = { ...identifier, phase: "carrying" };
        state.shelfVacancies = storeInventory.shelfVacancies;
        state.cargo = storeInventory.carrying = {
          itemId, label, status: "carrying", pickedUpAt: state.elapsed, worldTransfer: identifier, pilotInventoryMove: "world-slot-transfer",
        };
        state.stage++;
        place();
      }, animationAt(source)));
    }

    if (pending?.phase === "placed") return verifyPlacement();
    if (pending?.phase === "carrying") return place();
    return readSlot(destination, false, pickUp);
  }

  function returnPlacement(step) {
    let placed;
    try {
      placed = findFloorReturn(storeInventory, { placementId: step.placementId });
    } catch {
      return recordStep(step, { status: "failed", placementId: step.placementId, summary: "That placement isn’t waiting for a shelf return." });
    }
    const target = targets.get(placed.originZoneId);
    const item = items?.get(placed.itemId);
    const occupied = storeInventory.carrying && storeInventory.carrying.placementId !== step.placementId;
    if (!target || !item || !Number.isInteger(placed.originSlot) || placed.originSlot < 1 || placed.originSlot > SHELF_CAPACITY
        || !returnFloorItem || occupied) {
      return recordStep(step, { status: "failed", placementId: step.placementId, summary: occupied
        ? "The cart already holds a different item."
        : "The item has no verified return slot." });
    }
    return returnFloorItem(placed, target, item,
      () => recordStep(step, { status: "complete", placementId: step.placementId,
        summary: `Returned ${placed.label} to ${placed.originZoneLabel}, slot ${placed.originSlot}. Fresh scan verified it.` }),
      reason => recordStep(step, { status: "failed", placementId: step.placementId, summary: reason }));
  }

  function contactAssociate(step) {
    const target = step.zoneId && targets.get(step.zoneId);
    const send = () => notify({ label: "Store plan" }, step.message, () =>
      recordStep(step, { status: "complete", recipient: "Jordan", summary: "Virtual associate Jordan acknowledged the message." }),
      "I received the simulated message.", "phone");
    return target ? drive(target, send, "travel", () =>
      recordStep(step, { status: "blocked", zoneId: target.id, summary: `There’s no clear route to ${target.name}; the message was held.` })) : send();
  }

  return next();
}
