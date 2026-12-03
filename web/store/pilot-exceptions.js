import { capture } from "../autonomy/vision.js";
import { removeShelfUnit } from "./inventory.js";

export const exceptionOperations = {
  "inspect-conditions": { label: "Inspect store conditions", zone: "optional", examples: [
    "inspect store conditions", "check for spills and trip hazards", "check for blocked aisles and exits", "inspect the aisle for hazards", "check for damaged fixtures", "check accessible routes", "inspect staging lanes",
  ] },
  "recheck-obstruction": { label: "Recheck a reported obstruction", zone: "optional", ref: "optional", examples: [
    "recheck the reported obstruction", "check if the blocked aisle is clear", "verify the spill has cleared", "recheck the blocked exit",
  ] },
  "monitor-store-conditions": { label: "Patrol for store conditions", zone: "optional", examples: [
    "patrol for store conditions", "look for abandoned carts and pallets", "check accessibility and blocked products", "look for unstable displays and missing signs",
  ] },
  "check-expiry": { label: "Check dated stock", item: "optional", zone: "optional", examples: [
    "check expiration dates", "check dates on the milk", "find expired stock", "check expiration dates in dairy",
  ] },
  "check-rotation": { label: "Check stock rotation", item: "optional", zone: "optional", examples: [
    "check stock rotation", "check whether older stock is behind newer stock", "audit first expiry first out", "verify milk rotation",
  ] },
  "check-cold-chain": { label: "Check cold-chain readings", item: "optional", zone: "optional", examples: [
    "check the cold chain", "check the milk cooler temperature", "check for cooler doors left open", "check for chilled stock left out",
  ] },
  "find-recall": { label: "Find recalled lots", item: "optional", zone: "optional", ref: "optional", examples: [
    "find recalled stock", "look for affected recall lots", "search for the recalled milk lot", "check stock against the recall bulletin",
  ] },
  "verify-hold": { label: "Verify inventory hold custody", item: "optional", zone: "optional", ref: "optional", examples: [
    "verify the recall hold", "check the recalled items reached the hold area", "verify quarantine handoff", "check stock on hold",
  ] },
  "report-damage": { label: "Check damage and claims", item: "optional", zone: "optional", ref: "optional", examples: [
    "report damaged goods", "check damaged merchandise", "check damage claims in electronics", "verify damaged goods handoff",
  ] },
  "approve-exception-handoff": { label: "Approve an associate exception handoff", ref: "required", zone: "optional", examples: [
    "approve exception handoff DAMAGE-42", "approve the associate transfer for RECALL-17", "authorize moving RECALL-17 to the approved hold bin",
  ] },
  "verify-exception-receipt": { label: "Verify an approved exception receipt", ref: "required", zone: "optional", examples: [
    "verify exception receipt DAMAGE-42", "verify the associate delivered RECALL-17 to the hold bin", "confirm claims custody for DAMAGE-42",
  ] },
  "track-go-backs": { label: "Audit returns and go-backs", zone: "optional", examples: [
    "check the go back cart", "sort the go backs by destination", "check customer go backs", "find unidentified floor returns",
  ] },
  "route-go-backs": { label: "Recover and verify go-backs", zone: "optional", examples: [
    "run the go back route", "recover go backs and verify each shelf return", "return the safe go backs to their original shelf slots",
  ] },
  "audit-seasonal": { label: "Audit a seasonal transition", zone: "optional", examples: [
    "audit the seasonal changeover", "find stranded seasonal inventory", "check the seasonal transition", "prepare the seasonal move list",
  ] },
  "check-opening": { label: "Check opening readiness", zone: "optional", examples: [
    "run the opening checks", "prepare the store for opening", "check opening readiness", "opening checklist",
  ] },
  "check-closing": { label: "Check closing readiness", zone: "optional", examples: [
    "run the closing checks", "prepare the store for closing", "check closing readiness", "closing checklist",
  ] },
  "handoff-shift-issues": { label: "Hand off shift exceptions", zone: "optional", examples: [
    "handoff shift issues", "send the next shift the outstanding conditions", "hand off unresolved opening and closing issues",
  ] },
  "review-interruption": { label: "Review an interrupted task", examples: [
    "review the interrupted task", "check the last safe checkpoint", "check the retained task state", "verify what the cart still holds",
  ] },
};

const demoClock = Date.parse("2026-12-03T08:00:00Z");
const minute = 60_000;
const camera = "simulated camera observation";
const labelRead = "simulated package label read";
const probe = "simulated cooler temperature probe";
const sourceCatalog = "simulated recall and custody register";
const receiptScanner = "simulated destination identity and bin scan";
const unsafeFloorConditions = new Set(["opened", "leaking", "contaminated", "damaged", "recalled", "temperature-sensitive", "expired", "hazardous", "held"]);

/** A known item and shelf slot are insufficient without an intact condition observation. */
export function floorConditionDecision(item) {
  const condition = typeof item?.condition === "string" ? item.condition.trim().toLowerCase() : "unverified";
  const status = typeof item?.temperatureStatus === "string" ? item.temperatureStatus.trim().toLowerCase() : "";
  const flagged = [...unsafeFloorConditions].find(value => value === condition || item?.[value] === true)
    ?? (item?.temperatureSensitive === true ? "temperature-sensitive" : null);
  if (flagged) return { returnable: false, condition: flagged, reason: `The recorded condition is ${flagged}. An associate must review it.` };
  if ((status && status !== "within-limit") || item?.onHold === true || (item?.disposition && item.disposition !== "return")) {
    return { returnable: false, condition: "held", reason: "The recorded handling or temperature status requires associate review." };
  }
  if (condition !== "intact" || item.conditionVerified === false) {
    return { returnable: false, condition: "unverified", reason: "No intact condition has been verified. An associate must inspect it." };
  }
  return { returnable: true, condition, reason: null };
}

/** Reference data for the sandbox. Every result identifies its simulated evidence source. */
export function createPilotExceptionState({ now = demoClock } = {}) {
  return {
    now,
    conditions: [
      { id: "WALK-08", zoneId: "aisle-08", kind: "staging obstruction", status: "present", detail: "Staged carton obstructs part of the walkway", readAt: now, source: camera },
      { id: "GLASS-01", zoneId: "produce", kind: "trip hazard", status: "present", detail: "An unidentified floor object needs an associate to secure the area", readAt: now, source: camera },
      { id: "EXIT-E", zoneId: "entrance-east", kind: "exit clearance", status: "clear", detail: "The marked exit path was clear in the sampled frame", readAt: now, source: camera },
      { id: "FIX-E1", zoneId: "electronics", kind: "fixture damage", status: "present", detail: "Bent shelf lip at the lower facing", readAt: now, source: camera },
      { id: "STAGE-R1", zoneId: "stockroom", kind: "staging lane", status: "clear", detail: "Mock staging lane clear at the inspected marker", readAt: now, source: camera },
    ],
    patrolConditions: [
      { id: "CART-04", zoneId: "aisle-04", kind: "abandoned cart", status: "present", detail: "An abandoned cart narrows the marked cross aisle", readAt: now, source: camera },
      { id: "PALLET-R2", zoneId: "stockroom", kind: "pallet obstruction", status: "present", detail: "A pallet extends beyond the marked receiving lane", readAt: now, source: camera },
      { id: "DISP-12", zoneId: "seasonal", kind: "unstable display", status: "present", detail: "A display panel is visibly leaning into the walkway", readAt: now, source: camera },
      { id: "SIGN-02", zoneId: "housewares", kind: "missing signage", status: "present", detail: "The marked department sign is missing from its fixture", readAt: now, source: camera },
      { id: "ACCESS-03", zoneId: "aisle-03", kind: "accessible route", status: "present", detail: "A movable display encroaches on the accessible route by the freezer", readAt: now, source: camera },
      { id: "ACCESS-E2", zoneId: "electronics", kind: "product access", status: "present", detail: "A display stand blocks access to the lower shelf", readAt: now, source: camera },
      { id: "SPILL-03", zoneId: "produce", kind: "suspected spill", status: "present", detail: "A reflective patch resembling a spill needs associate inspection", readAt: now, source: camera },
    ],
    reported: [],
    dated: [
      { id: "M-101", zoneId: "milk", itemId: "milk", lot: "MLK-101", slot: 1, order: 1, expires: "2026-12-10", readAt: now, source: labelRead },
      { id: "M-102", zoneId: "milk", itemId: "milk", lot: "MLK-102", slot: 2, order: 2, expires: "2026-12-04", readAt: now, source: labelRead },
      { id: "S-104", zoneId: "milk", itemId: "skim-milk", lot: "MLK-104", slot: 1, order: 1, expires: "2026-12-02", readAt: now, source: labelRead },
      { id: "O-105", zoneId: "aisle-08", itemId: "rolled-oats", lot: "OAT-105", slot: 1, order: 1, expires: null, readAt: now, source: labelRead },
    ],
    cooling: [
      { id: "COOL-M", zoneId: "milk", temperatureC: 6.3, minC: 0, maxC: 4, doorOpen: true, readAt: now, source: probe },
      { id: "COOL-D", zoneId: "dairy", temperatureC: 3.2, minC: 0, maxC: 4, doorOpen: false, readAt: now, source: probe },
    ],
    exposure: [
      { id: "COLD-28", zoneId: "stockroom", itemId: "2-percent-milk", outsideSince: now - 8 * minute, readAt: now, source: camera },
    ],
    bulletins: [{ id: "RECALL-17", itemId: "milk", lot: "MLK-102", active: true, source: sourceCatalog }],
    reserveLots: [
      { id: "H-102", zoneId: "stockroom", itemId: "milk", lot: "MLK-102", readAt: now, source: labelRead },
      { id: "R-103", zoneId: "stockroom", itemId: "milk", lot: null, readAt: now, source: labelRead },
    ],
    custody: [
      { id: "HOLD-102", sourceUnitId: "H-102", observedUnitId: "H-102", zoneId: "stockroom", itemId: "milk", lot: "MLK-102", expectedBin: "HOLD-A", observedBin: "HOLD-A", acknowledged: true, readAt: now, source: sourceCatalog },
    ],
    damages: [
      { id: "DAMAGE-42", zoneId: "electronics", itemId: "rechargeable-aa", condition: "Torn packaging", acknowledged: false, readAt: now, source: camera },
    ],
    exceptionTransfers: [
      { id: "RECALL-17", kind: "recall", unitId: "M-102", itemId: "milk", lot: "MLK-102", sourceZoneId: "milk", destinationZoneId: "stockroom", bin: "HOLD-A", recipient: "Inventory lead", status: "pending",
        receipt: { unitId: "M-102", itemId: "milk", lot: "MLK-102", zoneId: "stockroom", bin: "HOLD-A", recipient: "Inventory lead", source: receiptScanner } },
      { id: "DAMAGE-42", kind: "damage", unitId: "DAMAGE-42", itemId: "rechargeable-aa", lot: null, sourceZoneId: "electronics", destinationZoneId: "stockroom", bin: "CLAIMS-A", recipient: "Claims lead", status: "pending",
        receipt: { unitId: "DAMAGE-42", itemId: "rechargeable-aa", lot: null, zoneId: "stockroom", bin: "CLAIMS-A", recipient: "Claims lead", source: receiptScanner } },
    ],
    shiftHandoffs: [],
    seasonal: [
      { id: "SEASON-12", zoneId: "seasonal", itemId: "storage-bin", expectedUnits: 2, presentUnits: 1, nextZoneId: "housewares", readAt: now, source: camera },
    ],
  };
}

function normalize(value) {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}

function validDate(date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = Date.parse(date);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === date;
}

/** Run a typed exception workflow against the pilot sandbox and native verified navigation. */
export function runPilotExceptions(operation, args, ctx) {
  const { state, storeInventory, targets, items, dock, drive, scan, record, notify, finish, returnFloorItem } = ctx;
  if (!Object.hasOwn(exceptionOperations, operation)) return finish("That inspection operation is unavailable.", "needs-review");
  const { itemId, zoneId, ref } = args;
  const pilot = storeInventory.pilot ??= {};
  const sample = pilot.exceptions ??= createPilotExceptionState();
  const startedAt = Math.max(sample.now, (sample.lastEventAt ?? sample.now - 1) + 1);
  const now = () => startedAt + (Number.isFinite(state.elapsed) ? state.elapsed : 0);
  const reference = normalize(ref);
  const label = id => items.get(id)?.label ?? id;
  const zone = id => targets.get(id)?.name ?? id;
  const selected = row => (!zoneId || row.zoneId === zoneId) && (!itemId || row.itemId === itemId);
  const byRef = row => !reference || [row.id, row.lot].some(value => normalize(value) === reference);
  const scoped = rows => rows.filter(row => selected(row) && byRef(row));
  const visited = new Map();
  const unavailable = new Set();
  const timeAt = row => visited.get(row.zoneId) ?? now();
  const fresh = (row, age = 10 * minute) => Number.isFinite(row.readAt) && timeAt(row) >= row.readAt && timeAt(row) - row.readAt <= age;
  const allConditions = [...sample.conditions, ...(sample.patrolConditions ?? [])];
  const currentCondition = row => row.source === camera && fresh(row) && ["present", "clear"].includes(row.status);
  const isVacant = (zoneId, itemId, slot) => storeInventory.shelfVacancies.some(row => row.zoneId === zoneId && row.itemId === itemId && row.slot === slot);
  const sameCondition = (first, second) => first.id === second.id && first.zoneId === second.zoneId;

  function conclude(message, rows = [], review = false, extra = {}) {
    const at = now();
    const eventAt = Number.isFinite(sample.lastEventAt) ? Math.max(at, sample.lastEventAt + 1) : at;
    sample.lastEventAt = eventAt;
    const gaps = [...unavailable].map(id => zone(id)).join(", ");
    const suffix = gaps ? ` Couldn’t verify the checkpoint at ${gaps}.` : "";
    return finish(message + suffix, review || unavailable.size ? "needs-review" : "complete", {
      operation, mode: "simulation", observedAt: eventAt, rows, visited: [...visited.keys()], unavailable: [...unavailable], ...extra,
    });
  }

  function go(ids, complete) {
    const pending = [...new Set(ids.filter(Boolean))];
    function next() {
      if (!pending.length) return complete();
      const id = pending.shift();
      const target = targets.get(id);
      function skipped() {
        unavailable.add(id);
        record(`Checkpoint ${zone(id)} could not be verified.`, "evidence", "warn");
        next();
      }
      if (!target) return skipped();
      drive(target, () => scan(target, null, () => {
        visited.set(id, now());
        next();
      }, { onUnverified: skipped }), "travel", skipped);
    }
    next();
  }

  function inspect() {
    const patrol = operation === "monitor-store-conditions";
    const observations = scoped(patrol ? allConditions : sample.conditions);
    const checkpoints = zoneId ? [zoneId] : observations.map(row => row.zoneId);
    go(checkpoints, () => {
      const rows = observations.filter(row => visited.has(row.zoneId) && currentCondition(row));
      const active = rows.filter(row => row.status === "present");
      const incomplete = rows.length !== observations.length || !rows.length;
      const report = active.map(row => `${row.detail} at ${zone(row.zoneId)} (${row.id})`).join(". ");
      const summary = active.length ? `Flagged ${active.length} simulated store ${active.length === 1 ? "condition" : "conditions"}. ${patrol ? `${rows.length} observations across ${visited.size} checkpoints.` : `${report}.`}`
        : rows.length ? "No issues found at the verified sample checkpoints." : "No current condition observations are available for that scope.";
      if (!active.length) return conclude(summary, rows, incomplete);
      notify({ label: "Store inspection" }, report, () => {
        if (state.payload?.status === "acknowledged") {
          for (const row of active) {
            sample.reported = sample.reported.filter(value => !sameCondition(value, row));
            sample.reported.push({ id: row.id, zoneId: row.zoneId, readAt: row.readAt });
          }
        }
        const acknowledged = state.payload?.status === "acknowledged";
        conclude(`${summary} ${acknowledged ? "The virtual associate acknowledged the report." : "Associate acknowledgment is unverified."}`, rows, true, { acknowledged });
      }, undefined, "phone", patrol ? "Safety lead" : undefined);
    });
  }

  function recheck() {
    const unresolved = sample.reported.filter(row => selected(row) && byRef(row));
    const observations = scoped(allConditions).filter(row => unresolved.some(alert => sameCondition(alert, row)));
    if (!unresolved.length) return conclude("No prior observation matches this recheck. Run an inspection first.", [], true);
    go(unresolved.map(row => row.zoneId), () => {
      const rows = observations.filter(row => visited.has(row.zoneId) && currentCondition(row));
      const cleared = unresolved.filter(alert => rows.some(row => row.status === "clear" && sameCondition(alert, row) && row.readAt > alert.readAt));
      sample.reported = sample.reported.filter(alert => !cleared.some(row => sameCondition(alert, row)));
      const remaining = unresolved.length - cleared.length;
      conclude(`Verified ${cleared.length} of ${unresolved.length} reported conditions cleared. ${remaining ? "The other reports remain open." : "The matching reports are closed."}`,
        rows, remaining > 0, { cleared: cleared.map(row => row.id) });
    });
  }

  function dates() {
    const observations = scoped(sample.dated).filter(row => !storeInventory.shelfVacancies.some(vacancy =>
      vacancy.zoneId === row.zoneId && vacancy.itemId === row.itemId && vacancy.slot === row.slot));
    go(zoneId ? [zoneId] : observations.map(row => row.zoneId), () => {
      const rows = observations.filter(row => visited.has(row.zoneId)).map(row => {
        const today = new Date(timeAt(row)).toISOString().slice(0, 10);
        const tomorrow = new Date(timeAt(row) + 24 * 60 * minute).toISOString().slice(0, 10);
        const dateStatus = row.source !== labelRead || !validDate(row.expires) || !fresh(row) ? "unverified" : row.expires < today ? "expired"
          : row.expires <= tomorrow ? "due-soon" : "current";
        return { ...row, dateStatus };
      });
      const unreadable = rows.filter(row => row.dateStatus === "unverified").length;
      if (operation === "check-expiry") {
        const expired = rows.filter(row => row.dateStatus === "expired");
        const due = rows.filter(row => row.dateStatus === "due-soon");
        const details = expired.length ? ` ${expired.map(row => `${label(row.itemId)} lot ${row.lot}`).join(", ")} need associate review.` : "";
        return conclude(rows.length ? `Checked ${rows.length} simulated package dates. ${expired.length} expired, ${due.length} due today or tomorrow, ${unreadable} unverified.${details}`
          : "No readable package-date records match this scope.", rows, !rows.length || !!(expired.length + due.length + unreadable));
      }
      const ordered = rows.filter(row => row.dateStatus !== "unverified" && Number.isInteger(row.order));
      const reversed = ordered.filter(front => ordered.some(back => front.zoneId === back.zoneId && front.itemId === back.itemId && back.order > front.order && back.expires < front.expires));
      const comparable = ordered.some(front => ordered.some(back => front.zoneId === back.zoneId && front.itemId === back.itemId && front.order !== back.order));
      return conclude(comparable ? `Found ${reversed.length} front facings with earlier-expiring stock behind them. ${unreadable ? `${unreadable} unreadable dates need review.` : ""}`.trim()
        : "Stock rotation is unverified because matching front and back date reads are unavailable.", rows, !comparable || !!(reversed.length + unreadable),
      { misplaced: reversed.map(row => row.id) });
    });
  }

  function coldChain() {
    const cooling = (itemId && !zoneId ? sample.cooling.filter(row => row.zoneId === items.get(itemId)?.zoneId) : sample.cooling)
      .filter(row => !zoneId || row.zoneId === zoneId);
    const exposure = scoped(sample.exposure);
    go(zoneId ? [zoneId] : [...cooling, ...exposure].map(row => row.zoneId), () => {
      const readings = cooling.filter(row => visited.has(row.zoneId)).map(row => {
        const verified = row.source === probe && fresh(row, 5 * minute) && [row.temperatureC, row.minC, row.maxC].every(Number.isFinite) && row.minC <= row.maxC;
        return { ...row, temperatureStatus: !verified ? "unverified" : row.temperatureC < row.minC || row.temperatureC > row.maxC ? "outside-limit" : "within-limit" };
      });
      const out = readings.filter(row => row.temperatureStatus === "outside-limit" || (row.temperatureStatus !== "unverified" && row.doorOpen === true));
      const unknown = readings.filter(row => row.temperatureStatus === "unverified");
      const outside = exposure.filter(row => visited.has(row.zoneId)).map(row => ({ ...row,
        exposedMinutes: row.source === camera && fresh(row) && Number.isFinite(row.outsideSince) && row.outsideSince <= row.readAt
          ? Math.floor((timeAt(row) - row.outsideSince) / minute) : null,
      }));
      const details = readings.filter(row => row.temperatureStatus !== "unverified").map(row => `${zone(row.zoneId)} read ${row.temperatureC} °C${row.doorOpen ? " with the door open" : ""}`);
      const exposureDetails = outside.map(row => `${label(row.itemId)} at ${zone(row.zoneId)} ${row.exposedMinutes == null ? "has unverified exposure time" : `has ${row.exposedMinutes} minutes of observed exposure`}`);
      conclude(`${details.length ? `${details.join(". ")}.` : "No verified recent simulated temperature reading is available for this scope."}${unknown.length ? ` ${unknown.length} cooler readings are unverified.` : ""}
        ${exposureDetails.length ? `${exposureDetails.join(". ")}. ` : ""}${out.length || outside.length ? "An associate must decide the disposition." : ""}`.replace(/\s+/g, " ").trim(), [...readings, ...outside],
      !readings.length || !!(out.length + unknown.length + outside.length));
    });
  }

  function recallOrHold() {
    const directHold = operation === "verify-hold" && reference ? sample.custody.find(row => normalize(row.id) === reference) : null;
    const bulletins = sample.bulletins.filter(row => row.active === true && row.source === sourceCatalog && normalize(row.lot)
      && (!itemId || row.itemId === itemId) && (byRef(row) || (directHold && row.itemId === directHold.itemId && normalize(row.lot) === normalize(directHold.lot))));
    if (!bulletins.length) return conclude("No active simulated recall bulletin matches that reference.", [], true);
    const relevant = row => bulletins.some(bulletin => bulletin.itemId === row.itemId && (!row.lot || normalize(bulletin.lot) === normalize(row.lot)));
    const lots = [...sample.dated, ...sample.reserveLots].filter(relevant).filter(selected).filter(row => row.slot == null || !storeInventory.shelfVacancies.some(vacancy =>
      vacancy.zoneId === row.zoneId && vacancy.itemId === row.itemId && vacancy.slot === row.slot));
    const custody = sample.custody.filter(row => relevant(row) && selected(row) && (!directHold || row.id === directHold.id));
    const checks = operation === "verify-hold" ? custody : lots;
    go(zoneId ? [zoneId] : checks.map(row => row.zoneId), () => {
      if (operation === "verify-hold") {
        const rows = custody.filter(row => visited.has(row.zoneId)).map(row => ({ ...row,
          verified: row.source === sourceCatalog && row.zoneId === "stockroom" && row.acknowledged === true && fresh(row)
            && bulletins.some(bulletin => bulletin.itemId === row.itemId && normalize(bulletin.lot) === normalize(row.lot))
            && /^HOLD-[A-Z0-9]+$/.test(row.expectedBin) && row.observedBin === row.expectedBin
            && !!row.sourceUnitId && row.sourceUnitId === row.observedUnitId
            && (lots.some(lot => lot.id === row.sourceUnitId && lot.zoneId === row.zoneId
              && lot.itemId === row.itemId && normalize(lot.lot) === normalize(row.lot) && lot.source === labelRead && fresh(lot))
              || (sample.exceptionTransfers ?? []).some(transfer => transfer.status === "verified" && transfer.kind === "recall"
                && transfer.unitId === row.sourceUnitId && transfer.itemId === row.itemId && transfer.lot === row.lot
                && transfer.destinationZoneId === row.zoneId && transfer.bin === row.observedBin && transfer.verifiedAt === row.readAt)),
        }));
        const verified = rows.filter(row => row.verified).length;
        return conclude(rows.length ? `Verified ${verified} of ${rows.length} recorded simulated hold entries. ${rows.map(row => `${row.observedBin ?? "Unverified bin"} for ${label(row.itemId)}`).join(". ")}.`
          : "No simulated hold entries could be verified for that lot.", rows, !rows.length || verified !== rows.length);
      }
      const rows = lots.filter(row => visited.has(row.zoneId)).map(row => ({ ...row,
        lotStatus: row.lot && row.source === labelRead && fresh(row) ? "matching-lot" : "lot-unverified",
      }));
      const matches = rows.filter(row => row.lotStatus === "matching-lot");
      const remaining = rows.length - matches.length;
      const details = matches.map(row => `${label(row.itemId)} ${row.lot} at ${zone(row.zoneId)}`).join(", ");
      const summary = `Found ${matches.length} exact simulated recall lot matches${details ? ` (${details})` : ""}. ${remaining} lot reads need review.`;
      if (!matches.length) return conclude(summary, rows, true, { bulletins });
      notify({ label: "Recall review" }, `Review matching recall locations. ${details}.`, () => {
        const acknowledged = state.payload?.status === "acknowledged";
        conclude(`${summary} ${acknowledged ? "The virtual associate acknowledged the report." : "Associate acknowledgment is unverified."}`, rows, true, { bulletins, acknowledged });
      });
    });
  }

  function damage() {
    const observations = scoped(sample.damages);
    go(zoneId ? [zoneId] : observations.map(row => row.zoneId), () => {
      const rows = observations.filter(row => visited.has(row.zoneId) && row.source === camera && fresh(row) && typeof row.condition === "string" && row.condition.trim());
      const unacknowledged = rows.filter(row => !row.acknowledged);
      const message = rows.map(row => `${label(row.itemId)} at ${zone(row.zoneId)} has ${row.condition.toLowerCase()}`).join(". ");
      if (!unacknowledged.length) return conclude(rows.length ? `Checked ${rows.length} acknowledged simulated damage handoffs. ${message}.`
        : "No current damage evidence matches this scope.", rows, !rows.length || observations.length !== rows.length);
      notify({ label: "Damage review" }, message, () => {
        const acknowledged = state.payload?.status === "acknowledged";
        conclude(`${message}. ${acknowledged ? "The virtual associate acknowledged the report." : "Associate acknowledgment is unverified."} The disposition remains open.`, rows, true, { acknowledged });
      });
    });
  }

  function exceptionCustody() {
    const matches = (sample.exceptionTransfers ?? []).filter(row => reference && [row.id, row.unitId, row.lot].some(value => normalize(value) === reference));
    if (matches.length !== 1) return conclude("Choose one exact simulated recall unit or damage claim reference.", [], true);
    const transfer = matches[0];
    const approving = operation === "approve-exception-handoff";
    const relevantZone = approving ? transfer.sourceZoneId : transfer.destinationZoneId;
    const row = () => ({
      id: transfer.id, kind: transfer.kind, unitId: transfer.unitId, itemId: transfer.itemId, lot: transfer.lot,
      sourceZoneId: transfer.sourceZoneId, destinationZoneId: transfer.destinationZoneId, bin: transfer.bin,
      recipient: transfer.recipient, status: transfer.status, authorizedAt: transfer.authorizedAt ?? null, verifiedAt: transfer.verifiedAt ?? null,
    });
    const report = (message, review, extra = {}) => conclude(message, [row()], review, { source: sourceCatalog, ...extra });
    if (zoneId && zoneId !== relevantZone) return report(`The recorded ${approving ? "source" : "destination"} is ${zone(relevantZone)}.`, true);
    if (transfer.status === "verified") return report(`${transfer.id} already has a verified simulated receipt at ${transfer.bin}.`, false);
    if (approving && transfer.status === "approved") return report(`${transfer.id} is already approved. Verify the destination receipt to close it.`, true);
    if (!approving && transfer.status !== "approved") return report(`Approve the associate handoff for ${transfer.id} before verifying a receipt.`, true);
    const recall = transfer.kind === "recall";
    const validDestination = transfer.destinationZoneId === "stockroom" && transfer.recipient === (recall ? "Inventory lead" : "Claims lead")
      && (recall ? /^HOLD-[A-Z0-9]+$/ : /^CLAIMS-[A-Z0-9]+$/).test(transfer.bin);
    const source = (recall ? sample.dated : sample.damages).find(row => row.id === transfer.unitId && row.itemId === transfer.itemId && row.zoneId === transfer.sourceZoneId);
    const activeRecall = sample.bulletins.some(bulletin => bulletin.id === transfer.id && bulletin.active && bulletin.source === sourceCatalog
      && bulletin.itemId === transfer.itemId && bulletin.lot === transfer.lot);
    const sourceMatches = !!source && (recall ? activeRecall && !!source.lot && source.lot === transfer.lot && source.source === labelRead
      && Number.isInteger(source.slot) && !isVacant(source.zoneId, source.itemId, source.slot) : transfer.kind === "damage"
      && source.source === camera && typeof source.condition === "string" && !!source.condition.trim());
    if (!validDestination || !sourceMatches) return report("The approved destination or original item identity requires associate review.", true);
    go([relevantZone], () => {
      if (!visited.has(relevantZone)) return report("The exception checkpoint could not be verified.", true);
      if (approving) {
        if (!fresh(source)) return report("The source observation is too old to approve a handoff.", true);
        return notify({ label: label(transfer.itemId) }, `Review ${transfer.id} and accept custody for ${transfer.bin} at ${zone(transfer.destinationZoneId)}.`, () => {
          const acknowledged = state.payload?.status === "acknowledged" && state.payload.recipient === transfer.recipient;
          if (!acknowledged) return report("Authorization is pending a simulated lead acknowledgment.", true);
          transfer.status = "approved";
          transfer.authorizedAt = now();
          report(`${transfer.recipient} approved the simulated handoff for ${transfer.id}. The receipt remains open at ${transfer.bin}.`, true);
        }, "I approve associate handling to the recorded exception bin.", "phone", transfer.recipient);
      }
      const receipt = transfer.receipt;
      if (!receipt || receipt.source !== receiptScanner || receipt.zoneId !== relevantZone || receipt.bin !== transfer.bin
        || receipt.unitId !== transfer.unitId || receipt.itemId !== transfer.itemId || receipt.lot !== transfer.lot || receipt.recipient !== transfer.recipient
        || !Number.isFinite(transfer.authorizedAt)) {
        return report("The destination scan did not match the approved unit, SKU, lot, bin, and recipient. Custody remains open.", true);
      }
      const labels = [`ST:LOC:${receipt.unitId}`, `ST:LOC:${receipt.bin}`, `ST:SKU:${items.get(receipt.itemId)?.sku ?? receipt.itemId.toUpperCase()}`];
      if (receipt.lot) labels.push(`ST:LOT:${receipt.lot}`);
      const frame = (ctx.captureFrame ?? capture)(labels);
      state.frame = frame;
      const decoded = labels.every((value, index) => frame.detections.some(hit => hit.index === index && hit.value === value));
      state.evidence?.push({ kind: "exception-receipt-qr", targetId: relevantZone, identified: decoded, labels: frame.detections.map(hit => hit.value), source: receiptScanner });
      if (!decoded) return report("The destination identity labels could not be read. Custody remains open.", true);
      notify({ label: label(transfer.itemId) }, `Confirm receipt of ${transfer.unitId} at ${transfer.bin}.`, () => {
        const acknowledged = state.payload?.status === "acknowledged" && state.payload.recipient === transfer.recipient;
        if (!acknowledged) return report("The destination matched. The designated lead still needs to confirm receipt.", true);
        if (recall && !removeShelfUnit(storeInventory, source.zoneId, source.itemId, source.slot)) return report("The source slot changed. The receipt needs reconciliation.", true);
        transfer.status = "verified";
        transfer.verifiedAt = Math.max(now(), transfer.authorizedAt + 1);
        if (recall) {
          state.shelfVacancies = storeInventory.shelfVacancies;
          sample.custody.push({ id: `HOLD-${transfer.unitId}`, sourceUnitId: transfer.unitId, observedUnitId: receipt.unitId,
            zoneId: receipt.zoneId, itemId: receipt.itemId, lot: receipt.lot, expectedBin: transfer.bin, observedBin: receipt.bin,
            acknowledged: true, readAt: transfer.verifiedAt, source: sourceCatalog });
        } else {
          source.acknowledged = true;
        }
        report(`Verified the simulated associate receipt for ${transfer.id} in ${transfer.bin}. ${transfer.recipient} confirmed custody.`, false, { receipt });
      }, "I confirm the exact unit is in the approved bin.", "phone", transfer.recipient);
    });
  }

  function goBacks() {
    const recovering = operation === "route-go-backs";
    const cargo = storeInventory.carrying;
    const observations = [...storeInventory.floorItems, ...(recovering && cargo?.placementId ? [cargo] : [])].filter(row => !zoneId || row.zoneId === zoneId);
    const hasLocalCoordinate = row => row.zoneId === "here" && Array.isArray(row.position) && row.position.length === 2 && row.position.every(Number.isFinite);
    go(zoneId ? [zoneId] : observations.filter(row => !hasLocalCoordinate(row)).map(row => row.zoneId), () => {
      const jobs = observations.map(placed => {
        const { returnable, condition, reason } = floorConditionDecision(placed);
        const target = targets.get(placed.originZoneId);
        const item = items.get(placed.itemId);
        const matched = (visited.has(placed.zoneId) || hasLocalCoordinate(placed) || placed === cargo) && item && target && placed.placementId;
        const destination = returnable && matched && isVacant(placed.originZoneId, placed.itemId, placed.originSlot)
          ? { zoneId: target.id, slot: placed.originSlot } : null;
        return { placed, target, item, row: {
          placementId: placed.placementId, label: placed.label, foundZoneId: placed.zoneId, condition, destination,
          ...(hasLocalCoordinate(placed) && { floorPosition: placed.position }),
          status: destination ? "planned" : "needs-review",
          reason: destination ? null : reason ?? "The original destination or vacant shelf slot is unverified.",
        } };
      });
      const rows = jobs.map(job => job.row).sort((a, b) => Number(!a.destination) - Number(!b.destination)
        || (a.destination?.zoneId ?? "").localeCompare(b.destination?.zoneId ?? ""));
      const planned = jobs.filter(job => job.row.destination);
      const route = [];
      const source = "simulated floor ledger";
      if (!recovering) return conclude(`Go-back audit ready. ${planned.length} floor ledger entries have mapped shelf destinations and ${rows.length - planned.length} need review.`, rows,
        planned.length !== rows.length, { source, changesApplied: false });

      function finishRoute() {
        const returned = rows.filter(row => row.status === "verified").length;
        const unresolved = rows.length - returned;
        const holding = !!storeInventory.carrying;
        const message = !rows.length ? "No tracked go-backs were available in the checked scope."
          : `Verified ${returned} of ${rows.length} go-back shelf returns.${unresolved ? ` ${unresolved} entries remain open.` : ""}`;
        return conclude(message + (holding ? " I’m holding an item for associate review." : ""), rows, !!(unresolved || holding), {
          source, route, changesApplied: returned > 0,
        });
      }

      function executeNext() {
        const held = storeInventory.carrying;
        const heldJob = planned.find(job => job.placed.placementId === held?.placementId);
        if (!planned.length || typeof returnFloorItem !== "function" || (held && !heldJob)) return finishRoute();
        if (!heldJob && Array.isArray(state.position)) {
          const proximity = job => Array.isArray(job.placed.position) ? Math.hypot(...job.placed.position.map((coordinate, axis) => coordinate - state.position[axis])) : Infinity;
          planned.sort((left, right) => proximity(left) - proximity(right));
        }
        const job = heldJob ?? planned[0];
        planned.splice(planned.indexOf(job), 1);
        const { placed, target, item, row } = job;
        route.push({ placementId: row.placementId, pickupZoneId: row.foundZoneId, ...row.destination });
        return returnFloorItem(placed, target, item, () => {
          row.status = "verified";
          executeNext();
        }, failure => {
          row.status = "needs-review";
          row.reason = failure;
          executeNext();
        });
      }
      executeNext();
    });
  }

  function seasonal() {
    const observations = scoped(sample.seasonal);
    go(zoneId ? [zoneId] : observations.map(row => row.zoneId), () => {
      const rows = observations.filter(row => visited.has(row.zoneId) && row.source === camera && fresh(row)
        && [row.expectedUnits, row.presentUnits].every(value => Number.isInteger(value) && value >= 0)).map(row => ({ ...row,
        shortage: Math.max(0, row.expectedUnits - row.presentUnits),
        proposedMove: targets.has(row.nextZoneId) && row.presentUnits ? { units: row.presentUnits, destination: row.nextZoneId } : null,
      }));
      const plan = rows.map(row => `${label(row.itemId)} at ${zone(row.zoneId)} shows ${row.presentUnits} of ${row.expectedUnits} expected${row.proposedMove ? ` with a proposed move to ${zone(row.proposedMove.destination)}` : ""}`);
      conclude(rows.length ? `Seasonal review ready. ${plan.join(". ")}.` : "No current simulated seasonal plan and stock observations match this scope.", rows,
        !rows.length || rows.length < observations.length || rows.some(row => row.shortage || row.proposedMove), { changesApplied: false });
    });
  }

  function readiness() {
    const opening = operation === "check-opening";
    const handoff = operation === "handoff-shift-issues";
    const checklist = opening ? ["entrance-east", "aisle-08", "milk"] : ["entrance-east", "stockroom", "electronics"];
    if (handoff) checklist.push("aisle-08", "milk", ...sample.reported.map(row => row.zoneId));
    const scope = zoneId ? [zoneId] : [...new Set(checklist)];
    go(scope, () => {
      const rows = scope.map(id => {
        if (!visited.has(id)) return { zoneId: id, observed: false, issues: [] };
        const notes = (handoff ? allConditions : sample.conditions).filter(row => row.zoneId === id && currentCondition(row));
        const cooler = sample.cooling.find(row => row.zoneId === id && fresh(row, 5 * minute) && row.source === probe
          && [row.temperatureC, row.minC, row.maxC].every(Number.isFinite) && row.minC <= row.maxC);
        const issues = notes.filter(row => row.status === "present").map(row => row.detail);
        if (cooler && (cooler.temperatureC < cooler.minC || cooler.temperatureC > cooler.maxC)) issues.push(`Cooler read ${cooler.temperatureC} °C outside the simulated limits`);
        if (handoff) {
          for (const alert of sample.reported.filter(row => row.zoneId === id)) {
            if (!notes.some(row => sameCondition(row, alert) && row.status === "present")) issues.push(`Condition ${alert.id} has no verified clearance`);
          }
          for (const transfer of (sample.exceptionTransfers ?? []).filter(row => row.status === "approved" && row.destinationZoneId === id)) {
            issues.push(`${transfer.id} awaits verified receipt at ${transfer.bin}`);
          }
        }
        return { zoneId: id, observed: !!(notes.length || cooler), issues, ...(cooler?.doorOpen === true && { coolerDoorOpen: true }) };
      });
      const issues = rows.filter(row => row.issues.length || row.coolerDoorOpen).length;
      const unknown = rows.filter(row => !row.observed).length;
      const summary = `${opening ? "Opening" : handoff ? "Shift handoff" : "Closing"} sample review. ${rows.length - unknown} of ${rows.length} stops had usable observations. ${issues} stops need follow-up.`;
      if (handoff && (issues || unknown)) {
        const lead = "Shift lead";
        const outstanding = rows.filter(row => !row.observed || row.issues.length || row.coolerDoorOpen).map(row => ({
          zoneId: row.zoneId,
          checks: [...row.issues, ...(!row.observed ? ["Evidence unavailable"] : []), ...(row.coolerDoorOpen ? ["Cooler door open"] : [])],
        }));
        const message = outstanding.map(({ zoneId, checks }) => `${zone(zoneId)} (${checks.join(", ")})`).join(". ");
        return notify({ label: "Shift exceptions" }, message, () => {
          const acknowledged = state.payload?.status === "acknowledged" && state.payload.recipient === lead;
          if (acknowledged) {
            (sample.shiftHandoffs ??= []).push({ recipient: lead, acknowledgedAt: now(), outstanding });
          }
          return conclude(`${summary} ${acknowledged ? "The virtual shift lead acknowledged the open work." : "Shift lead acknowledgment remains open."}`, rows, true,
            { acknowledged, recipient: lead, outstanding });
        }, "I have the open issues and will take the next check.", "phone", lead);
      }
      if (operation === "check-closing" && !storeInventory.carrying && dock) {
        return drive(dock, () => conclude(`${summary} Cart returned to the service dock.`, rows, !!(issues + unknown)), "dock", () => {
          unavailable.add(dock.id);
          conclude(summary, rows, true);
        });
      }
      return conclude(storeInventory.carrying ? `${summary} The cart is holding an item for review.` : summary, rows, !!(issues + unknown) || !!storeInventory.carrying);
    });
  }

  function interruption() {
    const cargo = storeInventory.carrying;
    const returnable = cargo?.placementId && items.has(cargo.itemId) && targets.has(cargo.originZoneId)
      && floorConditionDecision(cargo).returnable && isVacant(cargo.originZoneId, cargo.itemId, cargo.originSlot);
    const rows = cargo ? [{ itemId: cargo.itemId, placementId: cargo.placementId ?? null, verifiedReturn: !!returnable }] : [];
    conclude(cargo ? `The cart is holding ${label(cargo.itemId)}. ${returnable ? "The floor pickup and original shelf slot are recorded. You can request its return." : "An associate must reconcile its destination."}`
      : "No item is currently held on the cart. Floor and shelf ledger entries are retained for the next task.", rows, !!cargo && !returnable,
    { floorEntries: storeInventory.floorItems.length, source: "simulated custody ledger" });
  }

  const run = {
    "inspect-conditions": inspect, "monitor-store-conditions": inspect, "recheck-obstruction": recheck,
    "check-expiry": dates, "check-rotation": dates, "check-cold-chain": coldChain,
    "find-recall": recallOrHold, "verify-hold": recallOrHold, "report-damage": damage,
    "approve-exception-handoff": exceptionCustody, "verify-exception-receipt": exceptionCustody,
    "track-go-backs": goBacks, "route-go-backs": goBacks, "audit-seasonal": seasonal, "check-opening": readiness,
    "check-closing": readiness, "handoff-shift-issues": readiness, "review-interruption": interruption,
  };
  return run[operation]();
}
