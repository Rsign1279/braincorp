// Sentinel stress harness helpers. Drives the real engine; does not modify app code.
import { readFileSync } from "node:fs";
import { createClock } from "../../app/lib/clock.mjs";
import { createEngine } from "../../app/lib/engine.mjs";
import { SwitchableCradle } from "../../app/lib/hardware.mjs";
import { createScanInput } from "../../app/lib/scan-input.mjs";

export const baseRules = JSON.parse(readFileSync(new URL("../../config/rules.json", import.meta.url), "utf8"));
export const T0 = Date.UTC(2026, 10, 24, 18, 0, 0);
export const STATES = ["OPEN", "CLAIMED", "LOADED", "AT_BAY", "PLACED", "PARTIAL", "VERIFIED"];
export const SHELF = ["A1", "A2", "A3", "B1", "B2", "B3"];

export function mk({ shelfGuide = false, rules = {}, hardware } = {}) {
  const clock = createClock();
  clock.freeze(T0);
  let si = null;
  const stateChanges = [];
  const e = createEngine({
    rules: { ...baseRules, ...rules, shelfGuide },
    clock,
    hardware: hardware ?? new SwitchableCradle(),
    onTaskStateChange: (next, prev) => {
      stateChanges.push([prev, next]);
      si?.reset();
    },
  });
  si = createScanInput({
    now: () => e.now(),
    scan: (p, m) => e.scan(p, m),
    recordUnknown: (p, m) => e.recordRejectedInput(p, m),
    getState: () => e.getState(),
  });
  return { e, clock, si, stateChanges };
}

export const st = (e) => e.getState().restockTask.status;
export const lastEv = (e, pred = () => true) => e.getState().events.filter(pred).at(-1);
export const evCount = (e) => e.getState().events.length;
export const newEvents = (e, from) => e.getState().events.slice(from);

/** Drive simulated (laptop) path to a state. */
export function simTo(e, target) {
  if (target === "OPEN") return e.getState();
  e.claim();
  if (target === "CLAIMED") return e.getState();
  if (target === "CLAIMED+tote") { e.scan("ST:TOTE:T01"); return e.getState(); }
  if (target === "CLAIMED+case") { e.scan("ST:SKU:DEMO-CEREAL"); return e.getState(); }
  if (target === "CLAIMED+both") { e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); return e.getState(); }
  e.scan("ST:TOTE:T01");
  e.scan("ST:SKU:DEMO-CEREAL");
  e.placeTote("S1", "T01");
  if (target === "LOADED") return e.getState();
  e.scan("ST:BAY:B3");
  if (target === "AT_BAY") return e.getState();
  e.simulateRemoval("S1");
  if (target === "PLACED") return e.getState();
  if (target === "PARTIAL") return e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 1 });
  if (target === "VERIFIED") return e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2 });
  throw new Error("bad target " + target);
}

/** Drive LIVE (serial) path to a state. */
export function liveTo(e, target) {
  e.connectSerial({ fw: "qa-stress" });
  if (target === "OPEN") return e.getState();
  e.claim();
  if (target === "CLAIMED") return e.getState();
  if (target === "CLAIMED+onslot") { e.ingestSerialEvents([{ t: "load", bay: 1, g: 2500 }]); return e.getState(); }
  e.scan("ST:TOTE:T01");
  e.scan("ST:SKU:DEMO-CEREAL");
  e.ingestSerialEvents([{ t: "load", bay: 1, g: 2500 }]);
  if (target === "LOADED") return e.getState();
  e.scan("ST:BAY:B3");
  if (target === "AT_BAY") return e.getState();
  e.ingestSerialEvents([{ t: "unload", bay: 1, g: 0, tote_g: 2500 }]);
  if (target === "PLACED") return e.getState();
  if (target === "PARTIAL") return e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 1 });
  if (target === "VERIFIED") return e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2 });
  throw new Error("bad target " + target);
}

/** Deterministic PRNG (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Recorder {
  constructor() { this.cases = []; }
  check(group, id, desc, cond, { expected, actual, spec } = {}) {
    this.cases.push({ group, id, desc, pass: Boolean(cond), expected, actual, spec });
    return Boolean(cond);
  }
  run(group, id, desc, fn) {
    try {
      const r = fn();
      if (r && typeof r === "object" && "pass" in r) return this.check(group, id, desc, r.pass, r);
      return this.check(group, id, desc, r !== false, {});
    } catch (err) {
      return this.check(group, id, desc, false, { actual: "EXCEPTION: " + (err.stack ?? err) });
    }
  }
}
