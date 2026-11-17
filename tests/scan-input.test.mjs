import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createClock } from "../app/lib/clock.mjs";
import { createEngine } from "../app/lib/engine.mjs";
import { reachLoaded } from "../app/lib/scenarios.mjs";
import {
  createScanDebouncer,
  createScanInput,
  isKnownScanPayload,
  UNKNOWN_CODE,
  DEBOUNCE_MS,
  normalizeScanSource,
} from "../app/lib/scan-input.mjs";

const baseRules = JSON.parse(readFileSync(new URL("../config/rules.json", import.meta.url), "utf8"));

function engine() {
  const clock = createClock();
  clock.freeze(1_700_000_000_000);
  return createEngine({ clock, rules: { ...baseRules } });
}

function lastScan(e) {
  return e.getState().events.filter((ev) => ev.type === "scan").at(-1);
}

test("known StockTrace payloads include tote, sku, bay, and loc labels", () => {
  assert.equal(isKnownScanPayload("ST:TOTE:T01"), true);
  assert.equal(isKnownScanPayload("ST:SKU:DEMO-CEREAL"), true);
  assert.equal(isKnownScanPayload("ST:SKU:DEMO-LOOKALIKE"), true);
  assert.equal(isKnownScanPayload("ST:BAY:A1"), true);
  assert.equal(isKnownScanPayload("ST:LOC:BACKROOM-01"), true);
  assert.equal(isKnownScanPayload("ST:LOC:ENDCAP-01"), true);
  assert.equal(isKnownScanPayload("ST:FOO:BAR"), false);
  assert.equal(isKnownScanPayload("XYZ-123"), false);
  assert.equal(isKnownScanPayload(""), false);
});

test("unknown payloads are logged accepted:false with reason unknown and do not change rules or state", () => {
  const e = engine();
  e.claim();
  const input = createScanInput({
    now: () => e.now(),
    scan: (payload, meta) => e.scan(payload, meta),
    recordUnknown: (payload, meta) => e.recordRejectedInput(payload, meta),
    getState: () => e.getState(),
  });
  const before = e.getState().restockTask.status;
  input.ingest("NOT-A-CODE", "usb");
  assert.equal(e.getState().restockTask.status, before);
  assert.equal(e.getState().message, UNKNOWN_CODE);
  const ev = lastScan(e);
  assert.equal(ev.accepted, false);
  assert.equal(ev.message, UNKNOWN_CODE);
  assert.equal(ev.payload, "NOT-A-CODE");
  assert.equal(ev.source, "usb");
});

test("a known live scan is tagged with its source and uses the engine scan path", () => {
  const e = engine();
  e.claim();
  const input = createScanInput({
    now: () => e.now(),
    scan: (payload, meta) => e.scan(payload, meta),
    recordUnknown: (payload, meta) => e.recordRejectedInput(payload, meta),
    getState: () => e.getState(),
  });
  input.ingest("ST:TOTE:T02", "webcam");
  assert.equal(e.getState().message, "Wrong tote");
  assert.equal(e.getState().restockTask.status, "CLAIMED");
  const ev = lastScan(e);
  assert.equal(ev.accepted, false);
  assert.equal(ev.message, "Wrong tote");
  assert.equal(ev.source, "webcam");
});

test("simulated scans default to source sim and are not debounced", () => {
  const e = engine();
  e.claim();
  const input = createScanInput({
    now: () => e.now(),
    scan: (payload, meta) => e.scan(payload, meta),
    recordUnknown: (payload, meta) => e.recordRejectedInput(payload, meta),
    getState: () => e.getState(),
  });
  input.ingest("ST:TOTE:T01", "sim");
  input.ingest("ST:TOTE:T01", "sim");
  const scans = e.getState().events.filter((ev) => ev.type === "scan" && ev.payload === "ST:TOTE:T01");
  assert.equal(scans.length, 2);
  assert.equal(scans[0].source, "sim");
  assert.equal(scans[1].source, "sim");
  assert.equal(scans[1].message, "duplicate");
});

test("repeat usb or webcam reads of the same code are debounced for 1.5 s", () => {
  let now = 10_000;
  const debouncer = createScanDebouncer({ now: () => now });
  assert.equal(debouncer.shouldAccept("ST:BAY:B3", { source: "webcam" }), true);
  now += 1_499;
  assert.equal(debouncer.shouldAccept("ST:BAY:B3", { source: "webcam" }), false);
  now += 1;
  assert.equal(debouncer.shouldAccept("ST:BAY:B3", { source: "webcam" }), true);
  now += 100;
  assert.equal(debouncer.shouldAccept("ST:TOTE:T01", { source: "usb" }), true, "a different code is accepted immediately");
  assert.equal(debouncer.shouldAccept("ST:TOTE:T01", { source: "sim" }), true);
});

test("R5-1: a webcam read of the same code within 1.5 s of a USB read is not dropped", () => {
  const e = engine();
  e.claim();
  const input = createScanInput({
    now: () => e.now(),
    scan: (payload, meta) => e.scan(payload, meta),
    recordUnknown: (payload, meta) => e.recordRejectedInput(payload, meta),
    getState: () => e.getState(),
  });
  input.ingest("ST:TOTE:T01", "usb");
  const cross = input.ingest("ST:TOTE:T01", "webcam");
  assert.notEqual(cross.skipped, true);
  const scans = e.getState().events.filter((ev) => ev.type === "scan" && ev.payload === "ST:TOTE:T01");
  assert.equal(scans.length, 2);
  assert.equal(scans[0].source, "usb");
  assert.equal(scans[0].accepted, true);
  assert.equal(scans[1].source, "webcam");
  assert.equal(scans[1].accepted, false);
  assert.equal(scans[1].message, "duplicate");

  let now = 20_000;
  const debouncer = createScanDebouncer({ now: () => now });
  assert.equal(debouncer.shouldAccept("ST:TOTE:T01", { source: "usb" }), true);
  now += 100;
  assert.equal(debouncer.shouldAccept("ST:TOTE:T01", { source: "webcam" }), true, "cross-source must not be dropped");
  assert.equal(debouncer.shouldAccept("ST:TOTE:T01", { source: "usb" }), false, "same source still dropped");
  assert.equal(debouncer.shouldAccept("ST:TOTE:T01", { source: "webcam" }), false, "same source still dropped");
});

test("debounce skips do not call the engine or change state", () => {
  const e = engine();
  e.claim();
  const clock = e.clock;
  const input = createScanInput({
    now: () => e.now(),
    scan: (payload, meta) => e.scan(payload, meta),
    recordUnknown: (payload, meta) => e.recordRejectedInput(payload, meta),
    getState: () => e.getState(),
  });
  input.ingest("ST:TOTE:T01", "usb");
  const events = e.getState().events.length;
  const status = e.getState().restockTask.status;
  const again = input.ingest("ST:TOTE:T01", "usb");
  assert.equal(again.skipped, true);
  assert.equal(e.getState().events.length, events);
  assert.equal(e.getState().restockTask.status, status);
  clock.advance(DEBOUNCE_MS);
  const third = input.ingest("ST:TOTE:T01", "usb");
  assert.equal(third.skipped, undefined);
  assert.ok(e.getState().events.length > events);
});

test("normalizeScanSource falls back to sim", () => {
  assert.equal(normalizeScanSource("usb"), "usb");
  assert.equal(normalizeScanSource("webcam"), "webcam");
  assert.equal(normalizeScanSource("serial"), "sim");
  assert.equal(normalizeScanSource(undefined), "sim");
});

test("engine.scan without a source still tags sim and does not change rules", () => {
  const e = engine();
  e.claim();
  e.scan("ST:TOTE:T01");
  assert.equal(lastScan(e).source, "sim");
  assert.equal(e.getState().restockTask.scannedTote, "T01");
});

test("R5-2: an unknown code is logged unknown, changes nothing, and does not clear the guide", () => {
  const e = engine();
  reachLoaded(e);
  assert.equal(e.getState().screenGuide, "B3");
  const status = e.getState().restockTask.status;
  const tote = e.getState().restockTask.scannedTote;
  const input = createScanInput({
    now: () => e.now(),
    scan: (payload, meta) => e.scan(payload, meta),
    recordUnknown: (payload, meta) => e.recordRejectedInput(payload, meta),
    getState: () => e.getState(),
  });
  input.ingest("NOT-A-CODE", "usb");
  const st = e.getState();
  assert.equal(st.screenGuide, "B3");
  assert.equal(st.restockTask.status, status);
  assert.equal(st.restockTask.scannedTote, tote);
  assert.equal(st.message, "unknown");
  const ev = lastScan(e);
  assert.equal(ev.accepted, false);
  assert.equal(ev.message, "unknown");
  assert.equal(ev.payload, "NOT-A-CODE");
  assert.equal(ev.source, "usb");
});

test("R5-3: the repeat filter resets on a task state change including cancel", () => {
  let input;
  const clock = createClock();
  clock.freeze(1_700_000_000_000);
  const e = createEngine({
    clock,
    rules: { ...baseRules },
    onTaskStateChange: () => input?.reset(),
  });
  input = createScanInput({
    now: () => e.now(),
    scan: (payload, meta) => e.scan(payload, meta),
    recordUnknown: (payload, meta) => e.recordRejectedInput(payload, meta),
    getState: () => e.getState(),
  });
  e.claim();
  input.ingest("ST:TOTE:T01", "usb");
  assert.equal(e.getState().restockTask.scannedTote, "T01");
  e.cancelTask();
  assert.equal(e.getState().restockTask.status, "OPEN");
  e.claim();
  const again = input.ingest("ST:TOTE:T01", "usb");
  assert.notEqual(again.skipped, true);
  assert.equal(e.getState().restockTask.status, "CLAIMED");
  assert.equal(e.getState().restockTask.scannedTote, "T01");
  const scans = e.getState().events.filter((ev) => ev.type === "scan" && ev.payload === "ST:TOTE:T01" && ev.source === "usb");
  assert.equal(scans.length, 2);
  assert.equal(scans[1].accepted, true);
});

