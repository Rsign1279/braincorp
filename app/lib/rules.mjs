import { MESSAGES, parseQr } from "./qr.mjs";

export function evaluateLocationTrust(observation, fixture, now, rules) {
  const capturedAt = observation.capturedAt;
  const ageMs = now - capturedAt;
  const readable = observation.readable === true;
  const mapMatch = fixture != null && observation.mapRev === fixture.mapRev;
  const withinAge = ageMs <= rules.r1MaxAgeMs;
  const staleByAge = !withinAge;
  const staleByMap = !mapMatch;
  const stale = !readable || staleByAge || staleByMap;
  const trusted = readable && withinAge && mapMatch;
  return {
    rule: "R1",
    trusted,
    stale,
    staleByAge,
    staleByMap,
    readable,
    mapMatch,
    ageMs,
    withinAge,
  };
}

/** Latest readable observation of a SKU, plus whether it is trusted. */
export function latestSkuSighting(observations, sku, fixtures, now, rules) {
  const list = observations
    .filter((o) => o.sku === sku && o.readable === true)
    .slice()
    .sort((a, b) => a.capturedAt - b.capturedAt);
  const latest = list.at(-1) ?? null;
  if (!latest) return { latest: null, trusted: null, stale: [] };
  const fixture = fixtures.find((f) => f.bayId === latest.bayId) ?? null;
  const ev = evaluateLocationTrust(latest, fixture, now, rules);
  const staleBays = [];
  for (const obs of list) {
    const fx = fixtures.find((f) => f.bayId === obs.bayId);
    const e = evaluateLocationTrust(obs, fx, now, rules);
    if (e.stale) staleBays.push({ observation: obs, evaluation: e });
  }
  return { latest, evaluation: ev, trusted: ev.trusted ? latest : null, stale: staleBays };
}

export function evaluateBayFreshness(observation, fixture, now, rules) {
  if (!observation) {
    return { rule: "R1", stale: false, trusted: false, empty: true };
  }
  return evaluateLocationTrust(observation, fixture, now, rules);
}

export function evaluateToteScan(payload, task) {
  const parsed = typeof payload === "string" ? parseQr(payload) : payload;
  if (parsed.kind === "foreign") {
    return { rule: "R2", accepted: false, message: MESSAGES.foreign, parsed };
  }
  if (parsed.kind !== "tote") {
    return { rule: "R2", accepted: false, message: MESSAGES.foreign, parsed };
  }
  if (parsed.toteId === task.toteId) {
    return { rule: "R2", accepted: true, message: null, parsed };
  }
  return { rule: "R2", accepted: false, message: MESSAGES.wrongTote, parsed };
}

export function evaluateCaseScan(payload, task) {
  const parsed = typeof payload === "string" ? parseQr(payload) : payload;
  if (parsed.kind === "foreign") {
    return { rule: "R3", accepted: false, message: MESSAGES.foreign, parsed };
  }
  if (parsed.kind !== "sku") {
    return { rule: "R3", accepted: false, message: MESSAGES.foreign, parsed };
  }
  if (parsed.sku === task.sku) {
    return { rule: "R3", accepted: true, message: null, parsed };
  }
  return { rule: "R3", accepted: false, message: MESSAGES.wrongCase, parsed };
}

export function evaluateBayScan(payload, task, fixtures) {
  const parsed = typeof payload === "string" ? parseQr(payload) : payload;
  if (parsed.kind === "foreign") {
    return { rule: "R4", accepted: false, message: MESSAGES.foreign, parsed };
  }
  if (parsed.kind === "loc") {
    return {
      rule: "R4",
      accepted: false,
      message: "Location sign does not confirm the bay",
      parsed,
    };
  }
  if (parsed.kind !== "bay") {
    return { rule: "R4", accepted: false, message: MESSAGES.foreign, parsed };
  }
  const fixture = fixtures.find((f) => f.bayId === parsed.bayId);
  const target = task.targetBay;
  if (parsed.bayId === target) {
    return { rule: "R4", accepted: true, message: null, parsed, fixture };
  }
  return { rule: "R4", accepted: false, message: MESSAGES.wrongBay, parsed, fixture };
}

/**
 * R5: lit slot weight drops by >= 60% of that tote's calibrated mass,
 * and is stable (10 samples within ±20 g, ~1 s).
 * Removal from an unlit slot → "Wrong slot".
 * Weight never identifies a tote.
 */
export function evaluateRemoval({ litSlot, slot, samples, calibratedMassG, rules }) {
  if (!samples || samples.length === 0) {
    return { rule: "R5", accepted: false, message: "no samples", identityInferred: false };
  }
  if (litSlot && slot !== litSlot) {
    return {
      rule: "R5",
      accepted: false,
      message: MESSAGES.wrongSlot,
      identityInferred: false,
      dropFraction: null,
    };
  }
  if (!litSlot) {
    return {
      rule: "R5",
      accepted: false,
      message: MESSAGES.wrongSlot,
      identityInferred: false,
    };
  }
  const need = rules.r5StableSampleCount;
  if (samples.length < need) {
    return {
      rule: "R5",
      accepted: false,
      message: "unstable",
      identityInferred: false,
      sampleCount: samples.length,
    };
  }
  const window = samples.slice(-need);
  const times = window.map((s) => s.at);
  const span = Math.max(...times) - Math.min(...times);
  if (span + 1e-9 < rules.r5StableDurationMs) {
    return {
      rule: "R5",
      accepted: false,
      message: "unstable",
      identityInferred: false,
      spanMs: span,
    };
  }
  const grams = window.map((s) => s.grams);
  const mean = grams.reduce((a, b) => a + b, 0) / grams.length;
  const stable = grams.every((g) => Math.abs(g - mean) <= rules.r5StableWindowG);
  if (!stable) {
    return {
      rule: "R5",
      accepted: false,
      message: "unstable",
      identityInferred: false,
      mean,
    };
  }
  const drop = calibratedMassG - mean;
  const dropFraction = calibratedMassG > 0 ? drop / calibratedMassG : 0;
  const accepted = dropFraction + 1e-12 >= rules.r5MinDropFraction;
  return {
    rule: "R5",
    accepted,
    message: accepted ? null : "insufficient drop",
    identityInferred: false,
    dropFraction,
    dropG: drop,
    mean,
    spanMs: span,
  };
}

/**
 * Closing evidence: a product QR at the target bay AND a fresh shelf check.
 * R6: captured AFTER removal and <= 120 s after it, at the target bay.
 * R7: item SKU QR AND bay QR both decode in the same check.
 *     Wrong product or wrong bay in the check is rejected; task stays open.
 * R8: visibleQty >= 2 → verified; 1 → PARTIAL; 0 → not placed.
 */
export function evaluateShelfCheck({ check, removalAt, task, rules }) {
  const result = {
    rule: "R6+R7+R8",
    accepted: false,
    close: false,
    partial: false,
    notPlaced: false,
    message: null,
    r6: null,
    r7: null,
    r8: null,
  };

  const capturedAt = check.capturedAt;
  if (removalAt == null || capturedAt <= removalAt) {
    result.message = MESSAGES.oldImage;
    result.r6 = { accepted: false, reason: "before_removal" };
    return result;
  }
  const delta = capturedAt - removalAt;
  if (delta > rules.r6MaxAfterRemovalMs) {
    result.message = MESSAGES.oldImage;
    result.r6 = { accepted: false, reason: "too_old", deltaMs: delta };
    return result;
  }
  result.r6 = { accepted: true, deltaMs: delta };

  const skuDecoded = check.skuDecoded === true;
  const bayDecoded = check.bayDecoded === true;
  if (!skuDecoded || !bayDecoded) {
    result.message = MESSAGES.unreadable;
    result.r7 = { accepted: false, skuDecoded, bayDecoded };
    return result;
  }
  if (check.sku !== task.sku) {
    result.message = MESSAGES.wrongCase;
    result.r7 = { accepted: false, skuDecoded, bayDecoded, skuMatch: false };
    return result;
  }
  if (check.bayId !== task.targetBay) {
    result.message = MESSAGES.wrongBay;
    result.r7 = { accepted: false, skuDecoded, bayDecoded, bayMatch: false };
    return result;
  }
  result.r7 = { accepted: true, skuDecoded, bayDecoded, skuMatch: true, bayMatch: true };

  const qty = Number(check.visibleQty);
  const target = task.targetQty ?? rules.r8TargetQty;
  if (qty >= target) {
    result.r8 = { accepted: true, qty };
    result.accepted = true;
    result.close = true;
    return result;
  }
  if (qty === rules.r8PartialQty) {
    result.r8 = { accepted: false, qty, partial: true };
    result.partial = true;
    result.message = "PARTIAL";
    return result;
  }
  result.r8 = { accepted: false, qty, notPlaced: true };
  result.notPlaced = true;
  result.message = MESSAGES.notPlaced;
  return result;
}

export function evaluateScaleHealth(unloadedG, tareG, rules) {
  const offset = Math.abs(unloadedG - tareG);
  const accepted = offset <= rules.scaleTareToleranceG;
  return {
    rule: "SCALE",
    accepted,
    offsetG: offset,
    message: accepted ? null : MESSAGES.recalibrate,
    runValid: accepted,
  };
}

export function canCloseTask(shelfEval) {
  return shelfEval != null && shelfEval.close === true;
}
