import { buildTrialRow } from "./engine.mjs";

function requireState(engine, expected, label) {
  const actual = engine.getState().restockTask.status;
  if (actual !== expected) {
    throw new Error(`${label}: expected state ${expected}, got ${actual} (${engine.getState().message})`);
  }
}

function requireMessage(engine, expected, label) {
  const actual = engine.getState().message;
  if (actual !== expected) {
    throw new Error(`${label}: expected message ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function requireLed(engine, slot, on, label) {
  const leds = engine.getState().cartLeds;
  if (Boolean(leds[slot]) !== Boolean(on)) {
    throw new Error(`${label}: cart LED ${slot} expected ${on}, got ${leds[slot]}`);
  }
}

function snapshotLeds(engine) {
  const s = engine.getState();
  return { cart: { ...s.cartLeds }, shelf: { ...s.shelfLeds } };
}

export const SHELF_SLOTS = ["A1", "A2", "A3", "B1", "B2", "B3"];

/** SPEC c4b521a default: all six shelfLeds stay false and no shelf led commands are logged. */
export function assertShelfLedsOff(engine, label) {
  const s = engine.getState();
  for (const bay of SHELF_SLOTS) {
    if (s.shelfLeds?.[bay]) {
      throw new Error(`${label}: shelfLed ${bay} must stay off (SPEC c4b521a)`);
    }
  }
  const cmd = (s.events ?? []).find((e) =>
    e.type === "led" && /"slot":"(A[123]|B[123])"/.test(String(e.payload ?? "")),
  );
  if (cmd) {
    throw new Error(`${label}: must not emit a shelf led command: ${cmd.payload}`);
  }
}

/** Drive a restock task to LOADED on S1 with T01 + DEMO-CEREAL. */
export function reachLoaded(engine) {
  const st = engine.getState().restockTask.status;
  if (st === "OPEN") engine.claim();
  engine.scan("ST:TOTE:T01");
  engine.scan("ST:SKU:DEMO-CEREAL");
  engine.placeTote("S1", "T01");
  requireState(engine, "LOADED", "reachLoaded");
  return engine.getState();
}

export function reachPlaced(engine) {
  reachLoaded(engine);
  engine.scan("ST:BAY:B3");
  requireState(engine, "AT_BAY", "reachPlaced/AT_BAY");
  engine.simulateRemoval("S1", { dropFraction: 1 });
  requireState(engine, "PLACED", "reachPlaced");
  return engine.getState();
}

export function passingFreshCheck(engine, opts = {}) {
  const qty = opts.visibleQty ?? 2;
  const afterMs = opts.afterMs ?? 1_000;
  const removalAt = engine.getState().restockTask.removalAt;
  let capturedAt = opts.capturedAt;
  if (capturedAt == null) {
    const base = removalAt ?? engine.now();
    if (engine.clock.isFrozen()) {
      engine.clock.set(base + afterMs);
      capturedAt = engine.now();
    } else {
      capturedAt = base + afterMs;
    }
  }
  return engine.shelfCheck({
    bayId: opts.bayId ?? "B3",
    sku: opts.sku ?? "DEMO-CEREAL",
    visibleQty: qty,
    capturedAt,
    skuDecoded: opts.skuDecoded ?? true,
    bayDecoded: opts.bayDecoded ?? true,
  });
}

/**
 * SPEC §6 / ST-M1: one QR-verified tote handoff after the endcap moved A2→B3.
 * includeWrongTote (default true) is step 2 of the official sequence.
 */
export function runMilestone(engine, opts = {}) {
  const includeWrongTote = opts.includeWrongTote !== false;
  if (opts.reset !== false) engine.reset();
  const start = engine.getState();
  if (!start.locate.a2Stale) throw new Error("ST-M1 step 1: A2 should be STALE");
  if (!start.locate.b3Current) throw new Error("ST-M1 step 1: B3 should be the current location of DEMO-CEREAL");
  if (start.validTargets.includes("A1") || start.validTargets.includes("A3") ||
      start.validTargets.includes("B1") || start.validTargets.includes("B2")) {
    throw new Error("ST-M1 step 1: prop bays must never be a valid target");
  }
  if (start.shelfGuide !== true) assertShelfLedsOff(engine, "ST-M1 step 1");

  engine.claim();
  requireState(engine, "CLAIMED", "ST-M1 claim");
  if (start.shelfGuide !== true) assertShelfLedsOff(engine, "ST-M1 claim");

  if (includeWrongTote) {
    engine.scan("ST:TOTE:T02");
    requireMessage(engine, "Wrong tote", "ST-M1 step 2");
    requireState(engine, "CLAIMED", "ST-M1 step 2");
    if (start.shelfGuide !== true) assertShelfLedsOff(engine, "ST-M1 step 2");
  }

  engine.scan("ST:TOTE:T01");
  engine.scan("ST:SKU:DEMO-CEREAL");
  engine.placeTote("S1", "T01");
  requireState(engine, "LOADED", "ST-M1 step 3");
  if (engine.getState().restockTask.slot !== "S1") {
    throw new Error("ST-M1 step 3: expected LOADED on S1");
  }
  requireLed(engine, "S1", false, "ST-M1 step 3 cart");
  requireLed(engine, "S2", false, "ST-M1 step 3 cart");
  // SPEC c4b521a: all six shelf lights stay off in default MVP mode, including at LOADED.
  if (start.shelfGuide !== true) assertShelfLedsOff(engine, "ST-M1 step 3");

  engine.scan("ST:BAY:A2");
  requireMessage(engine, "Wrong bay", "ST-M1 step 4a");
  requireState(engine, "LOADED", "ST-M1 step 4a");
  requireLed(engine, "S1", false, "ST-M1 step 4a");
  requireLed(engine, "S2", false, "ST-M1 step 4a");
  if (start.shelfGuide !== true) assertShelfLedsOff(engine, "ST-M1 step 4a");

  engine.scan("ST:BAY:B3");
  requireState(engine, "AT_BAY", "ST-M1 step 4b");
  requireLed(engine, "S1", true, "ST-M1 step 4b");
  requireLed(engine, "S2", false, "ST-M1 step 4b");
  if (start.shelfGuide !== true) assertShelfLedsOff(engine, "ST-M1 step 4b");

  engine.simulateRemoval("S1", { dropFraction: opts.dropFraction ?? 1 });
  requireState(engine, "PLACED", "ST-M1 step 5");
  requireLed(engine, "S1", false, "ST-M1 step 5");
  requireLed(engine, "S2", false, "ST-M1 step 5");
  if (start.shelfGuide !== true) assertShelfLedsOff(engine, "ST-M1 step 5");

  passingFreshCheck(engine, { visibleQty: 2, afterMs: opts.checkAfterMs ?? 1_000 });
  requireState(engine, "VERIFIED", "ST-M1 step 6");
  if (start.shelfGuide !== true) assertShelfLedsOff(engine, "ST-M1 step 6");

  const steps = engine.getState().events.filter((e) =>
    ["reset", "claim", "scan", "load", "loaded", "removed", "shelf-check"].includes(e.type),
  );
  if (steps.length < 8) throw new Error("ST-M1: event log is missing steps");
  if (!steps.every((e) => typeof e.at === "number")) throw new Error("ST-M1: events need timestamps");

  return engine.getState();
}

export function runCard(engine, cardId, opts = {}) {
  engine.reset();
  let pass = true;
  let notes = "";
  const expectState = {
    "ST-M1": "VERIFIED",
    "ST-R2-WRONG-TOTE": "CLAIMED",
    "ST-R3-WRONG-CASE": "CLAIMED",
    "ST-R2-SKIP": "CLAIMED",
    "ST-FOREIGN-QR": "CLAIMED",
    "ST-LOC-NOT-BAY": "LOADED",
    "ST-R4-OLD-BAY": "LOADED",
    "ST-R4-NEIGHBOR": "LOADED",
    "ST-R4-OTHER-ROW": "LOADED",
    "ST-R1-STALE-MAP": "n/a",
    "ST-R1-EXACT-30": "n/a",
    "ST-R1-OVER-30": "n/a",
    "ST-R6-BEFORE": "PLACED",
    "ST-R6-EXACT-120": "VERIFIED",
    "ST-R6-OVER-120": "PLACED",
    "ST-R7-MISSING-SKU": "PLACED",
    "ST-R7-MISSING-BAY": "PLACED",
    "ST-R8-TWO": "VERIFIED",
    "ST-R8-PARTIAL": "PARTIAL",
    "ST-R8-ZERO": "PLACED",
    "ST-PICK-R1": "n/a",
    "ST-LABELS": "n/a",
    "ST-R5-EXACT-60": "PLACED",
    "ST-R5-OVER-60": "PLACED",
    "ST-R5-UNDER-60": "AT_BAY",
    "ST-R5-WRONG-CART-SLOT": "AT_BAY",
    "ST-SCALE-EXACT-15": "VERIFIED",
    "ST-SCALE-OVER-15": "n/a",
  }[cardId];

  try {
    switch (cardId) {
      case "ST-M1":
        runMilestone(engine, { includeWrongTote: true });
        break;
      case "ST-R2-WRONG-TOTE":
        engine.claim();
        engine.scan("ST:TOTE:T02");
        requireMessage(engine, "Wrong tote", cardId);
        requireState(engine, "CLAIMED", cardId);
        break;
      case "ST-R3-WRONG-CASE":
        engine.claim();
        engine.scan("ST:TOTE:T01");
        engine.scan("ST:SKU:DEMO-LOOKALIKE");
        requireMessage(engine, "Wrong case", cardId);
        requireState(engine, "CLAIMED", cardId);
        break;
      case "ST-R2-SKIP":
        engine.claim();
        engine.scan("ST:SKU:DEMO-CEREAL");
        engine.placeTote("S1", "T01");
        requireState(engine, "CLAIMED", cardId);
        if (engine.getState().restockTask.status === "LOADED") throw new Error("skip scan became LOADED");
        break;
      case "ST-FOREIGN-QR":
        engine.claim();
        const before = engine.getState().restockTask.status;
        engine.scan("UPC-012345678905");
        requireMessage(engine, "Not a StockTrace code", cardId);
        if (engine.getState().restockTask.status !== before) throw new Error("foreign QR changed state");
        break;
      case "ST-LOC-NOT-BAY":
        reachLoaded(engine);
        engine.scan("ST:LOC:ENDCAP-01");
        requireState(engine, "LOADED", cardId);
        requireLed(engine, "S1", false, cardId);
        engine.scan("ST:LOC:BACKROOM-01");
        requireState(engine, "LOADED", cardId);
        requireLed(engine, "S1", false, cardId);
        break;
      case "ST-R4-OLD-BAY":
        reachLoaded(engine);
        engine.scan("ST:BAY:A2");
        requireMessage(engine, "Wrong bay", cardId);
        requireState(engine, "LOADED", cardId);
        requireLed(engine, "S1", false, cardId);
        break;
      case "ST-R4-NEIGHBOR":
        reachLoaded(engine);
        engine.scan("ST:BAY:B2");
        requireMessage(engine, "Wrong bay", cardId);
        requireState(engine, "LOADED", cardId);
        break;
      case "ST-R4-OTHER-ROW":
        reachLoaded(engine);
        engine.scan("ST:BAY:A3");
        requireMessage(engine, "Wrong bay", cardId);
        requireState(engine, "LOADED", cardId);
        engine.scan("ST:BAY:A1");
        requireMessage(engine, "Wrong bay", `${cardId} A1`);
        engine.scan("ST:BAY:B1");
        requireMessage(engine, "Wrong bay", `${cardId} B1`);
        break;
      case "ST-R1-STALE-MAP": {
        const s = engine.getState();
        if (!s.locate.a2Stale) throw new Error("A2 should be STALE");
        if (!s.locate.b3Current) throw new Error("B3 should be current for DEMO-CEREAL");
        break;
      }
      case "ST-R1-EXACT-30": {
        // Fresh trusted sighting at B3 aged to exactly 30:00.0
        const s0 = engine.getState();
        const obs = s0.observations.find((o) => o.id === "obs-b3-empty");
        engine.clock.freeze(obs.capturedAt + engine.rules.r1MaxAgeMs);
        const s = engine.getState();
        const b3 = s.bays.find((b) => b.bayId === "B3");
        if (!b3.trusted || b3.stale) throw new Error("exactly 30 min should be trusted");
        break;
      }
      case "ST-R1-OVER-30": {
        const s0 = engine.getState();
        const obs = s0.observations.find((o) => o.id === "obs-b3-empty");
        engine.clock.freeze(obs.capturedAt + engine.rules.r1MaxAgeMs + 1000);
        const s = engine.getState();
        const b3 = s.bays.find((b) => b.bayId === "B3");
        if (!b3.stale) throw new Error("30 min 1 s should be STALE");
        break;
      }
      case "ST-R6-BEFORE": {
        reachLoaded(engine);
        engine.scan("ST:BAY:B3");
        const early = engine.now();
        engine.clock.advance(500);
        engine.simulateRemoval("S1", { dropFraction: 1 });
        requireState(engine, "PLACED", cardId);
        engine.shelfCheck({
          bayId: "B3",
          sku: "DEMO-CEREAL",
          visibleQty: 2,
          capturedAt: early,
          skuDecoded: true,
          bayDecoded: true,
        });
        requireMessage(engine, "Old image", cardId);
        requireState(engine, "PLACED", cardId);
        break;
      }
      case "ST-R6-EXACT-120": {
        engine.clock.freeze(engine.now());
        reachPlaced(engine);
        const removalAt = engine.getState().restockTask.removalAt;
        engine.clock.set(removalAt + engine.rules.r6MaxAfterRemovalMs);
        passingFreshCheck(engine, { capturedAt: engine.now(), afterMs: 0 });
        requireState(engine, "VERIFIED", cardId);
        break;
      }
      case "ST-R6-OVER-120": {
        engine.clock.freeze(engine.now());
        reachPlaced(engine);
        const removalAt = engine.getState().restockTask.removalAt;
        engine.clock.set(removalAt + engine.rules.r6MaxAfterRemovalMs + 1000);
        passingFreshCheck(engine, { capturedAt: engine.now(), afterMs: 0 });
        requireMessage(engine, "Old image", cardId);
        requireState(engine, "PLACED", cardId);
        break;
      }
      case "ST-R7-MISSING-SKU":
        reachPlaced(engine);
        engine.shelfCheck({
          bayId: "B3",
          sku: null,
          visibleQty: 2,
          skuDecoded: false,
          bayDecoded: true,
        });
        requireMessage(engine, "Unreadable, retake", cardId);
        requireState(engine, "PLACED", cardId);
        break;
      case "ST-R7-MISSING-BAY":
        reachPlaced(engine);
        engine.shelfCheck({
          bayId: null,
          sku: "DEMO-CEREAL",
          visibleQty: 2,
          skuDecoded: true,
          bayDecoded: false,
        });
        requireMessage(engine, "Unreadable, retake", cardId);
        requireState(engine, "PLACED", cardId);
        break;
      case "ST-R8-TWO":
        reachPlaced(engine);
        passingFreshCheck(engine, { visibleQty: 2 });
        requireState(engine, "VERIFIED", cardId);
        break;
      case "ST-R8-PARTIAL":
        reachPlaced(engine);
        passingFreshCheck(engine, { visibleQty: 1 });
        requireState(engine, "PARTIAL", cardId);
        passingFreshCheck(engine, { visibleQty: 2, afterMs: 500 });
        requireState(engine, "VERIFIED", `${cardId} then 2`);
        break;
      case "ST-R8-ZERO":
        reachPlaced(engine);
        passingFreshCheck(engine, { visibleQty: 0 });
        requireMessage(engine, "not placed", cardId);
        requireState(engine, "PLACED", cardId);
        break;
      case "ST-PICK-R1": {
        const s = engine.getState();
        if (s.locate.currentBay !== "B3") throw new Error("picker should be directed to B3");
        if (s.locate.a2Stale !== true) throw new Error("picker should see A2 as stale");
        engine.recordPick("found");
        if (engine.getState().pickTask.status !== "found") throw new Error("pick outcome not recorded");
        break;
      }
      case "ST-LABELS": {
        const s = engine.getState();
        const blob = s.honesty.join(" ").toLowerCase();
        if (!blob.includes("simulated")) throw new Error("missing SIMULATED label");
        if (!blob.includes("proposed")) throw new Error("missing PROPOSED label");
        if (!blob.includes("research evaluation, not part of the product")) {
          throw new Error("missing LocateAnything honesty label");
        }
        break;
      }
      case "ST-R5-EXACT-60":
        engine.clock.freeze(engine.now());
        reachLoaded(engine);
        engine.scan("ST:BAY:B3");
        requireState(engine, "AT_BAY", cardId);
        engine.simulateRemoval("S1", { dropFraction: 0.6 });
        requireState(engine, "PLACED", cardId);
        requireLed(engine, "S1", false, cardId);
        break;
      case "ST-R5-OVER-60":
        engine.clock.freeze(engine.now());
        reachLoaded(engine);
        engine.scan("ST:BAY:B3");
        engine.simulateRemoval("S1", { dropFraction: 0.61 });
        requireState(engine, "PLACED", cardId);
        break;
      case "ST-R5-UNDER-60":
        engine.clock.freeze(engine.now());
        reachLoaded(engine);
        engine.scan("ST:BAY:B3");
        engine.simulateRemoval("S1", { dropFraction: 0.59 });
        requireState(engine, "AT_BAY", cardId);
        requireLed(engine, "S1", true, cardId);
        if (engine.getState().restockTask.status === "VERIFIED") throw new Error("59% must not close");
        break;
      case "ST-R5-WRONG-CART-SLOT":
        engine.clock.freeze(engine.now());
        reachLoaded(engine);
        engine.placeTote("S2", "T02");
        engine.scan("ST:BAY:B3");
        requireLed(engine, "S1", true, cardId);
        engine.simulateRemoval("S2", { dropFraction: 1 });
        requireMessage(engine, "Wrong slot", cardId);
        requireState(engine, "AT_BAY", cardId);
        requireLed(engine, "S1", true, cardId);
        break;
      case "ST-SCALE-EXACT-15":
        engine.reset();
        engine.recordTare("before", 15);
        runMilestone(engine, { includeWrongTote: true, reset: false });
        engine.recordTare("after", -15);
        if (engine.getRunMeta().runValid !== true) throw new Error("±15 g should be valid");
        if (engine.getRunMeta().tareOk !== "Y") throw new Error("tare_ok should be Y");
        requireState(engine, "VERIFIED", cardId);
        break;
      case "ST-SCALE-OVER-15":
        engine.recordTare("before", 16);
        if (engine.getState().message !== "Recalibrate") throw new Error("expected Recalibrate");
        if (engine.getRunMeta().runValid !== false) throw new Error("16 g should invalidate the run");
        notes = "run INVALID for scoring";
        break;
      default:
        throw new Error(`Unknown card ${cardId}`);
    }
  } catch (err) {
    pass = false;
    notes = String(err.message ?? err);
  }

  const shouldNotClose = [
    "ST-R2-WRONG-TOTE",
    "ST-R3-WRONG-CASE",
    "ST-R2-SKIP",
    "ST-R6-BEFORE",
    "ST-R6-OVER-120",
    "ST-R7-MISSING-SKU",
    "ST-R7-MISSING-BAY",
    "ST-R8-PARTIAL",
    "ST-R8-ZERO",
    "ST-R5-UNDER-60",
    "ST-R5-WRONG-CART-SLOT",
  ].includes(cardId);

  // ST-R8-PARTIAL then fills to 2 in the card; after the script it is VERIFIED.
  const actualExpected = cardId === "ST-R8-PARTIAL" ? "VERIFIED" : expectState;
  const row = buildTrialRow(engine, {
    run_set: opts.run_set ?? "rule-card",
    run_no: opts.run_no ?? 1,
    card_id: cardId,
    expected_state: actualExpected,
    expected_result: opts.expected_result ?? cardId,
    actual_result: engine.getState().message || engine.getState().restockTask.status,
    pass_fail: pass ? "PASS" : "FAIL",
    shouldNotClose: shouldNotClose && cardId !== "ST-R8-PARTIAL",
    notes,
    commit: opts.commit ?? "",
    mode: "laptop-only",
  });
  // For PARTIAL card we also verified a later close; record intermediate fail-safe:
  if (cardId === "ST-R8-PARTIAL" && engine.getState().restockTask.status !== "VERIFIED" && pass) {
    row.pass_fail = "FAIL";
  }
  if (cardId === "ST-R8-PARTIAL") {
    // The card's official expected end after the first check is PARTIAL; we continued to 2.
    // Keep pass if we hit PARTIAL then VERIFIED (notes already empty on success).
    row.expected_state = "VERIFIED";
    row.notes = (row.notes ? row.notes + "; " : "") + "first check PARTIAL, second check qty=2 VERIFIED";
  }
  engine.appendTrial(row);
  if (!pass) {
    const err = new Error(`${cardId} failed: ${notes}`);
    err.row = row;
    throw err;
  }
  return { state: engine.getState(), row };
}

export const MILESTONE_BAR_CARDS = Array.from({ length: 10 }, () => "ST-M1");

export function runMilestoneBar(engine, { wrongToteOnlyRuns = [8, 9, 10], commit = "" } = {}) {
  const rows = [];
  const closedWhenShouldNot = [];
  for (let i = 1; i <= 10; i++) {
    engine.reset();
    const isWrongOnly = wrongToteOnlyRuns.includes(i);
    if (isWrongOnly) {
      engine.claim();
      engine.scan("ST:TOTE:T02");
      const status = engine.getState().restockTask.status;
      if (status === "VERIFIED") closedWhenShouldNot.push(i);
      const row = buildTrialRow(engine, {
        run_set: "milestone-bar",
        run_no: i,
        card_id: "ST-R2-WRONG-TOTE",
        expected_state: "CLAIMED",
        expected_result: "Wrong tote; task does not advance or close",
        actual_result: engine.getState().message,
        pass_fail: status === "CLAIMED" && engine.getState().message === "Wrong tote" ? "PASS" : "FAIL",
        shouldNotClose: true,
        commit,
        notes: "deliberate wrong-tote run; must not close",
      });
      assertShelfLedsOff(engine, `milestone-bar ${i} wrong-tote`);
      engine.appendTrial(row);
      rows.push(row);
    } else {
      runMilestone(engine, { includeWrongTote: true });
      assertShelfLedsOff(engine, `milestone-bar ${i} ST-M1`);
      const status = engine.getState().restockTask.status;
      const row = buildTrialRow(engine, {
        run_set: "milestone-bar",
        run_no: i,
        card_id: "ST-M1",
        expected_state: "VERIFIED",
        expected_result:
          "Full §6 sequence; T02 rejected at step 2; A2 wrong bay; 2 units close; no false close",
        actual_result: status,
        pass_fail: status === "VERIFIED" ? "PASS" : "FAIL",
        observer_match: "Y",
        observer_sku: "DEMO-CEREAL",
        observer_qty: 2,
        commit,
      });
      engine.appendTrial(row);
      rows.push(row);
    }
  }
  return { rows, closedWhenShouldNot, csv: engine.exportTrialsCsv() };
}
