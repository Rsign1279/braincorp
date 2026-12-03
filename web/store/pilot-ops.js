import { capture } from "../autonomy/vision.js";
import { removeShelfUnit } from "./inventory.js";

export const opsOperations = {
  "receiving-audit": { label: "Audit a receiving manifest", examples: ["Audit shipment SHIP-101"], ref: "required" },
  "receive-shipment": { label: "Verify and receive a shipment", examples: ["Receive shipment SHIP-101"], ref: "required" },
  "locate-container": { label: "Trace a container or tagged equipment", examples: ["Find tote TOTE-101", "Find equipment JACK-101"], ref: "required" },
  "transfer-container": { label: "Transfer an approved container", examples: ["Move tote TOTE-101 to the stockroom"], ref: "required", zone: "required" },
  "confirm-handoff": { label: "Confirm a custody handoff", examples: ["Confirm handoff for TOTE-101"], ref: "required" },
  "staging-audit": { label: "Check a staging area", examples: ["Check staging at the service dock"], zone: "optional" },
  "return-container": { label: "Return an empty container", examples: ["Return empty tote TOTE-103 to collection"], ref: "required" },
  "pick-order": { label: "Pick and verify a simulated order", examples: ["Pick order ORDER-101"], ref: "required" },
  "suggest-substitution": { label: "Find approved substitution options", examples: ["Suggest a substitute for ORDER-102"], ref: "required" },
  "approve-substitution": { label: "Record a simulated operator's choice of substitute", examples: ["Approve 2% milk as a substitute for ORDER-102"], ref: "required", item: "required" },
  "stage-order": { label: "Verify an order tote at pickup staging", examples: ["Stage order ORDER-101 at Customer Service"], ref: "required", zone: "optional" },
  "fulfillment-status": { label: "Check order picking and staging status", examples: ["Show fulfillment status for ORDER-101"], ref: "required" },
  "associate-request": { label: "Ask the virtual associate for help", examples: ["Request associate help at Electronics"], zone: "optional", item: "optional" },
  "associate-ack": { label: "Acknowledge a simulated associate task", examples: ["Acknowledge associate request REQ-1"], ref: "required" },
  "associate-escalate": { label: "Queue an unresolved task for the virtual shift lead", examples: ["Escalate associate request REQ-1"], ref: "required" },
  "associate-close": { label: "Record an operator-closed associate request", examples: ["Close associate request REQ-1"], ref: "required" },
  "shift-summary": { label: "Report completed and outstanding work", examples: ["Show the shift handoff summary"] },
  "customer-guide": { label: "Guide a customer to a mapped product", examples: ["Guide a customer to milk"], item: "required" },
  "checkout-assist": { label: "Check a checkout station and route assistance", examples: ["Check which checkout station is open"] },
  "checkout-escalate": { label: "Request virtual checkout assistance", examples: ["Request checkout assistance"] },
};

const source = "simulated store fixtures";
const collection = "dock";
const staging = "customer-service";
const containerZones = new Set(["dock", "stockroom", staging, "electronics", "registers", "garden", "cross-aisle"]);
const stagingCapacity = { dock: 8, stockroom: 6, "customer-service": 4 };
const MAX_EVENTS = 150;

function caseLine(id, itemId, qty) {
  return { id, itemId, qty };
}

function observed(line, extras = {}) {
  return { ...line, barcode: line.id, condition: "intact", ...extras };
}

function container(id, type, zoneId, itemId = null, qty = 0, extras = {}) {
  return { id, barcode: id, type, zoneId, itemId, qty, observedItemId: itemId, observedQty: qty, status: "staged", ...extras };
}

function order(id, toteId, lines) {
  return { id, toteId, stageZoneId: staging, status: "open", lines: lines.map(line => ({ ...line, picked: 0, substitute: null })) };
}

/** Per-session fixtures. Observed labels are independent of the expected manifest. */
export function createPilotOpsState() {
  const good = [caseLine("CASE-101A", "rolled-oats", 6), caseLine("CASE-101B", "milk", 4)];
  const exceptions = [caseLine("CASE-102A", "milk", 4), caseLine("CASE-102B", "rolled-oats", 8), caseLine("CASE-102C", "rechargeable-aa", 6)];
  return {
    manifests: [
      { id: "SHIP-101", zoneId: "dock", status: "expected", expected: good, observed: good.map(line => observed(line)) },
      { id: "SHIP-102", zoneId: "dock", status: "expected", expected: exceptions, observed: [
        observed(exceptions[0], { itemId: "skim-milk", qty: 2 }),
        observed(exceptions[1], { condition: "damaged" }),
        observed(caseLine("CASE-102X", "rechargeable-aa", 2)),
      ] },
    ],
    containers: [
      container("TOTE-101", "tote", "dock", "rolled-oats", 2),
      container("TOTE-102", "tote", "stockroom", "2-percent-milk", 2, { reservePick: true }),
      container("TOTE-103", "tote", "electronics"),
      container("TOTE-104", "tote", "stockroom", "rolled-oats", 2, { reservePick: true }),
      container("PALLET-101", "pallet", "dock", "rolled-oats", 12, { robotLoad: false }),
      container("JACK-101", "tagged pallet jack", "dock", null, 0, { robotLoad: false, status: "parked" }),
      container("CART-101", "tagged cart", "stockroom", null, 0, { robotLoad: false, status: "parked" }),
      container("TOTE-201", "order tote", "dock", null, 0, { orderId: "ORDER-101" }),
      container("TOTE-202", "order tote", "dock", null, 0, { orderId: "ORDER-102" }),
    ],
    orders: [
      order("ORDER-101", "TOTE-201", [{ itemId: "rolled-oats", requested: 1 }, { itemId: "rechargeable-aa", requested: 1 }]),
      order("ORDER-102", "TOTE-202", [{ itemId: "milk", requested: 3, approvedAlternates: ["2-percent-milk", "skim-milk"] }]),
    ],
    requests: [],
    checkout: [{ id: "LANE-01", status: "open" }, { id: "LANE-02", status: "assistance" }, { id: "LANE-03", status: "closed" }],
    events: [], clockMs: 0, nextEvent: 1, nextRequest: 1,
  };
}

function validQty(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function summaryRows(order) {
  return order.lines.map(({ itemId, requested, picked, substitute, picks = [] }) => ({ itemId, requested, picked, substitute, picks: picks.map(pick => ({ ...pick })) }));
}

/** Perform full validation again at each pickup or handoff so a cancelled trip is resumable. */
export function runPilotOps(operation, args, ctx) {
  const { state, storeInventory, productLocations, targets, items, dock, drive, scan, wait, record, notify, finish } = ctx;
  const { itemId, zoneId, ref } = args;
  if (!Object.hasOwn(opsOperations, operation)) return finish("This store operation is not available.", "needs-review");
  const spec = opsOperations[operation];
  for (const [key, name] of [["itemId", "item"], ["zoneId", "zone"], ["ref", "ref"], ["qty", "qty"]]) {
    if ((spec[name] === "required" && args[key] == null) || (!spec[name] && args[key] != null)) {
      return finish(`The supplied ${name} does not match this store operation.`, "needs-review");
    }
  }
  if ((itemId && !items.has(itemId)) || (zoneId && !targets.has(zoneId)) || (ref && !/^[A-Z0-9-]{1,32}$/.test(ref))) {
    return finish("One or more identifiers could not be verified against the simulated store map or records.", "needs-review");
  }
  const ledger = (storeInventory.pilot ??= {}).ops ??= createPilotOpsState();
  const startedAt = ledger.clockMs;
  const time = () => startedAt + state.elapsed;
  const itemLabel = key => items.get(key)?.label ?? key;
  const placeLabel = key => targets.get(key)?.name ?? targets.get(key)?.label ?? key;
  function report(message, status, details) {
    ledger.clockMs = Math.max(ledger.clockMs, time());
    return finish(message, status, structuredClone({ mode: "simulation", source, operation, observedAt: state.elapsed, ...details }));
  }
  const complete = (message, details) => report(message, "complete", details);
  const needsReview = (message, details) => report(message, "needs-review", details);

  function audit(kind, event) {
    ledger.clockMs = Math.max(ledger.clockMs, time());
    const entry = { sequence: ledger.nextEvent++, simulatedMs: ledger.clockMs, kind, ...event };
    ledger.events.push(entry);
    if (ledger.events.length > MAX_EVENTS) ledger.events.shift();
    return entry;
  }

  function visit(zone, after) {
    const target = targets.get(zone);
    if (!target) return needsReview("That destination is outside the mapped simulation.", { zone });
    drive(target, () => {
      if (!state.visited.includes(zone)) state.visited.push(zone);
      after(target);
    }, "travel", () => needsReview(`The route to ${placeLabel(zone)} is blocked. The last verified custody record is intact.`, { zone, cargo: state.cargo?.assetId ?? null }));
  }

  function qr(values, expected) {
    const frame = (ctx.captureFrame ?? capture)(values);
    state.frame = frame;
    const identified = expected.every((value, index) => frame.detections.some(hit => hit.index === index && hit.value === value));
    state.checks.evidence = identified ? "passed" : "blocked";
    state.evidence.push({ kind: "pilot-ops-qr", observedAt: state.elapsed, identified, labels: frame.detections.map(hit => hit.value) });
    return identified;
  }

  function verifyContainer(asset) {
    const bay = `ST:BAY:${state.focus.id.toUpperCase()}`;
    const expectedSku = asset.itemId && items.get(asset.itemId)?.sku;
    const observedSku = asset.observedItemId && items.get(asset.observedItemId)?.sku;
    const expected = [`ST:LOC:${asset.id}`, bay, ...(expectedSku ? [`ST:SKU:${expectedSku}`] : [])];
    const observedLabels = [typeof asset.barcode === "string" ? `ST:LOC:${asset.barcode}` : null, bay, ...(observedSku ? [`ST:SKU:${observedSku}`] : [])];
    return qr(observedLabels, expected) && asset.qty === asset.observedQty && asset.itemId === asset.observedItemId;
  }

  function reportReceiving() {
    const manifest = ledger.manifests.find(entry => entry.id === ref);
    if (!manifest) return needsReview(`I couldn’t find a simulated receiving manifest for ${ref}.`, { ref });
    const commit = operation === "receive-shipment";
    visit(manifest.zoneId, () => wait("Read receiving case labels and compare the manifest", "stock", 1050, () => {
      const matched = [];
      const issues = [];
      for (const expected of manifest.expected) {
        const entries = manifest.observed.filter(line => line.id === expected.id);
        const reference = { caseId: expected.id, expectedItemId: expected.itemId, expectedQty: expected.qty };
        if (entries.length !== 1) {
          issues.push({ ...reference, reason: entries.length ? "duplicate" : "missing", observedQty: null });
          continue;
        }
        const [found] = entries;
        const observedItem = items.get(found.itemId);
        const expectedItem = items.get(expected.itemId);
        if (found.condition !== "intact") issues.push({ ...reference, reason: "condition review", observedQty: found.qty });
        if (!validQty(found.qty) || found.qty !== expected.qty) issues.push({ ...reference, reason: "quantity mismatch", observedQty: validQty(found.qty) ? found.qty : null });
        const verified = observedItem && expectedItem && typeof found.barcode === "string" && qr([`ST:LOC:${found.barcode}`, `ST:SKU:${observedItem.sku}`], [`ST:LOC:${expected.id}`, `ST:SKU:${expectedItem.sku}`]);
        if (!verified) issues.push({ ...reference, reason: "unreadable or wrong SKU", observedItemId: found.itemId });
        if (verified && found.condition === "intact" && found.qty === expected.qty) matched.push({ ...expected });
      }
      for (const line of manifest.observed) {
        if (!manifest.expected.some(expected => expected.id === line.id)) issues.push({ caseId: line.id, reason: "unexpected case", observedItemId: line.itemId, observedQty: line.qty });
      }
      const details = { manifestId: ref, zoneId: manifest.zoneId, verifiedCases: matched, exceptions: issues, posted: manifest.status === "received" };
      if (issues.length) {
        state.checks.evidence = "blocked";
        audit("receiving-exception", { manifestId: ref, issues });
        return needsReview(`${ref} has ${issues.length} receiving discrepancies. ${matched.length} of ${manifest.expected.length} cases matched. The discrepancies need associate review.`, details);
      }
      if (commit && manifest.status === "received") return complete(`${ref} was already received. No cases were posted again.`, details);
      if (commit) {
        if (matched.some(line => ledger.containers.some(asset => asset.id === line.id))) return needsReview(`${ref} conflicts with an existing custody record.`, details);
        for (const line of matched) ledger.containers.push(container(line.id, "case", manifest.zoneId, line.itemId, line.qty, { manifestId: ref }));
        manifest.status = "received";
        details.posted = true;
        audit("received", { manifestId: ref, cases: matched.map(line => line.id), zoneId: manifest.zoneId });
      }
      return complete(`${commit ? "Received" : "Audited"} ${ref}. I verified ${matched.length} cases and ${matched.reduce((total, line) => total + line.qty, 0)} sellable units in the simulated manifest.`, details);
    }));
  }

  // Once a load leaves its source, retain that custody until a verified arrival.
  function moveContainer(asset, destination, onArrival, owner = null) {
    if (!asset) return needsReview(`I couldn’t find tracked container ${ref}.`, { ref });
    if (asset.robotLoad === false || (asset.orderId && asset.orderId !== owner)) {
      return needsReview(`${asset.id} requires the assigned order workflow or an associate with approved equipment.`, { assetId: asset.id });
    }
    if (!containerZones.has(destination) || !targets.has(destination)) return needsReview("Choose an approved mapped staging stop for the transfer.", { destination });
    const held = storeInventory.carrying;
    if (held && held.assetId !== asset.id) return needsReview("The cart is already carrying a different load. Finish that task first.", { assetId: asset.id });

    function deliver() {
      if (asset.destination !== destination) return needsReview(`The cart is holding ${asset.id} for ${placeLabel(asset.destination)}. Resume that transfer first.`, { assetId: asset.id, destination: asset.destination });
      visit(destination, () => wait(`Verify ${asset.id} at the destination`, "dock", 950, () => {
        if (storeInventory.carrying?.assetId !== asset.id || asset.status !== "in transit" || !verifyContainer(asset)) {
          return needsReview(`I couldn’t verify ${asset.id} at the destination. The load remains assigned to the cart.`, { assetId: asset.id, destination });
        }
        asset.zoneId = destination;
        asset.status = owner ? "staged" : "awaiting handoff";
        delete asset.destination;
        const entry = audit("arrived", { assetId: asset.id, from: asset.from, to: destination, recipient: asset.recipient ?? null });
        storeInventory.carrying = null;
        state.cargo = { ...state.cargo, status: "delivered" };
        state.stage++;
        onArrival(entry);
      }));
    }

    if (held?.assetId === asset.id) return deliver();
    if (!asset.zoneId) return needsReview(`I couldn’t verify a source location for ${asset.id}.`, { assetId: asset.id });
    if (asset.status === "awaiting handoff") return needsReview(`Confirm the existing handoff for ${asset.id} before requesting another transfer.`, { assetId: asset.id });
    if (asset.zoneId === destination) {
      return visit(destination, () => wait(`Recheck ${asset.id} at the destination`, "dock", 750, () => {
        if (!verifyContainer(asset)) return needsReview(`I couldn’t verify ${asset.id} at ${placeLabel(destination)}.`, { assetId: asset.id });
        if (owner) return onArrival(audit("arrival-rechecked", { assetId: asset.id, to: destination }));
        return complete(`I verified ${asset.id} already at ${placeLabel(destination)}. No transfer was made.`, { asset });
      }));
    }
    visit(asset.zoneId, () => wait(`Verify pickup label on ${asset.id}`, "pickup", 950, () => {
      if (storeInventory.carrying || asset.zoneId !== state.focus.id || !verifyContainer(asset)) {
        return needsReview(`I couldn’t verify ${asset.id} at pickup. The load stayed in place.`, { assetId: asset.id });
      }
      asset.from = asset.zoneId;
      asset.zoneId = null;
      asset.destination = destination;
      asset.status = "in transit";
      asset.recipient = owner ? "Pickup staging" : "Jordan";
      storeInventory.carrying = state.cargo = { assetId: asset.id, itemId: null, label: asset.id, status: "carrying", pickedUpAt: state.elapsed };
      audit("picked-up", { assetId: asset.id, from: asset.from, to: destination });
      record(`Verified simulated pickup of ${asset.id} from ${placeLabel(asset.from)}.`, "handoff", "good");
      deliver();
    }));
  }

  function confirmHandoff(asset) {
    if (!asset?.zoneId || asset.status !== "awaiting handoff") return needsReview(`There is no pending handoff for ${ref}.`, { ref });
    visit(asset.zoneId, () => wait(`Verify the handoff label on ${ref}`, "dock", 750, () => {
      if (!verifyContainer(asset)) return needsReview(`The handoff label on ${ref} could not be verified.`, { ref });
      notify({ label: ref }, `Please acknowledge receipt of ${ref} at ${placeLabel(asset.zoneId)}.`, () => {
        if (asset.status !== "awaiting handoff") return needsReview(`The state of ${ref} changed during its handoff.`, { ref });
        asset.status = "staged";
        const receipt = audit("handoff", { assetId: ref, zoneId: asset.zoneId, recipient: "Jordan" });
        complete(`Virtual associate Jordan confirmed receipt of ${ref} at ${placeLabel(asset.zoneId)}.`, { receipt, asset });
      }, `I received ${ref} at ${placeLabel(asset.zoneId)}.`);
    }));
  }

  function inspectStaging() {
    const zone = zoneId ?? dock.id;
    if (!containerZones.has(zone)) return needsReview("That bay is not an approved simulated staging stop.", { zone });
    visit(zone, () => wait("Check tracked containers in staging", "stock", 850, () => {
      const inspected = ledger.containers.filter(asset => asset.zoneId === zone && !["parked"].includes(asset.status)).map(asset => {
        const arrival = ledger.events.findLast(row => row.assetId === asset.id && row.kind === "arrived" && row.to === zone);
        return { id: asset.id, type: asset.type, status: asset.status, stagedForMs: arrival ? time() - arrival.simulatedMs : null, identified: verifyContainer(asset) };
      });
      const verified = inspected.filter(asset => asset.identified).length;
      const pending = inspected.filter(asset => asset.status === "awaiting handoff").length;
      const overdue = inspected.filter(asset => asset.identified && asset.stagedForMs > 5 * 60_000).map(asset => asset.id);
      const capacity = stagingCapacity[zone] ?? null;
      const atCapacity = capacity !== null && verified >= capacity;
      const details = { zoneId: zone, inspected, pendingHandoffs: pending, capacity, atCapacity, overdue, dwellSource: "simulated operations clock" };
      const message = `I verified ${verified} tracked containers at ${placeLabel(zone)}. ${pending} are awaiting handoff.${atCapacity ? " The modeled staging capacity is reached." : ""}${overdue.length ? ` ${overdue.join(", ")} exceeded the simulated five-minute staging limit.` : ""}`;
      return verified === inspected.length && !atCapacity && !overdue.length ? complete(message, details) : needsReview(message, details);
    }));
  }

  function pickOrder(selected) {
    if (selected.status === "staged") return complete(`${selected.id} is already staged. No additional merchandise was picked.`, { orderId: selected.id, lines: summaryRows(selected) });
    const tote = ledger.containers.find(asset => asset.id === selected.toteId);
    if (!tote?.zoneId || tote.orderId !== selected.id) return needsReview(`The order tote for ${selected.id} needs review.`, { ref });
    if (storeInventory.carrying && storeInventory.carrying.opsOrderId !== selected.id) return needsReview("The cart is carrying a different item. Finish that task first.", { ref });
    const attempted = new Set();
    const misses = [];

    function holdUnit(line, key, label, origin) {
      storeInventory.carrying = state.cargo = {
        itemId: key, label, status: "carrying", pickedUpAt: state.elapsed,
        orderedItemId: line.itemId, opsOrderId: selected.id, ...origin,
      };
      state.stage++;
      deposit();
    }

    function deposit() {
      visit(tote.zoneId, () => wait(`Verify ${tote.id} and deposit one picked unit`, "dock", 850, () => {
        const load = storeInventory.carrying;
        const line = selected.lines.find(row => row.itemId === load?.orderedItemId);
        if (!load || load.opsOrderId !== selected.id || !line || line.picked >= line.requested || !verifyContainer(tote)) {
          return needsReview(`I couldn’t reconcile a unit with ${tote.id}. The item remains on the cart for review.`, { orderId: selected.id });
        }
        line.picked++;
        (line.picks ??= []).push({ itemId: load.itemId, zoneId: load.originZoneId, slot: load.originSlot ?? null, assetId: load.sourceAssetId ?? null });
        tote.qty++;
        tote.observedQty++;
        audit("order-pick", { orderId: selected.id, assetId: tote.id, itemId: load.itemId, from: load.originZoneId, slot: load.originSlot ?? null, sourceAssetId: load.sourceAssetId ?? null });
        storeInventory.carrying = null;
        state.cargo = { ...load, status: "delivered" };
        selected.status = "picking";
        state.stage++;
        nextLine();
      }));
    }

    function nextLine() {
      const line = selected.lines.find(row => row.picked < row.requested && !attempted.has(row.itemId));
      if (!line) {
        const short = selected.lines.some(row => row.picked < row.requested);
        selected.status = short ? "short pick" : "picked";
        const details = { orderId: selected.id, toteId: tote.id, status: selected.status, lines: summaryRows(selected), misses };
        if (short) return needsReview(`${selected.id} has a short pick. I verified ${tote.qty} units in ${tote.id}. Review the remaining lines before staging.`, details);
        return complete(`${selected.id} is picked. I verified ${tote.qty} units in ${tote.id}. The tote can go to pickup staging.`, details);
      }
      const key = line.substitute ?? line.itemId;
      const sku = items.get(key);
      const locations = productLocations.filter(row => row.itemId === key);

      function markShort() {
        attempted.add(line.itemId);
        misses.push({ itemId: key, remaining: line.requested - line.picked, reason: "no additional unit verified at mapped shelves or approved reserve totes" });
        nextLine();
      }

      function checkReserve() {
        if (!sku) return markShort();
        visit("stockroom", () => wait(`Check approved reserve totes for ${sku.label}`, "stock", 880, () => {
          state.counters.stock++;
          const matches = ledger.containers.filter(asset => asset.reservePick && asset.zoneId === "stockroom" && asset.itemId === key && validQty(asset.qty) && asset.status === "staged");
          const from = matches.find(asset => verifyContainer(asset));
          if (!from) return markShort();
          wait(`Pick one verified reserve unit from ${from.id}`, "pickup", 950, () => {
            if (storeInventory.carrying || from.qty < 1 || from.zoneId !== "stockroom" || !verifyContainer(from)) {
              return needsReview(`The reserve unit from ${from.id} could not be verified for pickup.`, { orderId: selected.id, assetId: from.id });
            }
            from.qty--;
            from.observedQty--;
            holdUnit(line, key, sku.label, { originZoneId: "stockroom", sourceAssetId: from.id });
          });
        }));
      }

      function tryLocation(index) {
        const location = locations[index];
        if (!location || !sku) return checkReserve();
        const { target } = location;
        visit(target.id, () => scan(target, sku, () => {
          const hit = state.frame.detections.find(entry => entry.index > 0 && entry.value === `ST:SKU:${sku.sku}`);
          if (!hit) return tryLocation(index + 1);
          wait(`Pick one verified unit of ${sku.label}`, "pickup", 950, () => {
            if (storeInventory.carrying || line.picked >= line.requested || !removeShelfUnit(storeInventory, target.id, key, hit.index)) {
              return needsReview(`The verified unit of ${sku.label} is no longer available.`, { orderId: selected.id, itemId: key });
            }
            state.shelfVacancies = storeInventory.shelfVacancies;
            holdUnit(line, key, sku.label, { originZoneId: target.id, originSlot: hit.index });
          }, { itemId: key, label: sku.label, originZoneId: target.id, originSlot: hit.index });
        }));
      }
      tryLocation(0);
    }
    if (storeInventory.carrying) deposit();
    else nextLine();
  }

  function substitution(selected) {
    const open = selected.lines.filter(line => line.picked < line.requested && line.approvedAlternates?.length);
    if (operation === "suggest-substitution") {
      const options = open.flatMap(line => line.approvedAlternates.map(alternate => ({ original: line.itemId, itemId: alternate, verifiedStock: null })));
      return options.length
        ? complete(`The simulated substitution list for ${selected.id} allows ${[...new Set(options.map(option => itemLabel(option.itemId)))].join(" or ")} for the remaining units. Choose one. Availability still needs a shelf scan.`, { orderId: selected.id, options })
        : needsReview(`There is no open line with an approved substitute for ${selected.id}.`, { orderId: selected.id });
    }
    const match = open.filter(line => line.approvedAlternates.includes(itemId));
    if (match.length !== 1 || selected.status === "staged" || storeInventory.carrying?.opsOrderId === selected.id) return needsReview("An approved substitute needs one open line and no in-flight item for that order.", { orderId: selected.id, itemId });
    const [line] = match;
    line.substitute = itemId;
    const decision = audit("substitution-approved", { orderId: selected.id, original: line.itemId, substitute: itemId, actor: "simulated operator" });
    complete(`I recorded ${itemLabel(itemId)} for the remaining ${line.requested - line.picked} units in ${selected.id}. Run the pick again to verify and collect them.`, { decision });
  }

  function stageOrder(selected) {
    if (selected.status === "staged") return complete(`${selected.id} is already staged at ${placeLabel(selected.stageZoneId)}.`, { orderId: selected.id, toteId: selected.toteId });
    if (selected.status !== "picked" || selected.lines.some(line => line.picked < line.requested)) return needsReview(`Finish verifying the missing units for ${selected.id} before staging.`, { orderId: selected.id, lines: summaryRows(selected) });
    if (zoneId && zoneId !== selected.stageZoneId) return needsReview(`${selected.id} is assigned to ${placeLabel(selected.stageZoneId)}. The requested bay does not match.`, { orderId: selected.id, requestedZoneId: zoneId });
    const asset = ledger.containers.find(row => row.id === selected.toteId);
    if (!asset || asset.qty !== selected.lines.reduce((total, line) => total + line.picked, 0)) return needsReview("The order tote count could not be reconciled with the picked lines.", { orderId: selected.id });
    moveContainer(asset, selected.stageZoneId, receipt => {
      selected.status = "staged";
      complete(`I verified ${selected.toteId} for ${selected.id} at ${placeLabel(selected.stageZoneId)}.`, { orderId: selected.id, receipt, pickedUnits: asset.qty });
    }, selected.id);
  }

  function associateRequest(isCheckout = false) {
    const where = isCheckout ? "registers" : zoneId ?? "customer-service";
    let request = ledger.requests.find(row => row.zoneId === where && row.itemId === itemId && row.checkout === isCheckout && row.status !== "closed");
    if (!request) {
      if (ledger.requests.length >= MAX_EVENTS) return needsReview("The simulated team queue is full. Resolve an existing request first.", { zoneId: where });
      request = { id: `REQ-${ledger.nextRequest++}`, zoneId: where, itemId, checkout: isCheckout, status: "open", assignedTo: "Jordan" };
      ledger.requests.push(request);
      audit("associate-request", { requestId: request.id, zoneId: where });
    }
    if (request.status === "acknowledged") return complete(`Virtual associate Jordan already acknowledged ${request.id} at ${placeLabel(where)}.`, { request });
    notify({ label: request.id }, `An associate is needed at ${placeLabel(where)}${itemId ? ` for ${itemLabel(itemId)}` : ""}.`, () => {
      request.status = "acknowledged";
      audit("associate-acknowledged", { requestId: request.id, recipient: "Jordan" });
      complete(`Virtual associate Jordan acknowledged ${request.id} at ${placeLabel(where)}. The work is still open.`, { request });
    });
  }

  if (operation === "receiving-audit" || operation === "receive-shipment") return reportReceiving();
  if (operation === "staging-audit") return inspectStaging();
  if (operation === "locate-container") {
    const asset = ledger.containers.find(row => row.id === ref);
    if (!asset) return needsReview(`I have no tracked record for ${ref}.`, { ref });
    const trail = ledger.events.filter(row => row.assetId === ref);
    if (!asset.zoneId) return complete(`${ref} is in transit from ${placeLabel(asset.from)} to ${placeLabel(asset.destination)}. I don’t have a verified arrival yet.`, { asset, trail });
    return visit(asset.zoneId, () => wait(`Verify the tag on ${ref}`, "stock", 850, () => verifyContainer(asset)
      ? complete(`I verified ${ref} at ${placeLabel(asset.zoneId)}. Its custody status is ${asset.status}.`, { asset, trail })
      : needsReview(`The last record puts ${ref} at ${placeLabel(asset.zoneId)}, but I couldn’t verify its tag.`, { asset, trail })));
  }
  if (operation === "transfer-container" || operation === "return-container") {
    const asset = ledger.containers.find(row => row.id === ref);
    const returning = operation === "return-container";
    if (returning && (asset?.type !== "tote" || asset.qty !== 0)) return needsReview("Only an empty tracked tote can go to the container collection point.", { ref });
    const destination = returning ? collection : zoneId;
    return moveContainer(asset, destination, receipt => complete(`I verified ${ref} at ${placeLabel(destination)}. Virtual associate Jordan still needs to acknowledge the handoff.`, { receipt, asset }));
  }
  if (operation === "confirm-handoff") return confirmHandoff(ledger.containers.find(row => row.id === ref));
  if (["pick-order", "stage-order", "suggest-substitution", "approve-substitution", "fulfillment-status"].includes(operation)) {
    const selected = ledger.orders.find(row => row.id === ref);
    if (!selected) return needsReview(`There is no simulated fulfillment order ${ref}.`, { ref });
    if (operation === "pick-order") return pickOrder(selected);
    if (operation === "stage-order") return stageOrder(selected);
    if (operation !== "fulfillment-status") return substitution(selected);
    return complete(`${ref} is ${selected.status}. ${selected.lines.reduce((total, line) => total + line.picked, 0)} units were verified for ${selected.toteId}.`, { orderId: ref, status: selected.status, stageZoneId: selected.status === "staged" ? selected.stageZoneId : null, lines: summaryRows(selected) });
  }
  if (operation === "associate-request") return associateRequest();
  if (operation === "checkout-escalate") return associateRequest(true);
  if (["associate-ack", "associate-escalate", "associate-close"].includes(operation)) {
    const request = ledger.requests.find(row => row.id === ref);
    if (!request) return needsReview(`There is no simulated associate request ${ref}.`, { ref });
    if (request.status === "closed") return complete(`${ref} is already closed.`, { request });
    if (operation === "associate-close") {
      if (request.status === "open") return needsReview(`A simulated associate must acknowledge ${ref} before it can close.`, { request });
      request.status = "closed";
      const closure = audit("associate-closed", { requestId: ref, actor: "simulated operator", operationalWorkVerified: false });
      return complete(`I recorded the simulated operator’s closure of ${ref}.`, { request, closure });
    }
    if (operation === "associate-escalate") {
      if (request.status === "escalated") return complete(`${ref} is already in the virtual shift lead’s queue.`, { request });
      request.status = "escalated";
      request.assignedTo = "Virtual shift lead";
      const entry = audit("associate-escalated", { requestId: ref, recipient: request.assignedTo });
      return complete(`I queued ${ref} for the virtual shift lead. The work is still open.`, { request, entry });
    }
    if (request.status === "acknowledged") return complete(`${ref} was already acknowledged. The work is still open.`, { request });
    request.status = "acknowledged";
    const entry = audit("associate-acknowledged", { requestId: ref, recipient: "simulated operator" });
    return complete(`I recorded the simulated acknowledgment for ${ref}. The work is still open.`, { request, entry });
  }
  if (operation === "shift-summary") {
    const outstanding = ledger.requests.filter(row => row.status !== "closed").map(row => ({ ...row }));
    const custody = ledger.containers.filter(row => ["in transit", "awaiting handoff"].includes(row.status)).map(row => ({ ...row }));
    const orders = ledger.orders.filter(row => row.status !== "staged").map(row => ({ id: row.id, status: row.status, lines: summaryRows(row) }));
    return complete(`The shift summary has ${outstanding.length} open associate requests, ${custody.length} pending custody handoffs, and ${orders.length} orders still to stage.`, { outstanding, custody, orders, verifiedEvents: ledger.events.slice(-25) });
  }
  if (operation === "customer-guide") {
    const location = productLocations.find(row => row.itemId === itemId);
    if (!location || !items.has(itemId)) return needsReview("I need a verified public shelf location for that product. Ask an associate for help.", { itemId });
    return visit(location.target.id, target => scan(target, location.item, result => {
      const quantity = result.visibleQty;
      const details = { location: target.id, itemId, visibleUnits: quantity, reserve: null, accessibleRoute: "simulated mapped travel" };
      if (!quantity) return needsReview(`I reached the mapped shelf for ${itemLabel(itemId)} at ${placeLabel(target.id)}. I saw no matching units. Reserve availability still needs a separate check.`, details);
      return complete(`I reached ${placeLabel(target.id)} for ${itemLabel(itemId)}. The shelf scan verified ${quantity} visible units.`, details);
    }));
  }
  if (operation === "checkout-assist") {
    return visit("registers", () => wait("Read the simulated checkout station states", "stock", 750, () => {
      const stations = ledger.checkout.map(row => ({ ...row }));
      const open = stations.filter(row => row.status === "open").map(row => row.id);
      const attention = stations.filter(row => row.status === "assistance").map(row => row.id);
      const message = `${open.length ? `Simulated open stations are ${open.join(", ")}.` : "No simulated checkout station reports open."}${attention.length ? ` ${attention.join(", ")} flagged an assistance request.` : ""}`;
      complete(message, { stations, open, attention });
    }));
  }
}
