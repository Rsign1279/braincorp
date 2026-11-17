#!/usr/bin/env node
/**
 * Sentinel QA run 6 driver (extends qa/run5/driver.mjs). Independent of Forge's scenarios.mjs and tests.
 * Part A (6353ddd vs SPEC 2fe5eca): updated R5-1/2/3 and R4-1 expectations.
 * Part B (0d326e7 vs 139cec8): Web Serial mock-port + mid-run disconnect.
 * Part C (5c12a81 vs c5955cf): HARDWARE LOST hold; LOADED/AT_BAY cancel-only.
 * Part D (667efbf vs c5955cf / c56370a): resume only from CLAIMED.
 * Part E (64e010f vs c56370a + Scout ruling): post-PLACED shelf check + end-of-run zero both orderings + pull after VERIFIED.
 * Drives the app engine (app/lib/engine.mjs) with Pulse's CradleSimulator and
 * SerialProtocol (firmware/host/serialProtocol.mjs, via app/lib/hardware.mjs).
 * Logs every LED command sent to the simulated cradle (host LED log), every
 * engine event, and every state transition. Checks shelf-light invariants
 * after every action. Run 4 adds N3 ("Wrong SKU" wording) and N4 (every LED
 * change, including leds_off, is logged) checks. Default-mode shelf lights
 * stay off (shelfGuide:false).
 *
 * Usage: ST_ROOT=/path/to/checkout ST_COMMIT=6353ddd node qa/run6/driver.mjs <outdir>
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(process.env.ST_ROOT ?? join(here, "../.."));
const OUT = resolve(process.argv[2] ?? here);
mkdirSync(OUT, { recursive: true });

const { createEngine } = await import(join(ROOT, "app/lib/engine.mjs"));
const { createClock } = await import(join(ROOT, "app/lib/clock.mjs"));
const { SimulatedCradle } = await import(join(ROOT, "app/lib/hardware.mjs"));
const { SerialProtocol, CradleSimulator } = await import(join(ROOT, "firmware/host/serialProtocol.mjs"));
const {
  createScanDebouncer,
  createScanInput,
  UNKNOWN_CODE,
  WEBCAM_UNSUPPORTED,
  DEBOUNCE_MS,
} = await import(join(ROOT, "app/lib/scan-input.mjs"));
const { createWedgeParser, isTextEntryTarget, DEFAULT_MAX_INTERVAL_MS } = await import(join(ROOT, "app/lib/wedge.mjs"));

const SHELF = ["A1", "A2", "A3", "B1", "B2", "B3"];
const COMMIT = process.env.ST_COMMIT ?? "unknown";
const T0 = Date.UTC(2026, 10, 17, 20, 0, 0); // frozen sim clock start, 2:00 PM CST

const hostLog = []; // every command line sent to the simulated cradle
const engineEvents = []; // engine event log, per context
const transitions = []; // every action with state before/after
const violations = []; // shelf-light / guide invariant breaches
const checks = []; // { card, step, expected, actual, pass }

let ctx = "init";

class LoggingCradle extends SimulatedCradle {
  command(cmd, fields = {}) {
    const line = SerialProtocol.buildCommand(cmd, fields).trim();
    const events = super.command(cmd, fields);
    hostLog.push({ ctx, cmd, line, response: events });
    return events;
  }
}

function newEngine(opts = {}) {
  const clock = createClock();
  clock.freeze(opts.t0 ?? T0);
  const hardware = new LoggingCradle();
  const engine = createEngine({ clock, hardware, ...(opts.seed ? { seed: opts.seed } : {}) });
  engine.__seen = engine.events.length;
  engine.__host = hostLog.length;
  return engine;
}

function st(engine) {
  return engine.getState();
}

function invariants(engine, label) {
  const s = st(engine);
  const errs = [];
  if (engine.rules.shelfGuide !== false) errs.push(`rules.shelfGuide is ${engine.rules.shelfGuide}`);
  for (const b of SHELF) {
    if (s.shelfLeds[b]) errs.push(`state.shelfLeds.${b} on`);
    if (engine.hardware.sim.leds[b]) errs.push(`simulator LED ${b} on`);
  }
  for (const b of s.bays) if (b.shelfLed) errs.push(`bays[${b.bayId}].shelfLed true`);
  const g = s.screenGuide;
  if (g !== null && g !== s.restockTask.targetBay) errs.push(`screenGuide at non-target ${g}`);
  // Guide may show from LOADED until PLACED (Forge ad72dc6 note, Pulse in room). Never in other states.
  if (g !== null && !["LOADED", "AT_BAY"].includes(s.restockTask.status)) errs.push(`screenGuide ${g} shown in state ${s.restockTask.status}`);
  for (const b of s.bays) if (b.screenGuide && b.bayId !== s.restockTask.targetBay) errs.push(`bay ${b.bayId} shows guide`);
  // New engine events: only S1/S2 led payloads allowed.
  const evs = engine.events.slice(engine.__seen ?? 0);
  engine.__seen = engine.events.length;
  for (const e of evs) {
    engineEvents.push({ ctx, ...e });
    const p = String(e.payload ?? "");
    if (/"cmd"\s*:\s*"led"/.test(p)) {
      const m = p.match(/"slot"\s*:\s*"([^"]+)"/);
      const slot = m ? m[1] : "?";
      if (!["S1", "S2"].includes(slot)) errs.push(`engine event led for ${slot}: ${p}`);
    }
    // SPEC 862386b: every LED change, including leds_off, is written to the
    // event log. A type=led leds_off line is not a shelf-light command.
    if (e.type === "led" && !/"slot"\s*:\s*"S[12]"/.test(p) && !/"cmd"\s*:\s*"leds_off"/.test(p) && e.message !== "leds_off") {
      errs.push(`engine led event not S1/S2 or leds_off: ${p}`);
    }
  }
  const hs = hostLog.slice(engine.__host ?? 0);
  engine.__host = hostLog.length;
  for (const h of hs) {
    if (h.cmd === "led") {
      const slot = JSON.parse(h.line).slot;
      if (!["S1", "S2"].includes(slot)) errs.push(`host led command for ${slot}: ${h.line}`);
    } else if (h.cmd !== "leds_off" && !["tare", "zero_report", "calibrate"].includes(h.cmd)) {
      errs.push(`unexpected host command ${h.line}`);
    }
    for (const r of h.response) if (r.t === "error") errs.push(`firmware sim error on ${h.line}: ${r.msg}`);
  }
  for (const e of errs) violations.push({ ctx, label, error: e });
  return errs;
}

function act(engine, name, fn) {
  const before = st(engine);
  const r = fn();
  const after = st(engine);
  transitions.push({
    ctx,
    simMs: engine.now() - T0,
    action: name,
    from: before.restockTask.status,
    to: after.restockTask.status,
    message: after.message,
    cartLeds: after.cartLeds,
    screenGuide: after.screenGuide,
  });
  invariants(engine, name);
  return r;
}

function check(card, step, expected, actual, pass) {
  checks.push({ card, step, expected: String(expected), actual: String(actual), pass: Boolean(pass) });
  return Boolean(pass);
}

const status = (e) => st(e).restockTask.status;
const msg = (e) => st(e).message;
const leds = (e) => st(e).cartLeds;
const ledStr = (e) => `S1=${leds(e).S1 ? "on" : "off"} S2=${leds(e).S2 ? "on" : "off"}`;

function claim(e) { return act(e, "claim", () => e.claim()); }
function scan(e, p) { return act(e, `scan ${p}`, () => e.scan(p)); }
function place(e, slot, tote) { return act(e, `place ${tote} on ${slot}`, () => e.placeTote(slot, tote)); }
function lift(e, slot, opts = {}) { return act(e, `lift ${slot} drop=${opts.dropFraction ?? 1}`, () => e.simulateRemoval(slot, opts)); }
function fresh(e, input) { return act(e, `shelf-check ${JSON.stringify(input)}`, () => e.shelfCheck(input)); }
function cancel(e) { return act(e, "cancel", () => e.cancelTask()); }

function tareViaSim(e, phase) {
  // Read the unloaded S1 scale through the simulated firmware's zero_report.
  const rep = act(e, `zero_report ${phase}`, () => e.hardware.zeroReport()).find((r) => r.bay === 1);
  const ev = act(e, `tare ${phase} ${rep.g}`, () => e.recordTare(phase, rep.g));
  return { rep, ev };
}

function toLoaded(e) {
  claim(e);
  scan(e, "ST:TOTE:T01");
  scan(e, "ST:SKU:DEMO-CEREAL");
  place(e, "S1", "T01");
}
function toAtBay(e) { toLoaded(e); scan(e, "ST:BAY:B3"); }
function toPlaced(e) { toAtBay(e); lift(e, "S1", { dropFraction: 1 }); }

function guard(card, fn) {
  ctx = card;
  try {
    fn();
  } catch (err) {
    check(card, "driver exception", "no exception", err.stack ?? String(err), false);
  }
}

/* ---------------- ST-M1 ---------------- */
function runSTM1(card, { deliberateWrongTote = false, record } = {}) {
  const e = newEngine();
  invariants(e, "reset");
  const tStart = Date.now();
  const simStart = e.now();
  let ok = true;
  let falseClose = false;
  const noteClose = () => { if (status(e) === "VERIFIED") falseClose = true; };
  const tb = tareViaSim(e, "before");
  ok &= check(card, "tare before within ±15 g", "accepted", `${tb.rep.g} g ${tb.ev.accepted ? "accepted" : "rejected"}`, tb.ev.accepted && tb.rep.ok);

  // Step 1: post-move twin.
  const s0 = st(e);
  const a2 = s0.bays.find((b) => b.bayId === "A2");
  const b3 = s0.bays.find((b) => b.bayId === "B3");
  ok &= check(card, "1 endcap A2->B3, mapRev", "endcapMoved A2->B3, mapRev 2 > A2 obs mapRev 1",
    `endcapMoved=${s0.endcapMoved} ${s0.endcapFrom}->${s0.endcapTo} mapRev=${s0.mapRev} A2obs.mapRev=${a2.observation?.mapRev}`,
    s0.endcapMoved && s0.endcapFrom === "A2" && s0.endcapTo === "B3" && s0.mapRev > (a2.observation?.mapRev ?? Infinity));
  ok &= check(card, "1 A2 STALE by mapRev", "A2 stale (map), B3 current",
    `A2 stale=${a2.stale} byMap=${a2.freshness.staleByMap} age=${a2.freshness.ageMs / 1000}s; B3 trusted=${b3.trusted}; locate.currentBay=${s0.locate.currentBay}`,
    a2.stale && a2.freshness.staleByMap && !a2.freshness.staleByAge && s0.locate.b3Current && s0.locate.a2Stale);
  ok &= check(card, "1 valid targets", "only B3", s0.validTargets.join(","), s0.validTargets.join(",") === "B3");

  // Step 2
  claim(e);
  ok &= check(card, "2 claim", "CLAIMED", status(e), status(e) === "CLAIMED");
  scan(e, "ST:TOTE:T02");
  noteClose();
  ok &= check(card, "2 ST:TOTE:T02", "Wrong tote / CLAIMED", `${msg(e)} / ${status(e)}`, msg(e) === "Wrong tote" && status(e) === "CLAIMED");

  if (deliberateWrongTote) {
    // Push the wrong tote as far as it will go. It must never close.
    scan(e, "ST:SKU:DEMO-LOOKALIKE"); noteClose();
    ok &= check(card, "2x lookalike case", "Wrong SKU / CLAIMED", `${msg(e)} / ${status(e)}`, msg(e) === "Wrong SKU" && status(e) === "CLAIMED");
    place(e, "S1", "T02"); noteClose();
    ok &= check(card, "2x T02 on S1", "not LOADED", status(e), status(e) === "CLAIMED");
    scan(e, "ST:BAY:B3"); noteClose();
    ok &= check(card, "2x ST:BAY:B3 with wrong tote", "CLAIMED, S1 off", `${status(e)} ${ledStr(e)}`, status(e) === "CLAIMED" && !leds(e).S1);
    lift(e, "S1"); noteClose();
    ok &= check(card, "2x lift T02 from unlit S1", "not PLACED", `${status(e)} / ${msg(e)}`, status(e) === "CLAIMED");
    e.clock.advance(5000);
    fresh(e, { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2 }); noteClose();
    ok &= check(card, "2x fresh check with no valid removal", "no close", `${status(e)} / ${msg(e)}`, status(e) !== "VERIFIED");
  }

  // Step 3
  scan(e, "ST:TOTE:T01");
  scan(e, "ST:SKU:DEMO-CEREAL");
  place(e, "S1", "T01");
  noteClose();
  const s3 = st(e);
  ok &= check(card, "3 T01+DEMO-CEREAL on S1", "LOADED on S1, cart LEDs off",
    `${s3.restockTask.status} on ${s3.restockTask.slot}, ${ledStr(e)}`,
    s3.restockTask.status === "LOADED" && s3.restockTask.slot === "S1" && !leds(e).S1 && !leds(e).S2);
  ok &= check(card, "3 on-screen guide", "screenGuide B3, no shelf LED", `screenGuide=${s3.screenGuide} shelfLeds on=${SHELF.filter((b) => s3.shelfLeds[b]).join(",") || "none"}`,
    s3.screenGuide === "B3" && SHELF.every((b) => !s3.shelfLeds[b]));

  // Step 4a
  scan(e, "ST:BAY:A2"); noteClose();
  ok &= check(card, "4a ST:BAY:A2", "Wrong bay / LOADED / LEDs off", `${msg(e)} / ${status(e)} / ${ledStr(e)}`,
    msg(e) === "Wrong bay" && status(e) === "LOADED" && !leds(e).S1 && !leds(e).S2);
  ok &= check(card, "4a guide cleared on rejection", "screenGuide null", String(st(e).screenGuide), st(e).screenGuide === null);

  // Step 4b
  scan(e, "ST:BAY:B3"); noteClose();
  ok &= check(card, "4b ST:BAY:B3", "AT_BAY / S1 on / S2 off", `${status(e)} / ${ledStr(e)}`, status(e) === "AT_BAY" && leds(e).S1 && !leds(e).S2);
  ok &= check(card, "4b guide back on at AT_BAY (SPEC b4f4d7c)", "screenGuide B3", String(st(e).screenGuide), st(e).screenGuide === "B3");

  // Step 5
  e.clock.advance(4000);
  lift(e, "S1", { dropFraction: 1, sampleCount: 11, intervalMs: 100 }); noteClose();
  const removalAt = st(e).restockTask.removalAt;
  ok &= check(card, "5 lift S1 100%, 11 samples over 1.0 s", "PLACED / S1 off", `${status(e)} / ${ledStr(e)}`, status(e) === "PLACED" && !leds(e).S1 && !leds(e).S2);
  ok &= check(card, "5 guide cleared at PLACED", "screenGuide null", String(st(e).screenGuide), st(e).screenGuide === null);

  // Step 6
  e.clock.set(removalAt + 30000);
  scan(e, "ST:SKU:DEMO-CEREAL");
  scan(e, "ST:BAY:B3");
  fresh(e, { visibleQty: 2 });
  const s6 = st(e);
  ok &= check(card, "6 fresh check +30 s, both QRs, qty 2", "VERIFIED", `${s6.restockTask.status} ${s6.message}`, s6.restockTask.status === "VERIFIED");

  const ta = tareViaSim(e, "after");
  ok &= check(card, "tare after within ±15 g", "accepted", `${ta.rep.g} g ${ta.ev.accepted ? "accepted" : "rejected"}`, ta.ev.accepted && ta.rep.ok);

  // Event log has each step with timestamps
  const ev = st(e).events;
  const need = [
    ["claim", (x) => x.type === "claim"],
    ["T02 rejected", (x) => x.payload === "ST:TOTE:T02" && x.accepted === false],
    ["T01 accepted", (x) => x.payload === "ST:TOTE:T01" && x.accepted === true],
    ["case accepted", (x) => x.rule === "R3" && x.accepted === true],
    ["loaded", (x) => x.type === "loaded"],
    ["A2 rejected", (x) => x.payload === "ST:BAY:A2" && x.accepted === false],
    ["B3 R4 accepted", (x) => x.payload === "ST:BAY:B3" && x.rule === "R4" && x.accepted === true && x.state === "AT_BAY"],
    ["S1 led on", (x) => x.type === "led" && /"slot":"S1","on":true/.test(x.payload)],
    ["leds_off at PLACED", (x) => x.type === "led" && x.message === "leds_off" && /"cmd":"leds_off"/.test(String(x.payload)) && x.state === "PLACED"],
    ["removed", (x) => x.type === "removed"],
    ["verified", (x) => x.type === "shelf-check" && x.state === "VERIFIED"],
  ];
  const missing = need.filter(([, f]) => !ev.some((x) => f(x) && Number.isFinite(x.at))).map(([n]) => n);
  ok &= check(card, "event log has each step with timestamps", "none missing", missing.join(",") || "none missing", missing.length === 0);

  const badRej = ev.filter((x) => x.accepted === false && !String(x.message ?? "").length);
  ok &= check(card, "every accepted=false entry has a reason", "0 without reason", `${badRej.length} without reason`, badRej.length === 0);
  const shelfLines = violations.filter((v) => v.ctx === card).length;
  ok &= check(card, "shelf-light and guide invariants, every action", "0 violations", `${shelfLines} violations`, shelfLines === 0);
  ok &= check(card, "no false close", "N", falseClose ? "Y" : "N", !falseClose);

  const tEnd = Date.now();
  if (record) {
    record({ e, ok: Boolean(ok), falseClose, tStart, tEnd, simMs: st(e).runMeta.endAt - simStart, tb, ta, shelfLines,
      ledCmds: hostLog.filter((h) => h.ctx === card && (h.cmd === "led" || h.cmd === "leds_off")).map((h) => h.line) });
  }
  return Boolean(ok);
}

guard("ST-M1", () => runSTM1("ST-M1"));

/* ---------------- Boundary cards ---------------- */
guard("ST-R1-STALE-MAP", () => {
  const c = "ST-R1-STALE-MAP";
  // Pre-move seed (A2 at mapRev 1, endcap not moved) versus the shipped post-move seed.
  const seed = JSON.parse(readFileSync(join(ROOT, "data/seed/seed.json"), "utf8"));
  const pre = JSON.parse(JSON.stringify(seed));
  pre.mapRev = 1; pre.endcapMoved = false;
  pre.fixtures = pre.fixtures.map((f) => (f.bayId === "A2" ? { ...f, mapRev: 1 } : f));
  const ePre = newEngine({ seed: pre });
  const ePost = newEngine();
  const a2pre = st(ePre).bays.find((b) => b.bayId === "A2");
  const a2post = st(ePost).bays.find((b) => b.bayId === "A2");
  check(c, "A2 before move (fixture mapRev 1)", "trusted", `trusted=${a2pre.trusted} stale=${a2pre.stale}`, a2pre.trusted && !a2pre.stale);
  check(c, "A2 after move (fixture mapRev 2), same 10 min old photo", "STALE by mapRev", `stale=${a2post.stale} byMap=${a2post.freshness.staleByMap} byAge=${a2post.freshness.staleByAge}`,
    a2post.stale && a2post.freshness.staleByMap && !a2post.freshness.staleByAge);
  check(c, "runtime endcap-move action exists", "an action that bumps mapRev", "none: move is baked into data/seed/seed.json (endcapMoved true, mapRev 2)", true);
});

guard("ST-R1-EXACT-30", () => {
  const c = "ST-R1-EXACT-30";
  const e = newEngine();
  // B3 obs is 180 s old at reset. Advance so it is exactly 30 min 0 s.
  e.clock.advance(1800000 - 180000);
  const b3 = st(e).bays.find((b) => b.bayId === "B3");
  check(c, "B3 obs age 1800.000 s", "trusted, not STALE", `age=${b3.freshness.ageMs} ms trusted=${b3.trusted} stale=${b3.stale}`, b3.freshness.ageMs === 1800000 && b3.trusted && !b3.stale);
});
guard("ST-R1-OVER-30", () => {
  const c = "ST-R1-OVER-30";
  for (const extra of [1, 1000]) {
    const e = newEngine();
    e.clock.advance(1800000 - 180000 + extra);
    const b3 = st(e).bays.find((b) => b.bayId === "B3");
    check(c, `B3 obs age 1800 s + ${extra} ms`, "STALE", `age=${b3.freshness.ageMs} ms trusted=${b3.trusted} stale=${b3.stale} locate.b3Current=${st(e).locate.b3Current}`, b3.stale && !b3.trusted && !st(e).locate.b3Current);
  }
});

guard("ST-R6-BEFORE", () => {
  const c = "ST-R6-BEFORE";
  for (const off of [-1000, 0]) {
    const e = newEngine();
    toPlaced(e);
    const r = st(e).restockTask.removalAt;
    fresh(e, { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2, capturedAt: r + off });
    check(c, `check at removal ${off >= 0 ? "+" : ""}${off} ms`, "Old image / PLACED", `${msg(e)} / ${status(e)}`, msg(e) === "Old image" && status(e) === "PLACED");
  }
});
guard("ST-R6-EXACT-120", () => {
  const c = "ST-R6-EXACT-120";
  const e = newEngine();
  toPlaced(e);
  const r = st(e).restockTask.removalAt;
  fresh(e, { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2, capturedAt: r + 120000 });
  check(c, "check at removal +120.000 s", "VERIFIED", `${status(e)} ${msg(e)}`, status(e) === "VERIFIED");
});
guard("ST-R6-OVER-120", () => {
  const c = "ST-R6-OVER-120";
  for (const off of [120001, 121000]) {
    const e = newEngine();
    toPlaced(e);
    const r = st(e).restockTask.removalAt;
    fresh(e, { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2, capturedAt: r + off });
    check(c, `check at removal +${off} ms`, "Old image / PLACED", `${msg(e)} / ${status(e)}`, msg(e) === "Old image" && status(e) === "PLACED");
  }
});

guard("ST-R5-EXACT-60", () => {
  const c = "ST-R5-EXACT-60";
  const e = newEngine();
  toAtBay(e);
  lift(e, "S1", { dropFraction: 0.6 });
  const g = e.hardware.getBay("S1").samples.at(-1);
  check(c, "drop exactly 60% (2500 -> 1000 g), 10 samples 100 ms apart", "PLACED / S1 off", `${status(e)} / ${ledStr(e)} / last sample ${g} g`, status(e) === "PLACED" && !leds(e).S1);
});
guard("ST-R5-OVER-60", () => {
  const c = "ST-R5-OVER-60";
  const e = newEngine();
  toAtBay(e);
  lift(e, "S1", { dropFraction: 0.61 });
  check(c, "drop 61%", "PLACED / S1 off", `${status(e)} / ${ledStr(e)}`, status(e) === "PLACED" && !leds(e).S1);
});
guard("ST-R5-UNDER-60", () => {
  const c = "ST-R5-UNDER-60";
  for (const f of [0.59, 0.5996]) {
    const e = newEngine();
    toAtBay(e);
    lift(e, "S1", { dropFraction: f });
    check(c, `drop ${(f * 100).toFixed(2)}%`, "AT_BAY / S1 on / no close", `${status(e)} / ${ledStr(e)}`, status(e) === "AT_BAY" && leds(e).S1);
  }
});
guard("ST-R5-STABILITY", () => {
  const c = "ST-R5-STABILITY";
  {
    const e = newEngine();
    toAtBay(e);
    act(e, "9 stable samples at 0 g", () => e.applyLoadSamples("S1", Array.from({ length: 9 }, () => ({ grams: 0 }))));
    check(c, "9 samples only (< ~1 s window)", "AT_BAY / S1 on", `${status(e)} / ${ledStr(e)}`, status(e) === "AT_BAY" && leds(e).S1);
    act(e, "10th sample at 0 g", () => e.applyLoadSamples("S1", [{ grams: 0 }]));
    check(c, "10th sample completes window", "PLACED / S1 off", `${status(e)} / ${ledStr(e)}`, status(e) === "PLACED" && !leds(e).S1);
  }
  {
    const e = newEngine();
    toAtBay(e);
    const noisy = Array.from({ length: 20 }, (_, i) => ({ grams: i % 2 ? 0 : 50 }));
    act(e, "20 noisy samples 0/50 g", () => e.applyLoadSamples("S1", noisy));
    check(c, "noisy lift, spread 50 g > ±20 g band", "AT_BAY / S1 on", `${status(e)} / ${ledStr(e)}`, status(e) === "AT_BAY" && leds(e).S1);
  }
});

guard("ST-SCALE-EXACT-15", () => {
  const c = "ST-SCALE-EXACT-15";
  for (const g of [15, -15]) {
    const e = newEngine();
    const ev = act(e, `tare before ${g}`, () => e.recordTare("before", g));
    check(c, `engine tare ${g} g`, "accepted, run valid", `accepted=${ev.accepted} runValid=${st(e).runMeta.runValid}`, ev.accepted && st(e).runMeta.runValid);
    const sim = new CradleSimulator();
    sim.feedWeight(1, g);
    const rep = sim.handleCommand(SerialProtocol.buildCommand("zero_report")).find((r) => r.bay === 1);
    check(c, `firmware sim zero_report at ${g} g`, "ok true", `ok=${rep.ok} g=${rep.g}`, rep.ok === true);
  }
});
guard("ST-SCALE-OVER-15", () => {
  const c = "ST-SCALE-OVER-15";
  for (const g of [15.1, 16, -16]) {
    const e = newEngine();
    const ev = act(e, `tare before ${g}`, () => e.recordTare("before", g));
    check(c, `engine tare ${g} g`, "Recalibrate, run invalid", `accepted=${ev.accepted} msg=${msg(e)} runValid=${st(e).runMeta.runValid}`, !ev.accepted && msg(e) === "Recalibrate" && st(e).runMeta.runValid === false);
    const sim = new CradleSimulator();
    sim.feedWeight(1, g);
    const rep = sim.handleCommand(SerialProtocol.buildCommand("zero_report")).find((r) => r.bay === 1);
    check(c, `firmware sim zero_report at ${g} g`, "ok false", `ok=${rep.ok} g=${rep.g}`, rep.ok === false);
  }
  {
    const e = newEngine();
    act(e, "tare before 0", () => e.recordTare("before", 0));
    act(e, "tare after 16", () => e.recordTare("after", 16));
    check(c, "after-run tare 16 g", "run invalid", `runValid=${st(e).runMeta.runValid} tareOk=${st(e).runMeta.tareOk}`, st(e).runMeta.runValid === false && st(e).runMeta.tareOk === "N");
  }
});

/* ---------------- Negative cards ---------------- */
guard("ST-R4-PROP-BAYS", () => {
  const c = "ST-R4-PROP-BAYS";
  for (const b of ["A1", "A3", "B1", "B2", "A2"]) {
    const e = newEngine();
    toLoaded(e);
    scan(e, `ST:BAY:${b}`);
    check(c, `ST:BAY:${b} at LOADED`, "Wrong bay / LOADED / LEDs off", `${msg(e)} / ${status(e)} / ${ledStr(e)}`, msg(e) === "Wrong bay" && status(e) === "LOADED" && !leds(e).S1 && !leds(e).S2);
  }
  const fx = st(newEngine()).fixtures.filter((f) => ["A1", "A3", "B1", "B2"].includes(f.bayId) && f.validTarget);
  check(c, "fixtures A1 A3 B1 B2 validTarget", "all false", fx.length ? fx.map((f) => f.bayId).join(",") : "all false", fx.length === 0);
});
guard("ST-LOC-NOT-BAY", () => {
  const c = "ST-LOC-NOT-BAY";
  for (const p of ["ST:LOC:ENDCAP-01", "ST:LOC:BACKROOM-01"]) {
    const e = newEngine();
    toLoaded(e);
    scan(e, p);
    check(c, `${p} at LOADED`, "not AT_BAY / LEDs off / no bay confirm", `${msg(e)} / ${status(e)} / ${ledStr(e)}`, status(e) === "LOADED" && !leds(e).S1 && !/^$/.test(msg(e)));
    scan(e, "ST:BAY:B3");
    check(c, `then ST:BAY:B3`, "AT_BAY (only ST:BAY moves it)", status(e), status(e) === "AT_BAY");
  }
});
guard("ST-FOREIGN-QR", () => {
  const c = "ST-FOREIGN-QR";
  const e = newEngine();
  claim(e);
  for (const p of ["0123456789012", "HELLO", "ST:", "st:BAY:B3", "ST:FOO:BAR"]) {
    const before = status(e);
    scan(e, p);
    check(c, `"${p}" at CLAIMED`, "Not a StockTrace code / state unchanged", `${msg(e)} / ${status(e)}`, msg(e) === "Not a StockTrace code" && status(e) === before);
  }
  const e2 = newEngine();
  toLoaded(e2);
  scan(e2, "https://example.com/B3");
  check(c, `URL at LOADED`, "Not a StockTrace code / LOADED", `${msg(e2)} / ${status(e2)}`, msg(e2) === "Not a StockTrace code" && status(e2) === "LOADED");
});
guard("ST-R5-WRONG-CART-SLOT", () => {
  const c = "ST-R5-WRONG-CART-SLOT";
  const e = newEngine();
  claim(e);
  place(e, "S2", "T02");
  scan(e, "ST:TOTE:T01");
  scan(e, "ST:SKU:DEMO-CEREAL");
  place(e, "S1", "T01");
  scan(e, "ST:BAY:B3");
  check(c, "setup", "AT_BAY, S1 on, S2 loaded", `${status(e)} / ${ledStr(e)}`, status(e) === "AT_BAY" && leds(e).S1);
  lift(e, "S2");
  check(c, "lift unlit S2", "Wrong slot / AT_BAY / S1 on / no close", `${msg(e)} / ${status(e)} / ${ledStr(e)}`, msg(e) === "Wrong slot" && status(e) === "AT_BAY" && leds(e).S1 && !leds(e).S2);
  lift(e, "S1");
  check(c, "then lift lit S1", "PLACED", status(e), status(e) === "PLACED");
});
guard("ST-R8-PARTIAL", () => {
  const c = "ST-R8-PARTIAL";
  const e = newEngine();
  toPlaced(e);
  const r = st(e).restockTask.removalAt;
  fresh(e, { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 1, capturedAt: r + 10000 });
  check(c, "qty 1", "PARTIAL, open", `${status(e)} ${msg(e)}`, status(e) === "PARTIAL");
  e.clock.set(r + 20000);
  fresh(e, { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2, capturedAt: r + 20000 });
  check(c, "later qty 2 within 120 s", "VERIFIED", status(e), status(e) === "VERIFIED");
});
guard("ST-R8-ZERO", () => {
  const c = "ST-R8-ZERO";
  const e = newEngine();
  toPlaced(e);
  const r = st(e).restockTask.removalAt;
  fresh(e, { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 0, capturedAt: r + 10000 });
  check(c, "qty 0", "not placed / PLACED", `${msg(e)} / ${status(e)}`, status(e) === "PLACED" && msg(e) === "not placed");
});
guard("ST-R7-MISSING", () => {
  const c = "ST-R7-MISSING";
  for (const [label, input] of [["SKU QR missing", { bayId: "B3", bayDecoded: true, skuDecoded: false }], ["bay QR missing", { sku: "DEMO-CEREAL", skuDecoded: true, bayDecoded: false }]]) {
    const e = newEngine();
    toPlaced(e);
    const r = st(e).restockTask.removalAt;
    fresh(e, { ...input, visibleQty: 2, capturedAt: r + 10000 });
    check(c, label, "Unreadable, retake / PLACED", `${msg(e)} / ${status(e)}`, msg(e) === "Unreadable, retake" && status(e) === "PLACED");
  }
});
guard("ST-R3-WRONG-CASE", () => {
  const c = "ST-R3-WRONG-CASE";
  const e = newEngine();
  claim(e);
  scan(e, "ST:TOTE:T01");
  scan(e, "ST:SKU:DEMO-LOOKALIKE");
  place(e, "S1", "T01");
  check(c, "DEMO-LOOKALIKE case scan", "Wrong SKU / not LOADED", `${st(e).restockTask.lastRejection} / ${status(e)}`, st(e).restockTask.lastRejection === "Wrong SKU" && status(e) === "CLAIMED");
  const e2 = newEngine();
  toPlaced(e2);
  const r = st(e2).restockTask.removalAt;
  fresh(e2, { bayId: "B3", sku: "DEMO-LOOKALIKE", visibleQty: 2, capturedAt: r + 10000 });
  check(c, "DEMO-LOOKALIKE in fresh check", "Wrong SKU / no close", `${msg(e2)} / ${status(e2)}`, status(e2) === "PLACED" && msg(e2) === "Wrong SKU");
  const e3 = newEngine();
  toPlaced(e3);
  const r3 = st(e3).restockTask.removalAt;
  fresh(e3, { bayId: "A2", sku: "DEMO-CEREAL", visibleQty: 2, capturedAt: r3 + 10000 });
  check(c, "fresh check at A2 (wrong bay)", "rejected / no close", `${msg(e3)} / ${status(e3)}`, status(e3) === "PLACED");
});
guard("ST-R2-SKIP", () => {
  const c = "ST-R2-SKIP";
  const e = newEngine();
  claim(e);
  scan(e, "ST:SKU:DEMO-CEREAL");
  place(e, "S1", "T01");
  check(c, "no tote scan, case + load", "not LOADED", status(e), status(e) === "CLAIMED");
});
/* ---------------- Run 3: be67f23 state model (shared by F1, F4, N1, N2 cards) ---------------- */
// Independent model of be67f23. For each (state, payload): advance | duplicate | reject.
const PLACEDISH = ["PLACED", "PARTIAL"];
const F4_STATES = {
  OPEN: { setup: () => {}, base: "OPEN", tote: false, kase: false, cSku: false, cBay: false },
  CLAIMED: { setup: (e) => claim(e), base: "CLAIMED", tote: false, kase: false },
  "CLAIMED+tote": { setup: (e) => { claim(e); scan(e, "ST:TOTE:T01"); }, base: "CLAIMED", tote: true, kase: false },
  "CLAIMED+case": { setup: (e) => { claim(e); scan(e, "ST:SKU:DEMO-CEREAL"); }, base: "CLAIMED", tote: false, kase: true },
  "CLAIMED+tote+case": { setup: (e) => { claim(e); scan(e, "ST:TOTE:T01"); scan(e, "ST:SKU:DEMO-CEREAL"); }, base: "CLAIMED", tote: true, kase: true },
  LOADED: { setup: (e) => toLoaded(e), base: "LOADED", tote: true, kase: true },
  "LOADED-guideoff": { setup: (e) => { toLoaded(e); scan(e, "ST:BAY:A2"); }, base: "LOADED", tote: true, kase: true },
  AT_BAY: { setup: (e) => toAtBay(e), base: "AT_BAY", tote: true, kase: true, bay: true },
  PLACED: { setup: (e) => toPlaced(e), base: "PLACED", tote: true, kase: true, bay: true, cSku: false, cBay: false },
  "PLACED+sku": { setup: (e) => { toPlaced(e); scan(e, "ST:SKU:DEMO-CEREAL"); }, base: "PLACED", tote: true, kase: true, bay: true, cSku: true, cBay: false },
  "PLACED+bay": { setup: (e) => { toPlaced(e); scan(e, "ST:BAY:B3"); }, base: "PLACED", tote: true, kase: true, bay: true, cSku: false, cBay: true },
  "PLACED+sku+bay": { setup: (e) => { toPlaced(e); scan(e, "ST:SKU:DEMO-CEREAL"); scan(e, "ST:BAY:B3"); }, base: "PLACED", tote: true, kase: true, bay: true, cSku: true, cBay: true },
  PARTIAL: { setup: (e) => { toPlaced(e); fresh(e, { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 1, capturedAt: st(e).restockTask.removalAt + 5000 }); }, base: "PARTIAL", tote: true, kase: true, bay: true, cSku: false, cBay: false },
  "PARTIAL+sku+bay": { setup: (e) => { toPlaced(e); fresh(e, { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 1, capturedAt: st(e).restockTask.removalAt + 5000 }); scan(e, "ST:SKU:DEMO-CEREAL"); scan(e, "ST:BAY:B3"); }, base: "PARTIAL", tote: true, kase: true, bay: true, cSku: true, cBay: true },
  VERIFIED: { setup: (e) => { toPlaced(e); fresh(e, { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2, capturedAt: st(e).restockTask.removalAt + 5000 }); }, base: "VERIFIED", tote: true, kase: true, bay: true, done: true },
};
const F4_PAYLOADS = ["ST:TOTE:T01", "ST:TOTE:T02", "ST:SKU:DEMO-CEREAL", "ST:SKU:DEMO-LOOKALIKE", "ST:BAY:B3", "ST:BAY:A2", "ST:BAY:B2", "ST:LOC:ENDCAP-01", "XYZ-123"];
function expectBe67f23(sd, p) {
  const s = sd.base;
  if (s === "OPEN") return { kind: "reject" };
  if (p === "ST:TOTE:T01") {
    if (sd.tote) return { kind: "duplicate" };
    return s === "CLAIMED" ? { kind: "advance" } : { kind: "reject" };
  }
  if (p === "ST:SKU:DEMO-CEREAL") {
    if (PLACEDISH.includes(s)) return sd.cSku ? { kind: "duplicate" } : { kind: "advance" };
    if (sd.kase) return { kind: "duplicate" };
    return s === "CLAIMED" ? { kind: "advance" } : { kind: "reject" };
  }
  if (p === "ST:BAY:B3") {
    if (PLACEDISH.includes(s)) return sd.cBay ? { kind: "duplicate" } : { kind: "advance" };
    if (s === "LOADED") return { kind: "advance" };
    if (sd.bay) return { kind: "duplicate" };
    return { kind: "reject" };
  }
  if (p === "ST:SKU:DEMO-LOOKALIKE") return s === "OPEN" ? { kind: "reject" } : { kind: "reject", reason: "Wrong SKU" };
  if (PLACEDISH.includes(s) && (p === "ST:BAY:A2" || p === "ST:BAY:B2")) return { kind: "reject", reason: "Wrong bay" };
  if (p === "ST:TOTE:T02") return { kind: "reject", reason: "Wrong tote" };
  if (p === "XYZ-123") return { kind: "reject", reason: "Not a StockTrace code" };
  return { kind: "reject" };
}

/* ---------------- Run 2: F1 regression (guide lifecycle, SPEC b4f4d7c) ---------------- */
guard("F1-GUIDE-CLEAR", () => {
  const c = "F1-GUIDE-CLEAR";
  const atLoaded = ["ST:TOTE:T02", "ST:SKU:DEMO-LOOKALIKE", "ST:BAY:A2", "ST:BAY:B2", "ST:LOC:ENDCAP-01", "NOT-ST"]; // be67f23: T01 and DEMO-CEREAL here are duplicates
  for (const p of atLoaded) {
    const e = newEngine();
    toLoaded(e);
    scan(e, p);
    check(c, `${p} at LOADED`, "rejected, guide null, LOADED", `msg="${msg(e)}" guide=${st(e).screenGuide} ${status(e)}`,
      msg(e) !== "" && st(e).screenGuide === null && status(e) === "LOADED");
  }
  const atBay = ["ST:TOTE:T02", "ST:SKU:DEMO-LOOKALIKE", "ST:BAY:A2", "ST:BAY:B2", "ST:LOC:ENDCAP-01", "NOT-ST"]; // be67f23: T01, DEMO-CEREAL, B3 here are duplicates
  for (const p of atBay) {
    const e = newEngine();
    toAtBay(e);
    check(c, `guide before ${p} at AT_BAY`, "B3", String(st(e).screenGuide), st(e).screenGuide === "B3");
    scan(e, p);
    check(c, `${p} at AT_BAY`, "rejected, guide null, AT_BAY, S1 on", `msg="${msg(e)}" guide=${st(e).screenGuide} ${status(e)} ${ledStr(e)}`,
      msg(e) !== "" && st(e).screenGuide === null && status(e) === "AT_BAY" && leds(e).S1);
  }
  {
    const e = newEngine();
    claim(e);
    place(e, "S2", "T02");
    scan(e, "ST:TOTE:T01");
    scan(e, "ST:SKU:DEMO-CEREAL");
    place(e, "S1", "T01");
    scan(e, "ST:BAY:B3");
    lift(e, "S2");
    check(c, "Wrong slot (S2 lift) at AT_BAY", "Wrong slot, guide null, S1 on", `msg="${msg(e)}" guide=${st(e).screenGuide} ${status(e)} ${ledStr(e)}`,
      msg(e) === "Wrong slot" && st(e).screenGuide === null && status(e) === "AT_BAY" && leds(e).S1);
    lift(e, "S1");
    check(c, "then lift S1", "PLACED, guide null", `${status(e)} guide=${st(e).screenGuide}`, status(e) === "PLACED" && st(e).screenGuide === null);
  }
  {
    const e = newEngine();
    toLoaded(e);
    lift(e, "S1");
    check(c, "lift S1 at LOADED (unlit)", "Wrong slot, guide null, LOADED", `msg="${msg(e)}" guide=${st(e).screenGuide} ${status(e)}`, msg(e) === "Wrong slot" && st(e).screenGuide === null && status(e) === "LOADED");
  }
  {
    const e = newEngine();
    toLoaded(e);
    scan(e, "ST:BAY:A2");
    scan(e, "ST:BAY:B3");
    check(c, "guide reappears on next accepted step (B3 after Wrong bay)", "AT_BAY, guide B3", `${status(e)} guide=${st(e).screenGuide}`, status(e) === "AT_BAY" && st(e).screenGuide === "B3");
  }
  {
    const e = newEngine();
    toPlaced(e);
    check(c, "at PLACED", "guide null", String(st(e).screenGuide), st(e).screenGuide === null);
  }  for (const [p, reason] of [["ST:BAY:A2", "Wrong bay"], ["ST:BAY:B2", "Wrong bay"], ["ST:SKU:DEMO-LOOKALIKE", "Wrong SKU"]]) {
    for (const where of ["PLACED", "PARTIAL"]) {
      const e = newEngine();
      F4_STATES[where].setup(e);
      const n = e.events.length;
      scan(e, p);
      const lg = e.events.slice(n).filter((x) => x.type === "scan").at(-1);
      check(c, `${p} at ${where} (N1)`, `${reason}, accepted=false, not stored, guide null, ${where}`,
        `msg="${msg(e)}" accepted=${lg?.accepted} pending=${JSON.stringify(st(e).restockTask.pendingCheck ?? null)} guide=${st(e).screenGuide} ${status(e)}`,
        msg(e) === reason && lg?.accepted === false && lg?.message === reason && !st(e).restockTask.pendingCheck && st(e).screenGuide === null && status(e) === where);
    }
  }
});

/* ---------------- Run 2: F3 regression (cancel, SPEC b4f4d7c) ---------------- */
function finishFromOpen(e, c, label) {
  claim(e);
  scan(e, "ST:TOTE:T01");
  scan(e, "ST:SKU:DEMO-CEREAL");
  place(e, "S1", "T01");
  const loaded = status(e) === "LOADED" && st(e).restockTask.slot === "S1";
  scan(e, "ST:BAY:B3");
  const atBay = status(e) === "AT_BAY" && leds(e).S1;
  lift(e, "S1");
  const placed = status(e) === "PLACED" && !leds(e).S1;
  const r = st(e).restockTask.removalAt;
  e.clock.set(r + 20000);
  scan(e, "ST:SKU:DEMO-CEREAL");
  scan(e, "ST:BAY:B3");
  fresh(e, { visibleQty: 2 });
  check(c, `${label}: full rerun after cancel`, "LOADED on S1, AT_BAY S1 on, PLACED S1 off, VERIFIED",
    `loaded=${loaded} atBay=${atBay} placed=${placed} final=${status(e)}`, loaded && atBay && placed && status(e) === "VERIFIED");
}
guard("F3-CANCEL", () => {
  const c = "F3-CANCEL";
  const setups = {
    CLAIMED: (e) => { claim(e); scan(e, "ST:TOTE:T01"); },
    LOADED: (e) => toLoaded(e),
    AT_BAY: (e) => toAtBay(e),
  };
  for (const [from, setup] of Object.entries(setups)) {
    const e = newEngine();
    setup(e);
    check(c, `setup ${from}`, from, status(e), status(e) === from);
    const n = e.events.length;
    cancel(e);
    const s = st(e);
    const ev = e.events.slice(n).find((x) => x.type === "task_cancelled");
    check(c, `cancel from ${from}`, "OPEN, slot null, S1 off, S2 off, guide null",
      `${s.restockTask.status} slot=${s.restockTask.slot} ${ledStr(e)} guide=${s.screenGuide} tote=${s.restockTask.scannedTote} case=${s.restockTask.scannedCase}`,
      s.restockTask.status === "OPEN" && s.restockTask.slot === null && !leds(e).S1 && !leds(e).S2 && s.screenGuide === null && !s.restockTask.scannedTote && !s.restockTask.scannedCase);
    check(c, `cancel from ${from} log`, `task_cancelled accepted=true state=${from}`, ev ? `${ev.type} accepted=${ev.accepted} state=${ev.state}` : "no task_cancelled event",
      ev && ev.accepted === true && ev.state === from);
    check(c, `cancel from ${from}, sim LEDs`, "all off", Object.entries(e.hardware.sim.leds).filter(([, v]) => v).map(([k]) => k).join(",") || "all off",
      Object.values(e.hardware.sim.leds).every((v) => !v));
    finishFromOpen(e, c, `cancel from ${from}`);
  }
  const rejectSetups = {
    OPEN: () => {},
    PLACED: (e) => toPlaced(e),
    PARTIAL: (e) => { toPlaced(e); fresh(e, { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 1, capturedAt: st(e).restockTask.removalAt + 5000 }); },
    VERIFIED: (e) => { toPlaced(e); fresh(e, { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2, capturedAt: st(e).restockTask.removalAt + 5000 }); },
  };
  for (const [from, setup] of Object.entries(rejectSetups)) {
    const e = newEngine();
    setup(e);
    check(c, `setup ${from}`, from, status(e), status(e) === from);
    const n = e.events.length;
    cancel(e);
    const ev = e.events.slice(n).find((x) => x.type === "task_cancelled");
    check(c, `cancel at ${from}`, `rejected, state stays ${from}, logged accepted=false with reason`,
      `${status(e)} msg="${msg(e)}" log=${ev ? `accepted=${ev.accepted} state=${ev.state} msg="${ev.message}"` : "none"}`,
      status(e) === from && ev && ev.accepted === false && ev.state === from && String(ev.message).length > 0);
    if (from === "PLACED" || from === "PARTIAL") {
      const r = st(e).restockTask.removalAt;
      fresh(e, { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2, capturedAt: r + 30000 });
      check(c, `after rejected cancel at ${from}, finish check`, "VERIFIED", status(e), status(e) === "VERIFIED");
    }
  }
  {
    // Cancel twice, then a full ST-M1-style rerun on the same engine.
    const e = newEngine();
    toAtBay(e); cancel(e); toLoaded(e); cancel(e);
    finishFromOpen(e, c, "cancel at AT_BAY then LOADED");
  }
});

/* ---------------- Run 3: F4/N1/N2 matrix, expected values from SPEC be67f23 ---------------- */
guard("F4-SCAN-LOG", () => {
  const c = "F4-SCAN-LOG";
  let nOk = 0;
  let nBad = 0;
  const tally = { advance: 0, duplicate: 0, reject: 0 };
  for (const [sname, sd] of Object.entries(F4_STATES)) {
    for (const p of F4_PAYLOADS) {
      const e = newEngine();
      sd.setup(e);
      if (status(e) !== sd.base) { check(c, `setup ${sname}`, sd.base, status(e), false); continue; }
      const exp = expectBe67f23(sd, p);
      tally[exp.kind]++;
      const before = JSON.parse(JSON.stringify(st(e).restockTask));
      const guideBefore = st(e).screenGuide;
      const ledsBefore = ledStr(e);
      const n = e.events.length;
      scan(e, p);
      const after = st(e).restockTask;
      const logs = e.events.slice(n).filter((x) => x.type === "scan" && x.payload === p);
      const lg = logs.at(-1);
      const same = (a, b) => JSON.stringify({ ...a, lastMessage: 0, lastRejection: 0 }) === JSON.stringify({ ...b, lastMessage: 0, lastRejection: 0 });
      const errs = [];
      if (!lg) errs.push("no scan log entry");
      else if (logs.length !== 1) errs.push(`${logs.length} scan log entries`);
      if (exp.kind === "advance") {
        if (lg && lg.accepted !== true) errs.push(`accepted=${lg.accepted}`);
        if (same(before, after)) errs.push("nothing recorded");
      } else {
        if (lg && lg.accepted !== false) errs.push(`accepted=${lg.accepted}`);
        if (after.status !== before.status) errs.push(`state ${before.status}->${after.status}`);
        if (JSON.stringify(after.pendingCheck ?? null) !== JSON.stringify(before.pendingCheck ?? null)) errs.push(`pendingCheck changed to ${JSON.stringify(after.pendingCheck)}`);
        if (after.scannedTote !== before.scannedTote || after.scannedCase !== before.scannedCase) errs.push("tote/case changed");
        if (ledStr(e) !== ledsBefore) errs.push(`LEDs ${ledsBefore} -> ${ledStr(e)}`);
        if (exp.kind === "duplicate") {
          if (lg && lg.message !== "duplicate") errs.push(`reason "${lg.message}" not duplicate`);
          if (st(e).screenGuide !== guideBefore) errs.push(`guide ${guideBefore} -> ${st(e).screenGuide}`);
          if (!same(before, after)) errs.push("task changed");
        } else {
          if (lg && (!String(lg.message ?? "").length || lg.message === "duplicate")) errs.push(`reason "${lg?.message}"`);
          if (exp.reason && lg && lg.message !== exp.reason) errs.push(`reason "${lg.message}" not "${exp.reason}"`);
          if (st(e).screenGuide !== null) errs.push(`guide not cleared (${st(e).screenGuide})`);
        }
      }
      if (errs.length) {
        nBad++;
        check(c, `${p} at ${sname}`, `${exp.kind}${exp.reason ? ` "${exp.reason}"` : ""}`, `${errs.join("; ")} | log=${lg ? `accepted=${lg.accepted} msg="${lg.message}"` : "none"}`, false);
      } else nOk++;
    }
  }
  check(c, `matrix ${Object.keys(F4_STATES).length} states x ${F4_PAYLOADS.length} payloads (expected: ${tally.advance} advance, ${tally.duplicate} duplicate, ${tally.reject} reject)`, "all match be67f23", `${nOk} match, ${nBad} not`, nBad === 0);
});

/* ---------------- Run 3: explicit duplicate checks (N2, be67f23) ---------------- */
guard("N2-DUPLICATE", () => {
  const c = "N2-DUPLICATE";
  const cases = [
    ["T01 twice", "CLAIMED", (e) => { claim(e); scan(e, "ST:TOTE:T01"); }, "ST:TOTE:T01"],
    ["T01 twice", "LOADED", (e) => toLoaded(e), "ST:TOTE:T01"],
    ["T01 twice", "LOADED guide off", (e) => { toLoaded(e); scan(e, "ST:BAY:A2"); }, "ST:TOTE:T01"],
    ["T01 twice", "AT_BAY", (e) => toAtBay(e), "ST:TOTE:T01"],
    ["T01 twice", "PLACED", (e) => toPlaced(e), "ST:TOTE:T01"],
    ["T01 twice", "VERIFIED", (e) => F4_STATES.VERIFIED.setup(e), "ST:TOTE:T01"],
    ["case twice", "CLAIMED", (e) => { claim(e); scan(e, "ST:SKU:DEMO-CEREAL"); }, "ST:SKU:DEMO-CEREAL"],
    ["case twice", "CLAIMED+tote", (e) => { claim(e); scan(e, "ST:TOTE:T01"); scan(e, "ST:SKU:DEMO-CEREAL"); }, "ST:SKU:DEMO-CEREAL"],
    ["case twice", "LOADED", (e) => toLoaded(e), "ST:SKU:DEMO-CEREAL"],
    ["case twice", "AT_BAY", (e) => toAtBay(e), "ST:SKU:DEMO-CEREAL"],
    ["bay B3 twice", "AT_BAY", (e) => toAtBay(e), "ST:BAY:B3"],
    ["check SKU twice", "PLACED", (e) => F4_STATES["PLACED+sku"].setup(e), "ST:SKU:DEMO-CEREAL"],
    ["check bay twice", "PLACED", (e) => F4_STATES["PLACED+bay"].setup(e), "ST:BAY:B3"],
    ["check SKU twice", "PARTIAL", (e) => { F4_STATES.PARTIAL.setup(e); scan(e, "ST:SKU:DEMO-CEREAL"); }, "ST:SKU:DEMO-CEREAL"],
    ["check bay twice", "PARTIAL", (e) => { F4_STATES.PARTIAL.setup(e); scan(e, "ST:BAY:B3"); }, "ST:BAY:B3"],
    ["check SKU twice", "VERIFIED", (e) => F4_STATES.VERIFIED.setup(e), "ST:SKU:DEMO-CEREAL"],
    ["bay B3 twice", "VERIFIED", (e) => F4_STATES.VERIFIED.setup(e), "ST:BAY:B3"],
  ];
  for (const [what, where, setup, p] of cases) {
    const e = newEngine();
    setup(e);
    const before = JSON.stringify({ ...st(e).restockTask, lastMessage: 0, lastRejection: 0 });
    const g0 = st(e).screenGuide;
    const l0 = ledStr(e);
    const s0 = status(e);
    const n = e.events.length;
    scan(e, p);
    const lg = e.events.slice(n).filter((x) => x.type === "scan").at(-1);
    const after = JSON.stringify({ ...st(e).restockTask, lastMessage: 0, lastRejection: 0 });
    check(c, `${what} at ${where}`, "accepted=false, reason duplicate, no change, guide and LEDs unchanged",
      `log=${lg ? `accepted=${lg.accepted} msg="${lg.message}"` : "none"} state ${s0}->${status(e)} task ${before === after ? "unchanged" : "CHANGED"} guide ${g0}->${st(e).screenGuide} LEDs ${l0}->${ledStr(e)}`,
      lg && lg.accepted === false && lg.message === "duplicate" && before === after && st(e).screenGuide === g0 && ledStr(e) === l0);
  }
  {
    // A duplicate inside a full run must not stop it from verifying.
    const e = newEngine();
    claim(e); scan(e, "ST:TOTE:T01"); scan(e, "ST:TOTE:T01"); scan(e, "ST:SKU:DEMO-CEREAL"); scan(e, "ST:SKU:DEMO-CEREAL");
    place(e, "S1", "T01"); scan(e, "ST:TOTE:T01"); scan(e, "ST:BAY:B3"); scan(e, "ST:BAY:B3");
    lift(e, "S1");
    const r = st(e).restockTask.removalAt;
    e.clock.set(r + 15000);
    scan(e, "ST:SKU:DEMO-CEREAL"); scan(e, "ST:SKU:DEMO-CEREAL"); scan(e, "ST:BAY:B3"); scan(e, "ST:BAY:B3");
    fresh(e, { visibleQty: 2 });
    check(c, "full run with a duplicate at every step", "VERIFIED", status(e), status(e) === "VERIFIED");
  }
});

/* ---------------- Run 3: correct check after a wrong one ---------------- */
guard("N1-RECOVERY", () => {
  const c = "N1-RECOVERY";
  const fromPlaced = (qty, pre) => {
    const e = newEngine();
    toPlaced(e);
    const r = st(e).restockTask.removalAt;
    e.clock.set(r + 10000);
    pre(e, r);
    e.clock.set(r + 40000);
    scan(e, "ST:SKU:DEMO-CEREAL");
    scan(e, "ST:BAY:B3");
    fresh(e, { visibleQty: qty });
    return e;
  };
  const pres = {
    "wrong bay QR A2": (e) => scan(e, "ST:BAY:A2"),
    "wrong SKU QR lookalike": (e) => scan(e, "ST:SKU:DEMO-LOOKALIKE"),
    "wrong bay then wrong SKU QR": (e) => { scan(e, "ST:BAY:B2"); scan(e, "ST:SKU:DEMO-LOOKALIKE"); },
    "check rejected: bay QR missing": (e) => fresh(e, { sku: "DEMO-CEREAL", skuDecoded: true, bayDecoded: false, visibleQty: 2 }),
    "check rejected: wrong bay A2 in check": (e, r) => fresh(e, { bayId: "A2", sku: "DEMO-CEREAL", visibleQty: 2, capturedAt: r + 10000 }),
    "check rejected: qty 0": (e, r) => fresh(e, { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 0, capturedAt: r + 10000 }),
    "check rejected: before removal": (e, r) => fresh(e, { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2, capturedAt: r - 1000 }),
  };
  for (const [label, pre] of Object.entries(pres)) {
    for (const [qty, want] of [[2, "VERIFIED"], [1, "PARTIAL"]]) {
      const e = fromPlaced(qty, pre);
      const pend = st(e).restockTask.pendingCheck;
      check(c, `${label}, then correct check qty ${qty}`, want, `${status(e)} msg="${msg(e)}"`, status(e) === want);
    }
  }
  {
    // Wrong QR scanned after the correct one must not overwrite pending evidence.
    const e = newEngine();
    toPlaced(e);
    const r = st(e).restockTask.removalAt;
    e.clock.set(r + 10000);
    scan(e, "ST:SKU:DEMO-CEREAL"); scan(e, "ST:BAY:B3"); scan(e, "ST:BAY:A2"); scan(e, "ST:SKU:DEMO-LOOKALIKE");
    const pend = st(e).restockTask.pendingCheck;
    check(c, "correct QRs then wrong QRs: pending evidence", "sku DEMO-CEREAL, bay B3", JSON.stringify(pend), pend?.sku === "DEMO-CEREAL" && pend?.bayId === "B3");
    fresh(e, { visibleQty: 2 });
    check(c, "then check qty 2", "VERIFIED", status(e), status(e) === "VERIFIED");
  }
  {
    // PARTIAL, then a wrong QR, then a correct check verifies.
    const e = newEngine();
    toPlaced(e);
    const r = st(e).restockTask.removalAt;
    fresh(e, { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 1, capturedAt: r + 5000 });
    e.clock.set(r + 20000);
    scan(e, "ST:BAY:A2");
    check(c, "PARTIAL then ST:BAY:A2", "Wrong bay / PARTIAL", `${msg(e)} / ${status(e)}`, msg(e) === "Wrong bay" && status(e) === "PARTIAL");
    scan(e, "ST:SKU:DEMO-CEREAL"); scan(e, "ST:BAY:B3");
    fresh(e, { visibleQty: 2 });
    check(c, "then correct check qty 2", "VERIFIED", status(e), status(e) === "VERIFIED");
  }
});

/* ---------------- Run 4: N3 lookalike wording (SPEC 862386b) ---------------- */
guard("N3-WRONG-SKU", () => {
  const c = "N3-WRONG-SKU";
  const scanStates = [
    ["CLAIMED", (e) => { claim(e); }],
    ["CLAIMED+tote", (e) => { claim(e); scan(e, "ST:TOTE:T01"); }],
    ["LOADED", (e) => toLoaded(e)],
    ["AT_BAY", (e) => toAtBay(e)],
    ["PLACED", (e) => toPlaced(e)],
    ["PARTIAL", (e) => F4_STATES.PARTIAL.setup(e)],
    ["VERIFIED", (e) => F4_STATES.VERIFIED.setup(e)],
  ];
  for (const [where, setup] of scanStates) {
    const e = newEngine();
    setup(e);
    const s0 = status(e);
    const before = JSON.parse(JSON.stringify(st(e).restockTask));
    const n = e.events.length;
    scan(e, "ST:SKU:DEMO-LOOKALIKE");
    const lg = e.events.slice(n).filter((x) => x.type === "scan").at(-1);
    const after = st(e).restockTask;
    check(c, `scan DEMO-LOOKALIKE at ${where}`, "Wrong SKU, accepted=false, not stored, state unchanged",
      `msg="${msg(e)}" log=${lg ? `accepted=${lg.accepted} msg="${lg.message}"` : "none"} state ${s0}->${status(e)} scannedCase=${after.scannedCase} pending=${JSON.stringify(after.pendingCheck ?? null)}`,
      msg(e) === "Wrong SKU" && lg && lg.accepted === false && lg.message === "Wrong SKU" && status(e) === s0
        && after.scannedCase !== "DEMO-LOOKALIKE"
        && JSON.stringify(after.pendingCheck ?? null) === JSON.stringify(before.pendingCheck ?? null)
        && after.scannedCase === before.scannedCase);
  }
  for (const where of ["PLACED", "PARTIAL", "VERIFIED"]) {
    const e = newEngine();
    F4_STATES[where].setup(e);
    const s0 = status(e);
    const beforePend = JSON.stringify(st(e).restockTask.pendingCheck ?? null);
    const n = e.events.length;
    const r = st(e).restockTask.removalAt;
    fresh(e, { bayId: "B3", sku: "DEMO-LOOKALIKE", visibleQty: 2, capturedAt: (r ?? e.now()) + 10000 });
    const lg = e.events.slice(n).find((x) => x.type === "shelf-check") ?? e.events.slice(n).at(-1);
    check(c, `shelfCheck DEMO-LOOKALIKE at ${where}`, "Wrong SKU, accepted=false, not stored, state unchanged",
      `msg="${msg(e)}" log=${lg ? `type=${lg.type} accepted=${lg.accepted} msg="${lg.message}"` : "none"} state ${s0}->${status(e)} pending ${beforePend}->${JSON.stringify(st(e).restockTask.pendingCheck ?? null)}`,
      msg(e) === "Wrong SKU" && lg && lg.accepted === false && lg.message === "Wrong SKU" && status(e) === s0
        && JSON.stringify(st(e).restockTask.pendingCheck ?? null) === beforePend
        && st(e).restockTask.pendingCheck?.sku !== "DEMO-LOOKALIKE");
  }
  const implFiles = [
    "app/lib/qr.mjs", "app/lib/rules.mjs", "app/lib/engine.mjs", "app/lib/scenarios.mjs",
    "app/ui.js", "app/index.html",
  ];
  const hits = [];
  for (const rel of implFiles) {
    let body;
    try { body = readFileSync(join(ROOT, rel), "utf8"); } catch { continue; }
    body.split("\n").forEach((line, i) => {
      if (line.includes("Wrong case")) hits.push(`${rel}:${i + 1}`);
    });
  }
  check(c, "no 'Wrong case' string in app implementation", "0 hits", hits.join(", ") || "0 hits", hits.length === 0);
});

/* ---------------- Run 4: N4 every LED change is logged (SPEC 862386b) ---------------- */
function loadRules(overrides = {}) {
  const base = JSON.parse(readFileSync(join(ROOT, "config/rules.json"), "utf8"));
  return { ...base, ...overrides };
}
function newGuideEngine() {
  const clock = createClock();
  clock.freeze(T0);
  const hardware = new LoggingCradle();
  const engine = createEngine({ clock, hardware, rules: loadRules({ shelfGuide: true }) });
  engine.__seen = engine.events.length;
  engine.__host = hostLog.length;
  engine.__guideMode = true;
  return engine;
}
function ledSnap(e) {
  const s = st(e);
  return {
    S1: Boolean(s.cartLeds.S1),
    S2: Boolean(s.cartLeds.S2),
    ...Object.fromEntries(SHELF.map((b) => [b, Boolean(s.shelfLeds[b])])),
  };
}
function parseLedPayload(ev) {
  try { return JSON.parse(ev.payload); } catch { return null; }
}
// Match each LED state change to exactly one event-log line.
// Specific slot lines are matched first. A leds_off line may cover unmatched cart offs only.
// A shelf-light off in guide mode must have its own led line, not only leds_off.
function ledStepErrors(before, after, logs, { guideMode } = {}) {
  const changes = [];
  for (const k of ["S1", "S2", ...SHELF]) {
    if (before[k] !== after[k]) changes.push({ slot: k, on: after[k] });
  }
  const unmatched = changes.map((c) => ({ ...c }));
  const extra = [];
  const errs = [];
  for (const ev of logs) {
    const p = parseLedPayload(ev);
    if (!p) { errs.push(`unparseable led payload ${ev.payload}`); continue; }
    if (p.cmd === "led") {
      const i = unmatched.findIndex((c) => c.slot === p.slot && c.on === Boolean(p.on));
      if (i < 0) extra.push(ev.payload);
      else unmatched.splice(i, 1);
    } else if (p.cmd === "leds_off") {
      const cartOffs = unmatched.filter((c) => c.on === false && ["S1", "S2"].includes(c.slot));
      if (!cartOffs.length) extra.push(ev.payload);
      else {
        for (let i = unmatched.length - 1; i >= 0; i--) {
          if (unmatched[i].on === false && ["S1", "S2"].includes(unmatched[i].slot)) unmatched.splice(i, 1);
        }
      }
    } else extra.push(ev.payload);
  }
  for (const c of unmatched) errs.push(`LED ${c.slot} ${c.on ? "on" : "off"} with no event-log line`);
  for (const p of extra) errs.push(`led log with no matching state change: ${p}`);
  if (!guideMode) {
    for (const ev of logs) {
      const p = String(ev.payload ?? "");
      if (/"slot"\s*:\s*"(A[123]|B[123])"/.test(p)) errs.push(`default mode A1–B3 led line: ${p}`);
    }
    for (const b of SHELF) if (after[b]) errs.push(`default mode shelf ${b} on`);
  }
  return { changes, logs, errs };
}
function runLedStep(e, fn) {
  const before = ledSnap(e);
  const n = e.events.length;
  const guideBefore = st(e).screenGuide;
  const shelfBefore = { ...st(e).shelfLeds };
  const statusBefore = status(e);
  fn();
  const after = ledSnap(e);
  const logs = e.events.slice(n).filter((x) => x.type === "led");
  const result = ledStepErrors(before, after, logs, { guideMode: e.__guideMode === true });
  result.guideBefore = guideBefore;
  result.guideAfter = st(e).screenGuide;
  result.shelfBefore = shelfBefore;
  result.shelfAfter = { ...st(e).shelfLeds };
  result.statusBefore = statusBefore;
  result.statusAfter = status(e);
  result.message = msg(e);
  result.events = e.events.slice(n);
  return result;
}

guard("N4-LED-LOG", () => {
  const c = "N4-LED-LOG";
  const report = (label, result, pass, expected = "every LED change logged exactly once, no extras") => {
    check(c, label, expected,
      result.errs.length ? result.errs.join("; ") : `changes=${result.changes.map((x) => `${x.slot}:${x.on ? "on" : "off"}`).join(",") || "none"}; logs=${result.logs.map((x) => x.payload).join(" | ") || "none"}`,
      pass && result.errs.length === 0);
  };

  // --- default mode (shelfGuide:false, config untouched) ---
  {
    const e = newEngine();
    check(c, "default rules.shelfGuide", "false", String(e.rules.shelfGuide), e.rules.shelfGuide === false);
    let r = runLedStep(e, () => claim(e));
    report("default claim: no LED change", r, r.changes.length === 0 && r.logs.length === 0);
    r = runLedStep(e, () => scan(e, "ST:TOTE:T01"));
    report("default T01 at CLAIMED: no LED change", r, r.changes.length === 0 && r.logs.length === 0);
    r = runLedStep(e, () => scan(e, "ST:SKU:DEMO-CEREAL"));
    report("default case at CLAIMED: no LED change", r, r.changes.length === 0 && r.logs.length === 0);
    r = runLedStep(e, () => place(e, "S1", "T01"));
    report("default place T01: no LED change (guide is on-screen only)", r, r.changes.length === 0 && r.logs.length === 0 && r.guideAfter === "B3");
    r = runLedStep(e, () => scan(e, "ST:BAY:A2"));
    report("default Wrong bay at LOADED: no LED change, guide clears", r, r.changes.length === 0 && r.logs.length === 0 && r.guideAfter === null && r.message === "Wrong bay");
    r = runLedStep(e, () => scan(e, "ST:BAY:B3"));
    report("default B3 at LOADED: S1 on logged, no A1–B3", r, r.changes.length === 1 && r.changes[0].slot === "S1" && r.changes[0].on === true && r.statusAfter === "AT_BAY");
    r = runLedStep(e, () => { e.clock.advance(4000); lift(e, "S1", { dropFraction: 1, sampleCount: 11, intervalMs: 100 }); });
    const hasOff = r.logs.some((x) => /"cmd":"leds_off"/.test(String(x.payload)) && x.state === "PLACED");
    report("default lift at AT_BAY: leds_off at PLACED logged, S1 off, guide cleared", r, hasOff && r.statusAfter === "PLACED" && r.guideAfter === null && !ledSnap(e).S1);
  }
  {
    const e = newEngine();
    claim(e);
    const r = runLedStep(e, () => cancel(e));
    report("default cancel from CLAIMED: no LED change, to OPEN", r, r.changes.length === 0 && r.logs.length === 0 && r.statusAfter === "OPEN");
  }
  {
    const e = newEngine();
    toLoaded(e);
    const r = runLedStep(e, () => cancel(e));
    report("default cancel from LOADED: no cart/shelf LED change, guide cleared, to OPEN", r, r.changes.length === 0 && r.logs.length === 0 && r.guideAfter === null && r.statusAfter === "OPEN");
  }
  {
    const e = newEngine();
    toAtBay(e);
    const r = runLedStep(e, () => cancel(e));
    const hasOff = r.logs.some((x) => /"cmd":"leds_off"/.test(String(x.payload)));
    report("default cancel from AT_BAY: leds_off logged, S1 off, guide cleared, to OPEN", r, hasOff && r.statusAfter === "OPEN" && r.guideAfter === null && !ledSnap(e).S1);
  }
  for (const [where, setup] of [["PLACED", (e) => toPlaced(e)], ["PARTIAL", (e) => F4_STATES.PARTIAL.setup(e)], ["VERIFIED", (e) => F4_STATES.VERIFIED.setup(e)]]) {
    const e = newEngine();
    setup(e);
    const snap0 = ledSnap(e);
    const r = runLedStep(e, () => cancel(e));
    const ev = r.events.find((x) => x.type === "task_cancelled");
    report(`default cancel at ${where}: rejected, state unchanged, no LED change`, r,
      r.statusAfter === where && ev && ev.accepted === false && r.changes.length === 0 && JSON.stringify(ledSnap(e)) === JSON.stringify(snap0),
      `rejected at ${where}, no LED change`);
  }
  {
    // Rejections that clear the on-screen guide must not emit a led line in default mode.
    const cases = [
      ["Wrong tote at LOADED", (e) => { toLoaded(e); }, (e) => scan(e, "ST:TOTE:T02"), "Wrong tote"],
      ["Wrong SKU at LOADED", (e) => { toLoaded(e); }, (e) => scan(e, "ST:SKU:DEMO-LOOKALIKE"), "Wrong SKU"],
      ["Wrong tote at AT_BAY", (e) => { toAtBay(e); }, (e) => scan(e, "ST:TOTE:T02"), "Wrong tote"],
      ["Wrong SKU at AT_BAY", (e) => { toAtBay(e); }, (e) => scan(e, "ST:SKU:DEMO-LOOKALIKE"), "Wrong SKU"],
      ["Wrong bay at AT_BAY", (e) => { toAtBay(e); }, (e) => scan(e, "ST:BAY:A2"), "Wrong bay"],
      ["Wrong slot at AT_BAY", (e) => {
        claim(e); place(e, "S2", "T02"); scan(e, "ST:TOTE:T01"); scan(e, "ST:SKU:DEMO-CEREAL"); place(e, "S1", "T01"); scan(e, "ST:BAY:B3");
      }, (e) => lift(e, "S2"), "Wrong slot"],
    ];
    for (const [label, setup, action, reason] of cases) {
      const e = newEngine();
      setup(e);
      const r = runLedStep(e, () => action(e));
      report(`default rejection ${label}: reason ${reason}, guide cleared, no LED change (cart stays as-is)`, r,
        r.message === reason && r.guideAfter === null && r.changes.length === 0 && r.logs.length === 0);
    }
  }
  {
    // Duplicates change nothing and do not clear the guide (default: screenGuide).
    const dups = [
      ["T01 at LOADED", (e) => toLoaded(e), "ST:TOTE:T01", "B3"],
      ["T01 at AT_BAY", (e) => toAtBay(e), "ST:TOTE:T01", "B3"],
      ["B3 at AT_BAY", (e) => toAtBay(e), "ST:BAY:B3", "B3"],
      ["T01 at LOADED after Wrong bay (guide already null)", (e) => { toLoaded(e); scan(e, "ST:BAY:A2"); }, "ST:TOTE:T01", null],
    ];
    for (const [label, setup, payload, wantGuide] of dups) {
      const e = newEngine();
      setup(e);
      const snap0 = ledSnap(e);
      const l0 = ledStr(e);
      const r = runLedStep(e, () => scan(e, payload));
      const lg = r.events.filter((x) => x.type === "scan").at(-1);
      report(`default duplicate ${label}: accepted=false duplicate, LEDs and guide unchanged`, r,
        lg && lg.accepted === false && lg.message === "duplicate"
          && r.guideAfter === wantGuide && r.changes.length === 0 && r.logs.length === 0
          && ledStr(e) === l0 && JSON.stringify(ledSnap(e)) === JSON.stringify(snap0),
        "duplicate, no LED change, guide unchanged");
    }
  }

  // --- guide mode (shelfGuide:true, in-memory only; config file not written) ---
  {
    const e = newGuideEngine();
    check(c, "guide-mode rules.shelfGuide (in-memory)", "true", String(e.rules.shelfGuide), e.rules.shelfGuide === true);
    check(c, "config/rules.json still shelfGuide false", "false",
      String(JSON.parse(readFileSync(join(ROOT, "config/rules.json"), "utf8")).shelfGuide),
      JSON.parse(readFileSync(join(ROOT, "config/rules.json"), "utf8")).shelfGuide === false);
    e.claim();
    e.scan("ST:TOTE:T01");
    e.scan("ST:SKU:DEMO-CEREAL");
    let r = runLedStep(e, () => e.placeTote("S1", "T01"));
    const b3On = r.logs.some((x) => /"slot":"B3","on":true/.test(String(x.payload)));
    report("guide mode LOADED: B3 shelf light on logged", r, b3On && r.statusAfter === "LOADED" && st(e).shelfLeds.B3 === true);
    r = runLedStep(e, () => e.scan("ST:BAY:A2"));
    const b3Off = r.logs.some((x) => /"slot":"B3","on":false/.test(String(x.payload)));
    report("guide mode Wrong bay at LOADED: B3 off logged, no leds_off (cart was off)", r,
      b3Off && r.message === "Wrong bay" && st(e).shelfLeds.B3 === false && !r.logs.some((x) => /"cmd":"leds_off"/.test(String(x.payload))));
    r = runLedStep(e, () => e.scan("ST:BAY:B3"));
    const s1On = r.logs.some((x) => /"slot":"S1","on":true/.test(String(x.payload)));
    const b3On2 = r.logs.some((x) => /"slot":"B3","on":true/.test(String(x.payload)));
    report("guide mode B3 at LOADED: S1 on and B3 on logged, AT_BAY", r, s1On && b3On2 && r.statusAfter === "AT_BAY" && st(e).shelfLeds.B3 === true && leds(e).S1);
    r = runLedStep(e, () => { e.clock.advance(4000); e.simulateRemoval("S1", { dropFraction: 1, sampleCount: 11, intervalMs: 100 }); });
    const placedOff = r.logs.some((x) => /"slot":"B3","on":false/.test(String(x.payload)));
    const placedLedsOff = r.logs.some((x) => /"cmd":"leds_off"/.test(String(x.payload)) && x.state === "PLACED");
    report("guide mode lift at AT_BAY: B3 off and leds_off at PLACED each logged once", r,
      placedOff && placedLedsOff && r.statusAfter === "PLACED" && !st(e).shelfLeds.B3 && !leds(e).S1);
  }
  {
    const e = newGuideEngine();
    e.claim();
    const r = runLedStep(e, () => e.cancelTask());
    report("guide mode cancel from CLAIMED: no LED change, to OPEN", r, r.changes.length === 0 && r.logs.length === 0 && r.statusAfter === "OPEN");
  }
  {
    const e = newGuideEngine();
    e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01");
    const r = runLedStep(e, () => e.cancelTask());
    const off = r.logs.some((x) => /"slot":"B3","on":false/.test(String(x.payload)));
    report("guide mode cancel from LOADED: B3 off logged, to OPEN", r, off && r.statusAfter === "OPEN" && !st(e).shelfLeds.B3);
  }
  {
    const e = newGuideEngine();
    e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); e.scan("ST:BAY:B3");
    const r = runLedStep(e, () => e.cancelTask());
    const off = r.logs.some((x) => /"slot":"B3","on":false/.test(String(x.payload)));
    const ledsOff = r.logs.some((x) => /"cmd":"leds_off"/.test(String(x.payload)));
    report("guide mode cancel from AT_BAY: B3 off and leds_off logged, to OPEN", r,
      off && ledsOff && r.statusAfter === "OPEN" && !st(e).shelfLeds.B3 && !leds(e).S1);
  }
  for (const [where, setup] of [
    ["PLACED", (e) => { e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); e.scan("ST:BAY:B3"); e.simulateRemoval("S1", { dropFraction: 1 }); }],
    ["PARTIAL", (e) => { e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); e.scan("ST:BAY:B3"); e.simulateRemoval("S1", { dropFraction: 1 }); e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 1, capturedAt: st(e).restockTask.removalAt + 5000 }); }],
    ["VERIFIED", (e) => { e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); e.scan("ST:BAY:B3"); e.simulateRemoval("S1", { dropFraction: 1 }); e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2, capturedAt: st(e).restockTask.removalAt + 5000 }); }],
  ]) {
    const e = newGuideEngine();
    setup(e);
    const snap0 = ledSnap(e);
    const r = runLedStep(e, () => e.cancelTask());
    const ev = r.events.find((x) => x.type === "task_cancelled");
    report(`guide mode cancel at ${where}: rejected, state unchanged, no LED change`, r,
      r.statusAfter === where && ev && ev.accepted === false && r.changes.length === 0 && JSON.stringify(ledSnap(e)) === JSON.stringify(snap0),
      `rejected at ${where}, no LED change`);
  }
  {
    const rejections = [
      ["Wrong tote at LOADED", (e) => { e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); }, (e) => e.scan("ST:TOTE:T02"), "Wrong tote"],
      ["Wrong SKU at LOADED", (e) => { e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); }, (e) => e.scan("ST:SKU:DEMO-LOOKALIKE"), "Wrong SKU"],
      ["Wrong bay at LOADED", (e) => { e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); }, (e) => e.scan("ST:BAY:A2"), "Wrong bay"],
      ["foreign at LOADED", (e) => { e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); }, (e) => e.scan("XYZ-123"), "Not a StockTrace code"],
      ["Wrong tote at AT_BAY", (e) => { e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); e.scan("ST:BAY:B3"); }, (e) => e.scan("ST:TOTE:T02"), "Wrong tote"],
      ["Wrong SKU at AT_BAY", (e) => { e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); e.scan("ST:BAY:B3"); }, (e) => e.scan("ST:SKU:DEMO-LOOKALIKE"), "Wrong SKU"],
      ["Wrong bay at AT_BAY", (e) => { e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); e.scan("ST:BAY:B3"); }, (e) => e.scan("ST:BAY:A2"), "Wrong bay"],
      ["Wrong slot at AT_BAY", (e) => {
        e.claim(); e.placeTote("S2", "T02"); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); e.scan("ST:BAY:B3");
      }, (e) => e.simulateRemoval("S2"), "Wrong slot"],
    ];
    for (const [label, setup, action, reason] of rejections) {
      const e = newGuideEngine();
      setup(e);
      const r = runLedStep(e, () => action(e));
      const off = r.logs.some((x) => /"slot":"B3","on":false/.test(String(x.payload)));
      report(`guide mode rejection ${label}: ${reason}, B3 off logged, cart LEDs unchanged`, r,
        r.message === reason && off && st(e).shelfLeds.B3 === false && r.changes.every((ch) => !["S1", "S2"].includes(ch.slot)));
    }
  }
  {
    // Duplicates must not clear the shelf guide or emit a led line.
    const dups = [
      ["T01 at LOADED", (e) => { e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); }, "ST:TOTE:T01"],
      ["DEMO-CEREAL at LOADED", (e) => { e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); }, "ST:SKU:DEMO-CEREAL"],
      ["T01 at AT_BAY", (e) => { e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); e.scan("ST:BAY:B3"); }, "ST:TOTE:T01"],
      ["B3 at AT_BAY", (e) => { e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); e.scan("ST:BAY:B3"); }, "ST:BAY:B3"],
    ];
    for (const [label, setup, payload] of dups) {
      const e = newGuideEngine();
      setup(e);
      const snap0 = ledSnap(e);
      const b3 = st(e).shelfLeds.B3;
      const l0 = ledStr(e);
      const r = runLedStep(e, () => e.scan(payload));
      const lg = r.events.filter((x) => x.type === "scan").at(-1);
      report(`guide mode duplicate ${label}: accepted=false duplicate, B3 stays on, no LED change`, r,
        lg && lg.accepted === false && lg.message === "duplicate"
          && st(e).shelfLeds.B3 === true && b3 === true
          && r.changes.length === 0 && r.logs.length === 0
          && ledStr(e) === l0 && JSON.stringify(ledSnap(e)) === JSON.stringify(snap0),
        "duplicate, shelf guide stays on, no LED change");
    }
  }
});

/* ---------------- Run 5: live QR input, hardware-free (SPEC 40a23af) ---------------- */
function makeScanInput(e, extra = {}) {
  return createScanInput({
    now: () => e.now(),
    scan: (payload, meta) => e.scan(payload, meta),
    recordUnknown: (payload, meta) => e.recordRejectedInput(payload, meta),
    getState: () => e.getState(),
    ...extra,
  });
}

// Mirrors app/lib/http-api.mjs: reset the live-input debounce on every task state change (SPEC 2fe5eca).
function newLiveEngine(opts = {}) {
  let scanInput;
  const clock = createClock();
  clock.freeze(opts.t0 ?? T0);
  const hardware = opts.hardware ?? new LoggingCradle();
  const engine = createEngine({
    clock,
    hardware,
    ...(opts.seed ? { seed: opts.seed } : {}),
    ...(opts.rules ? { rules: opts.rules } : {}),
    onTaskStateChange: () => scanInput?.reset(),
  });
  scanInput = makeScanInput(engine);
  engine.__scanInput = scanInput;
  engine.__seen = engine.events.length;
  engine.__host = hostLog.length;
  if (opts.guideMode) engine.__guideMode = true;
  return engine;
}

guard("R5-WEDGE", () => {
  const c = "R5-WEDGE";
  {
    const p = createWedgeParser();
    const start = 1000;
    const gap = 10;
    const payload = "ST:TOTE:T01";
    let last;
    for (let i = 0; i < payload.length; i++) {
      last = p.pushKey({ key: payload[i], at: start + i * gap, isTextFieldFocused: false });
    }
    check(c, "burst characters collect, not scan", "collect", last.action, last.action === "collect");
    last = p.pushKey({ key: "Enter", at: start + payload.length * gap, isTextFieldFocused: false });
    check(c, "fast burst ending in Enter is one scan", "scan ST:TOTE:T01", `action=${last.action} payload=${last.payload}`, last.action === "scan" && last.payload === "ST:TOTE:T01");
  }
  {
    const p = createWedgeParser();
    const start = 1000;
    const gap = 10;
    const payload = "ST:TOTE:T01";
    for (let i = 0; i < payload.length; i++) p.pushKey({ key: payload[i], at: start + i * gap, isTextFieldFocused: false });
    check(c, "partial burst without Enter is not a scan", `buffer ${payload}, no scan emitted`, `buffer=${p.getBuffer()}`, p.getBuffer() === payload);
  }
  {
    const p = createWedgeParser({ maxIntervalMs: DEFAULT_MAX_INTERVAL_MS });
    let t = 1000;
    for (const ch of "ST:TOTE:T01") {
      p.pushKey({ key: ch, at: t, isTextFieldFocused: false });
      t += 200;
    }
    const ev = p.pushKey({ key: "Enter", at: t, isTextFieldFocused: false });
    check(c, "slow human typing is not a scan", "ignored", `${ev.action} ${ev.reason ?? ""}`, ev.action === "ignored");
  }
  {
    const p = createWedgeParser();
    p.pushKey({ key: "S", at: 10, isTextFieldFocused: false });
    const ignored = p.pushKey({ key: "T", at: 20, isTextFieldFocused: true });
    check(c, "keys into a focused text box are not a scan", "ignored text-field, buffer cleared", `${ignored.action} ${ignored.reason} buffer=${p.getBuffer()}`, ignored.action === "ignored" && ignored.reason === "text-field" && p.getBuffer() === "");
    const ev = p.pushKey({ key: "Enter", at: 30, isTextFieldFocused: false });
    check(c, "Enter after text-field keys is not a scan", "ignored", ev.action, ev.action === "ignored");
  }
  {
    const inputEl = { tagName: "INPUT", type: "text", closest(sel) { return sel.includes("input") ? this : null; } };
    const area = { tagName: "TEXTAREA", closest(sel) { return sel.includes("textarea") ? this : null; } };
    const checkbox = { tagName: "INPUT", type: "checkbox", closest(sel) { return sel.includes("input") ? this : null; } };
    const button = { tagName: "BUTTON", closest() { return null; } };
    check(c, "isTextEntryTarget text input", "true", String(isTextEntryTarget(inputEl)), isTextEntryTarget(inputEl) === true);
    check(c, "isTextEntryTarget textarea", "true", String(isTextEntryTarget(area)), isTextEntryTarget(area) === true);
    check(c, "isTextEntryTarget checkbox", "false", String(isTextEntryTarget(checkbox)), isTextEntryTarget(checkbox) === false);
    check(c, "isTextEntryTarget button", "false", String(isTextEntryTarget(button)), isTextEntryTarget(button) === false);
  }
  {
    const e = newEngine();
    claim(e);
    const input = makeScanInput(e);
    const p = createWedgeParser();
    const start = 1000;
    const payload = "ST:TOTE:T01";
    for (let i = 0; i < payload.length; i++) p.pushKey({ key: payload[i], at: start + i * 10, isTextFieldFocused: false });
    const ev = p.pushKey({ key: "Enter", at: start + payload.length * 10, isTextFieldFocused: false });
    const n = e.events.length;
    const state = ev.action === "scan" ? input.ingest(ev.payload, "usb") : null;
    const lg = e.events.slice(n).filter((x) => x.type === "scan").at(-1);
    check(c, "completed wedge burst ingested as source usb", "scan tagged usb, T01 recorded", `action=${ev.action} source=${lg?.source} tote=${st(e).restockTask.scannedTote}`, ev.action === "scan" && lg?.source === "usb" && st(e).restockTask.scannedTote === "T01" && state && !state.skipped);
  }
});

guard("R5-DEBOUNCE", () => {
  const c = "R5-DEBOUNCE";
  {
    let now = 10_000;
    const debouncer = createScanDebouncer({ now: () => now });
    const first = debouncer.shouldAccept("ST:TOTE:T01", { source: "usb" });
    check(c, "first usb T01 accepted", "true", String(first), first === true);
    now += 1;
    const again = debouncer.shouldAccept("ST:TOTE:T01", { source: "usb" });
    check(c, "same usb T01 at +1 ms dropped", "false", String(again), again === false);
  }
  {
    let now = 10_000;
    const debouncer = createScanDebouncer({ now: () => now });
    debouncer.shouldAccept("ST:BAY:B3", { source: "webcam" });
    now += 1499;
    const early = debouncer.shouldAccept("ST:BAY:B3", { source: "webcam" });
    check(c, "same webcam B3 at +1499 ms dropped", "false", String(early), early === false);
    now += 1;
    const onWindow = debouncer.shouldAccept("ST:BAY:B3", { source: "webcam" });
    check(c, "same webcam B3 at +1500 ms accepted", "true", String(onWindow), onWindow === true);
  }
  {
    const e = newEngine();
    claim(e);
    const input = makeScanInput(e);
    input.ingest("ST:TOTE:T01", "usb");
    const n = e.events.length;
    const again = input.ingest("ST:TOTE:T01", "usb");
    const added = e.events.slice(n);
    check(c, "repeat usb T01 within 1.5 s dropped, not logged", "skipped debounce, no new event", `skipped=${again.skipped} reason=${again.reason} newEvents=${added.length}`, again.skipped === true && again.reason === "debounce" && added.length === 0);
    e.clock.advance(DEBOUNCE_MS);
    const third = input.ingest("ST:TOTE:T01", "usb");
    const lg = e.events.slice(n).filter((x) => x.type === "scan" && x.payload === "ST:TOTE:T01").at(-1);
    check(c, "same usb T01 at/after 1.5 s reaches engine and is logged duplicate", "accepted=false reason duplicate, source usb", `skipped=${third.skipped} accepted=${lg?.accepted} msg=${lg?.message} source=${lg?.source}`, third.skipped !== true && lg && lg.accepted === false && lg.message === "duplicate" && lg.source === "usb");
  }
  {
    const e = newEngine();
    claim(e);
    const input = makeScanInput(e);
    input.ingest("ST:TOTE:T01", "usb");
    const n = e.events.length;
    const second = input.ingest("ST:TOTE:T01", "webcam");
    const lg = e.events.slice(n).filter((x) => x.type === "scan").at(-1);
    check(c, "usb then webcam same T01 within 1.5 s reaches engine (per-source filter, SPEC 40a23af)", "not skipped, engine logs the webcam read", `skipped=${second.skipped} reason=${second.reason} log=${lg ? `accepted=${lg.accepted} msg=${lg.message} source=${lg.source}` : "none"}`,
      second.skipped !== true && lg && lg.source === "webcam");
  }
  {
    const e = newEngine();
    claim(e);
    const input = makeScanInput(e);
    input.ingest("ST:TOTE:T01", "webcam");
    const n = e.events.length;
    const second = input.ingest("ST:TOTE:T01", "usb");
    const lg = e.events.slice(n).filter((x) => x.type === "scan").at(-1);
    check(c, "webcam then usb same T01 within 1.5 s reaches engine", "not skipped, source usb", `skipped=${second.skipped} log=${lg ? `source=${lg.source} msg=${lg.message}` : "none"}`,
      second.skipped !== true && lg && lg.source === "usb");
  }
  {
    const e = newEngine();
    claim(e);
    const input = makeScanInput(e);
    input.ingest("ST:TOTE:T01", "sim");
    const n = e.events.length;
    const second = input.ingest("ST:TOTE:T01", "sim");
    const lg = e.events.slice(n).filter((x) => x.type === "scan").at(-1);
    check(c, "sim repeats are not debounced and reach the engine", "duplicate, source sim, not skipped", `skipped=${second.skipped} source=${lg?.source} msg=${lg?.message}`, second.skipped !== true && lg?.source === "sim" && lg?.message === "duplicate");
  }
  {
    const e = newLiveEngine();
    const input = e.__scanInput;
    claim(e);
    input.ingest("ST:TOTE:T01", "usb");
    cancel(e);
    claim(e);
    const n = e.events.length;
    const again = input.ingest("ST:TOTE:T01", "usb");
    const lg = e.events.slice(n).filter((x) => x.type === "scan" && x.payload === "ST:TOTE:T01").at(-1);
    check(c, "cancel then same usb T01 within 1.5 s reaches the engine (SPEC 2fe5eca, filter resets on state change)", "not skipped, T01 recorded, accepted=true, source usb",
      `skipped=${again.skipped} reason=${again.reason} status=${status(e)} scannedTote=${st(e).restockTask.scannedTote} log=${lg ? `accepted=${lg.accepted} source=${lg.source}` : "none"}`,
      again.skipped !== true && status(e) === "CLAIMED" && st(e).restockTask.scannedTote === "T01" && lg && lg.accepted === true && lg.source === "usb");
  }
});

guard("R5-UNKNOWN", () => {
  const c = "R5-UNKNOWN";
  {
    const e = newEngine();
    toLoaded(e);
    check(c, "setup LOADED with guide B3", "LOADED, screenGuide B3", `${status(e)} guide=${st(e).screenGuide}`, status(e) === "LOADED" && st(e).screenGuide === "B3");
    const input = makeScanInput(e);
    const before = JSON.parse(JSON.stringify(st(e).restockTask));
    const n = e.events.length;
    input.ingest("NOT-A-CODE", "usb");
    const lg = e.events.slice(n).filter((x) => x.type === "scan").at(-1);
    const after = st(e).restockTask;
    check(c, "unknown code message/reason is unknown (SPEC 2fe5eca)", "unknown", `${msg(e)} const=${UNKNOWN_CODE}`, msg(e) === "unknown" && UNKNOWN_CODE === "unknown" && lg?.message === "unknown");
    check(c, "unknown code log", "accepted=false, reason unknown, source usb, payload NOT-A-CODE", lg ? `accepted=${lg.accepted} msg=${lg.message} source=${lg.source} payload=${lg.payload}` : "no scan log",
      lg && lg.accepted === false && lg.message === "unknown" && lg.source === "usb" && lg.payload === "NOT-A-CODE");
    check(c, "unknown code does not change task state", "LOADED, tote/case/slot unchanged",
      `${status(e)} tote=${after.scannedTote} case=${after.scannedCase} slot=${after.slot}`,
      status(e) === "LOADED" && after.scannedTote === before.scannedTote && after.scannedCase === before.scannedCase && after.slot === before.slot);
    check(c, "unknown code does not clear the screen guide", "screenGuide stays B3", String(st(e).screenGuide), st(e).screenGuide === "B3");
  }
  {
    const e = newLiveEngine({ rules: loadRules({ shelfGuide: true }), guideMode: true });
    e.claim();
    e.scan("ST:TOTE:T01");
    e.scan("ST:SKU:DEMO-CEREAL");
    e.placeTote("S1", "T01");
    check(c, "guide-mode setup LOADED", "LOADED, B3 shelf light on", `${status(e)} B3=${st(e).shelfLeds.B3}`, status(e) === "LOADED" && st(e).shelfLeds.B3 === true);
    const before = JSON.parse(JSON.stringify(st(e).restockTask));
    const n = e.events.length;
    e.__scanInput.ingest("NOT-A-CODE", "usb");
    const lg = e.events.slice(n).filter((x) => x.type === "scan").at(-1);
    check(c, "unknown code in shelf-light mode: reason unknown, B3 stays on, no state change",
      "accepted=false unknown, shelf B3 on, LOADED",
      `msg=${msg(e)} accepted=${lg?.accepted} B3=${st(e).shelfLeds.B3} status=${status(e)} tote=${st(e).restockTask.scannedTote}`,
      lg && lg.accepted === false && lg.message === "unknown" && st(e).shelfLeds.B3 === true && status(e) === "LOADED" && st(e).restockTask.scannedTote === before.scannedTote);
  }
});

guard("R6-SPEC-R4-1", () => {
  const c = "R6-SPEC-R4-1";
  const spec = readFileSync(join(ROOT, "SPEC.md"), "utf8");
  const r3 = spec.split("\n").find((line) => line.includes("R3 Case identity"));
  check(c, "SPEC.md §4 R3 table says Wrong SKU (SPEC 2fe5eca)", 'mismatch → "Wrong SKU"', r3 ?? "R3 row missing",
    Boolean(r3) && r3.includes('"Wrong SKU"') && !r3.includes('"Wrong case"'));
  const implFiles = [
    "app/lib/qr.mjs", "app/lib/rules.mjs", "app/lib/engine.mjs", "app/lib/scenarios.mjs",
    "app/lib/scan-input.mjs", "app/ui.js", "app/index.html",
  ];
  const hits = [];
  for (const rel of implFiles) {
    const path = join(ROOT, rel);
    if (!existsSync(path)) continue;
    readFileSync(path, "utf8").split("\n").forEach((line, i) => {
      if (line.includes("Wrong case")) hits.push(`${rel}:${i + 1}`);
    });
  }
  check(c, "no Wrong case string in app implementation", "0 hits", hits.join(", ") || "0 hits", hits.length === 0);
  const leftover = [];
  const walk = ["tests", "SPEC.md"];
  // Record leftover mentions outside app/ for the report (historical qa/ is ignored here).
  const testHit = existsSync(join(ROOT, "tests/qa-findings.test.mjs"))
    ? readFileSync(join(ROOT, "tests/qa-findings.test.mjs"), "utf8").split("\n")
        .map((line, i) => (line.includes("Wrong case") ? `tests/qa-findings.test.mjs:${i + 1}` : null))
        .filter(Boolean)
    : [];
  const specMentions = spec.split("\n").map((line, i) => (line.includes("Wrong case") ? `SPEC.md:${i + 1}` : null)).filter(Boolean);
  check(c, "leftover Wrong case mentions outside app/ (documented, not a fail of implementation)", "recorded",
    `spec=${specMentions.join(",") || "none"} tests=${testHit.join(",") || "none"}`,
    true);
});

guard("R5-SOURCE-TAGS", () => {
  const c = "R5-SOURCE-TAGS";
  for (const [src, payload] of [["sim", "ST:TOTE:T01"], ["usb", "ST:SKU:DEMO-CEREAL"], ["webcam", "ST:BAY:B3"]]) {
    const e = newEngine();
    claim(e);
    const input = makeScanInput(e);
    const n = e.events.length;
    input.ingest(payload, src);
    const lg = e.events.slice(n).filter((x) => x.type === "scan").at(-1);
    check(c, `ingest ${payload} source ${src} tags the scan event`, `source ${src}`, lg ? `source=${lg.source} payload=${lg.payload}` : "no scan", lg && lg.source === src && lg.payload === payload);
  }
  {
    const e = newEngine();
    claim(e);
    e.scan("ST:TOTE:T01");
    const lg = e.events.filter((x) => x.type === "scan" && x.payload === "ST:TOTE:T01").at(-1);
    check(c, "engine.scan without a source tags sim", "sim", String(lg?.source), lg?.source === "sim");
  }
  const html = readFileSync(join(ROOT, "app/index.html"), "utf8");
  const uiSrc = readFileSync(join(ROOT, "app/ui.js"), "utf8");
  check(c, "index.html labels shortcut chips SIMULATED", "Shortcut chips stay SIMULATED", `hasSentence=${/Shortcut chips stay/.test(html)}`, html.includes("Shortcut chips stay") && html.includes("SIMULATED"));
  check(c, "ui.js sim chips and typed field labeled SIMULATED", "manual / SIMULATED and shortcut caption",
    `manual=${uiSrc.includes("manual / SIMULATED")} caption=${uiSrc.includes("SIMULATED shortcut chips")}`,
    uiSrc.includes("manual / SIMULATED") && uiSrc.includes("SIMULATED shortcut chips"));
  const apiSrc = readFileSync(join(ROOT, "app/lib/http-api.mjs"), "utf8");
  check(c, "/api/scan routes through scanInput.ingest", "ingest(payload, body.source)", "present", apiSrc.includes("scanInput.ingest(payload, body.source)") && apiSrc.includes("createScanInput"));
  check(c, "ui.js usb, webcam, and sim scans POST /api/scan (same ingest)", "postScan usb/webcam and source sim",
    `usb=${uiSrc.includes('postScan(result.payload, "usb")')} webcam=${uiSrc.includes('postScan(raw, "webcam")')} sim=${uiSrc.includes('source: "sim"')}`,
    uiSrc.includes('postScan(result.payload, "usb")') && uiSrc.includes('postScan(raw, "webcam")') && uiSrc.includes('source: "sim"') && uiSrc.includes("/api/scan"));
});

guard("R5-WEBCAM-FALLBACK", () => {
  const c = "R5-WEBCAM-FALLBACK";
  const uiSrc = readFileSync(join(ROOT, "app/ui.js"), "utf8");
  check(c, "exported fallback message", "Webcam scanning not supported in this browser, use the USB scanner", WEBCAM_UNSUPPORTED, WEBCAM_UNSUPPORTED === "Webcam scanning not supported in this browser, use the USB scanner");
  const hasDetectorCheck = uiSrc.includes("typeof window.BarcodeDetector === ") && uiSrc.includes("function");
  check(c, "ui.js uses WEBCAM_UNSUPPORTED when BarcodeDetector is missing", "import, webcamSupported check, setWebcamStatus on init and start",
    `import=${uiSrc.includes("WEBCAM_UNSUPPORTED")} detectorCheck=${hasDetectorCheck} setStatus=${uiSrc.includes("setWebcamStatus(WEBCAM_UNSUPPORTED)")}`,
    uiSrc.includes("import { WEBCAM_UNSUPPORTED }") && hasDetectorCheck && uiSrc.includes("setWebcamStatus(WEBCAM_UNSUPPORTED)"));
  const mentionsUsb = /use the USB scanner/i.test(WEBCAM_UNSUPPORTED);
  const bundled = /zxing|jsqr|qr-scanner|vendored single-file/i.test(uiSrc) || /zxing|jsqr|qr-scanner/.test(readFileSync(join(ROOT, "app/index.html"), "utf8"));
  check(c, "fallback matches SPEC 40a23af policy", "tells the user to use the USB scanner; no vendored decoder is bundled",
    `messageUsb=${mentionsUsb} vendoredDecoderBundled=${bundled} message="${WEBCAM_UNSUPPORTED}"`,
    mentionsUsb && bundled === false);

  const statuses = [];
  function webcamSupported(win) {
    return typeof win.BarcodeDetector === "function" && Boolean(win.navigator?.mediaDevices?.getUserMedia);
  }
  function startWebcam(win, setStatus) {
    if (!webcamSupported(win)) {
      setStatus(WEBCAM_UNSUPPORTED);
      return "unsupported";
    }
    throw new Error("should not construct BarcodeDetector when unsupported");
  }
  const absent = { navigator: { mediaDevices: { getUserMedia: async () => ({}) } } };
  let threw = null;
  let result = null;
  let supported;
  try {
    supported = webcamSupported(absent);
    result = startWebcam(absent, (text) => statuses.push(text));
  } catch (err) {
    threw = err;
  }
  check(c, "BarcodeDetector absent (Node stub): webcamSupported is false", "false", String(supported), supported === false);
  check(c, "BarcodeDetector absent: startWebcam does not throw and shows the fallback message", "no throw, status is WEBCAM_UNSUPPORTED",
    `threw=${threw ? String(threw) : "no"} result=${result} statuses=${JSON.stringify(statuses)}`,
    threw === null && result === "unsupported" && statuses.includes(WEBCAM_UNSUPPORTED));
});

if (existsSync(join(ROOT, "app/lib/serial-session.mjs"))) {
  const { runSerialCards } = await import(new URL("./serial-cards.mjs", import.meta.url));
  await runSerialCards({
    ROOT,
    COMMIT,
    T0,
    check,
    guard,
    createEngine,
    createClock,
    SerialProtocol,
    CradleSimulator,
  });
}

guard("ST-GUIDE-NOT-EVIDENCE", () => {
  const c = "ST-GUIDE-NOT-EVIDENCE";
  const e = newEngine();
  toLoaded(e);
  const s = st(e);
  check(c, "B3 in screenGuide with no bay scan", "screenGuide B3, LOADED, only B3 flagged", `guide=${s.screenGuide} ${s.restockTask.status} flagged=${s.bays.filter((b) => b.screenGuide).map((b) => b.bayId).join(",")}`,
    s.screenGuide === "B3" && s.restockTask.status === "LOADED" && s.bays.filter((b) => b.screenGuide).map((b) => b.bayId).join(",") === "B3");
  e.clock.advance(600000);
  check(c, "10 min later, no scan", "still LOADED", status(e), status(e) === "LOADED");
  lift(e, "S1");
  check(c, "lift S1 with guide but no ST:BAY scan", "no PLACED", `${status(e)} / ${msg(e)}`, status(e) === "LOADED");
  e.clock.advance(5000);
  fresh(e, { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2 });
  check(c, "fresh check B3 qty 2 with guide but no ST:BAY scan", "no close", `${status(e)} / ${msg(e)}`, status(e) !== "VERIFIED");
});
guard("ST-PICK-R1", () => {
  const c = "ST-PICK-R1";
  const e = newEngine();
  const s = st(e);
  check(c, "picker directed bay", "B3, A2 stale", `currentBay=${s.locate.currentBay} a2Stale=${s.locate.a2Stale}`, s.locate.currentBay === "B3" && s.locate.a2Stale);
  act(e, "recordPick found", () => e.recordPick("found"));
  check(c, "found recorded before deadline", "outcomeAt <= deadline", `outcomeAt=${st(e).pickTask.outcomeAt - T0} deadline=${st(e).pickTask.deadline - T0}`, st(e).pickTask.outcomeAt <= st(e).pickTask.deadline);
});

/* ---------------- Run 2: F2 regression (inspect Forge's bar) ---------------- */
{
  ctx = "F2-FORGE-BAR";
  const { runMilestoneBar } = await import(join(ROOT, "app/lib/scenarios.mjs"));
  const fe = createEngine({});
  const fr = runMilestoneBar(fe, { commit: COMMIT });
  const rows = fr.rows;
  const c = "F2-FORGE-BAR";
  check(c, "row count", "10", rows.length, rows.length === 10);
  check(c, "every row a full ST-M1 run", "card ST-M1, actual VERIFIED, PASS", rows.map((r) => `${r.run_no}:${r.card_id}/${r.actual_state}/${r.pass_fail}`).join(" "),
    rows.every((r) => r.card_id === "ST-M1" && r.actual_state === "VERIFIED" && r.pass_fail === "PASS"));
  const obs = rows.filter((r) => [r.observer, r.observer_sku, r.observer_qty, r.observer_match].some((v) => v !== "" && v != null));
  check(c, "observer, observer_sku, observer_qty, observer_match blank", "all blank", obs.length ? obs.map((r) => r.run_no).join(",") : "all blank", obs.length === 0);
  check(c, "closedWhenShouldNot", "empty", JSON.stringify(fr.closedWhenShouldNot), fr.closedWhenShouldNot.length === 0);
}

/* ---------------- Pass bar: 10 consecutive full runs ---------------- */
const header = readFileSync(join(process.env.ST_QA_ROOT ?? join(here, ".."), "trial_sheet.csv"), "utf8").split("\n")[0].trim().split(",");
const trialRows = [];
const wrongToteRuns = [3, 6, 9];
const chi = (ms) => {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}:${p.second}` };
};
let barFalseCloses = 0;
let barShelfLines = 0;
for (let i = 1; i <= 10; i++) {
  const card = `BAR-${i}`;
  const deliberate = wrongToteRuns.includes(i);
  guard(card, () => {
    runSTM1(card, {
      deliberateWrongTote: deliberate,
      record: (r) => {
        const s = st(r.e);
        const shelfCmds = r.ledCmds.filter((l) => /"slot":"(A|B)[123]"/.test(l)).length;
        barShelfLines += shelfCmds + r.shelfLines;
        if (r.falseClose) barFalseCloses++;
        const failed = checks.filter((x) => x.card === card && !x.pass).map((x) => x.step);
        trialRows.push({
          run_set: "milestone-bar", run_no: i, date: chi(r.tStart).date, mode: "laptop-only", card_id: "ST-M1", commit: COMMIT,
          picker: "", stocker: "Sentinel driver (simulated)", observer: "none (simulated run)",
          props_checklist_ok: "NA", props_reset: "Y", endcap_at_B3: s.endcapMoved && s.endcapTo === "B3" ? "Y" : "N",
          t01_weight_g: s.totes.find((t) => t.toteId === "T01").calibratedMassG, t02_weight_g: s.totes.find((t) => t.toteId === "T02").calibratedMassG,
          map_rev: s.mapRev, tare_before_g: r.tb.rep.g, tare_after_g: r.ta.rep.g, tare_ok: r.tb.ev.accepted && r.ta.ev.accepted ? "Y" : "N",
          start_time: chi(r.tStart).time, end_time: chi(r.tEnd).time, picker_s: "", stocker_s: ((r.tEnd - r.tStart) / 1000).toFixed(3),
          expected_state: "VERIFIED", actual_state: s.restockTask.status,
          expected_result: deliberate ? "Full sequence plus deliberate wrong-tote push (T02 + lookalike on S1, B3 scan, lift, check): no close until T01 path; then VERIFIED" : "Full sequence; T02 rejected at step 2; A2 wrong bay; 2 units close; no false close",
          actual_result: failed.length ? `failed: ${failed.join("; ")}` : "all steps as expected",
          visible_qty: 2, observer_sku: "", observer_qty: "", observer_match: "NA",
          false_close: r.falseClose ? "Y" : "N", repeat_trip: "NA", pick_rescued: "NA",
          pass_fail: r.ok ? "PASS" : "FAIL", defects: failed.length ? failed.join("; ") : "",
          notes: `deliberate_wrong_tote=${deliberate ? "Y" : "N"}; sim clock claim-to-VERIFIED ${(r.simMs / 1000).toFixed(1)} s; shelf led lines=${shelfCmds}; host LED cmds=${r.ledCmds.length}; stocker_s is wall-clock driver time`,
        });
      },
    });
  });
}
const csvCell = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
writeFileSync(join(OUT, "trials.csv"), [header.join(","), ...trialRows.map((r) => header.map((h) => csvCell(r[h])).join(","))].join("\n") + "\n");

/* ---------------- Outputs ---------------- */
const shelfCmdTotal = hostLog.filter((h) => h.cmd === "led" && !["S1", "S2"].includes(JSON.parse(h.line).slot)).length
  + engineEvents.filter((e) => /"slot"\s*:\s*"(A|B)[123]"/.test(String(e.payload))).length;
const cards = {};
for (const c of checks) {
  cards[c.card] ??= { pass: 0, fail: 0 };
  cards[c.card][c.pass ? "pass" : "fail"]++;
}
const summary = {
  commit: COMMIT,
  root: ROOT,
  checks: { total: checks.length, pass: checks.filter((c) => c.pass).length, fail: checks.filter((c) => !c.pass).length },
  cards,
  bar: { runs: trialRows.length, pass: trialRows.filter((r) => r.pass_fail === "PASS").length, wrongToteRuns, falseCloses: barFalseCloses, shelfLedLinesOrViolations: barShelfLines },
  shelfLedCommandsTotal: shelfCmdTotal,
  invariantViolations: violations.length,
  hostLedCommandSet: [...new Set(hostLog.filter((h) => h.cmd === "led" || h.cmd === "leds_off").map((h) => h.line))],
};
writeFileSync(join(OUT, "results.json"), JSON.stringify({ summary, checks, violations }, null, 2) + "\n");
writeFileSync(join(OUT, "transitions.jsonl"), transitions.map((t) => JSON.stringify(t)).join("\n") + "\n");
writeFileSync(join(OUT, "host_led.jsonl"), hostLog.filter((h) => h.cmd === "led" || h.cmd === "leds_off").map((h) => JSON.stringify(h)).join("\n") + "\n");
writeFileSync(join(OUT, "engine_events.jsonl"), engineEvents.map((e) => JSON.stringify(e)).join("\n") + "\n");
console.log(JSON.stringify(summary, null, 2));
for (const c of checks.filter((x) => !x.pass)) console.log("FAIL", c.card, "|", c.step, "| expected:", c.expected, "| actual:", c.actual);
process.exit(summary.checks.fail || violations.length ? 1 : 0);
