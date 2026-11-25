// Sentinel final: C1 (SPEC §1 e9971df), Forge's calls 1-3, F4 live R5 re-check.
import { writeFileSync } from "node:fs";
import { SwitchableCradle } from "../../app/lib/hardware.mjs";
import { mk, liveTo, simTo, st } from "../stress/lib.mjs";

const out = [];
const J = JSON.stringify;
function c(id, desc, pass, actual, spec) { out.push({ id, desc, pass: Boolean(pass), actual, spec }); }
const hw = () => new SwitchableCradle();
const z = (bay, g) => ({ t: "zero_report", bay, g, limit_g: 15, ok: Math.abs(g) <= 15 });
const S1 = (e, g) => e.ingestSerialEvents(z(1, g));
const S2 = (e, g) => e.ingestSerialEvents(z(2, g));
const modes = (e) => e.getState().hardware.mode;
function lostCancel(s0) { const { e } = mk({ hardware: hw() }); liveTo(e, s0); e.disconnectSerial({ reason: "qa" }); e.cancelTask(); return e; }
function liveFinish(e) {
  e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.ingestSerialEvents([{ t: "load", bay: 1, g: 2500 }]); e.scan("ST:BAY:B3");
  e.ingestSerialEvents([{ t: "unload", bay: 1, g: 0, tote_g: 2500 }]); e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2 });
  return st(e);
}

for (const s0 of ["CLAIMED", "LOADED", "AT_BAY"]) {
  // a) mode never SIMULATED, sim weights rejected, held at CLAIMED while lost
  {
    const e = lostCancel(s0);
    const seen = [modes(e)];
    e.claim(); seen.push(modes(e));
    e.placeTote("S1", "T01"); e.simulateRemoval("S1"); e.applyLoadSamples("S1", Array.from({ length: 10 }, () => ({ grams: 2500 })));
    e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL");
    e.ingestSerialEvents([{ t: "load", bay: 1, g: 2500 }]);
    seen.push(modes(e));
    const simAccepted = e.getState().events.some((x) => x.source === "sim" && x.accepted === true && (x.type === "removed" || x.type === "loaded"));
    c(`C1-${s0}-lost`, `${s0}: disconnect+cancel → OPEN, mode never SIMULATED, sim weights rejected, task stuck at CLAIMED while lost`,
      !seen.includes("SIMULATED") && st(e) === "CLAIMED" && !simAccepted && e.getState().restockTask.scannedTote == null,
      J({ modes: seen, st: st(e), simAccepted, scannedTote: e.getState().restockTask.scannedTote, msg: e.getState().message }), "SPEC §1 l.23");
  }
  // b) reconnect, S1 only → still held
  for (const [lbl, feed, wantResume] of [
    ["S1-only", (e) => S1(e, 0), false],
    ["S1ok-S2=16", (e) => { S1(e, 0); S2(e, 16); }, false],
    ["S1ok-S2=-16", (e) => { S1(e, 0); S2(e, -16); }, false],
    ["S1=16-S2ok", (e) => { S1(e, 16); S2(e, 0); }, false],
    ["S1=15-S2=-15", (e) => { S1(e, 15); S2(e, -15); }, true],
    ["S2-first-S1ok", (e) => { S2(e, 0); S1(e, 14); }, true],
    ["batch S1+S2 ok", (e) => e.ingestSerialEvents([z(1, 0), z(2, 0)]), true],
    ["resumeZeroCheck S1 only", (e) => e.resumeZeroCheck({ grams: 0 }), false],
  ]) {
    const e = lostCancel(s0);
    e.claim();
    e.connectSerial({ fw: "qa" });
    feed(e);
    const held = e.getState().hardware.held;
    e.scan("ST:TOTE:T01");
    const progressed = e.getState().restockTask.scannedTote === "T01";
    const fin = wantResume ? liveFinish(e) : st(e);
    c(`C1-${s0}-reconnect-${lbl}`, `${s0}: lost+cancel+claim, reconnect, ${lbl} → resume=${wantResume}`,
      (wantResume ? (!held && progressed && fin === "VERIFIED") : (held && !progressed && fin === "CLAIMED")) && modes(e) !== "SIMULATED",
      J({ held, progressed, fin, mode: modes(e), runValid: e.getRunMeta().runValid, msg: e.getState().message }), "SPEC §1 l.23: reconnect + hello + passing empty-slot tare (±15 g) on both S1 and S2");
  }
  // c) tare readings without reconnect are ignored
  {
    const e = lostCancel(s0); e.claim(); S1(e, 0); S2(e, 0); e.resumeZeroCheck({ grams: 0 }); e.resumeZeroCheck({ grams: 0, slot: "S2" });
    c(`C1-${s0}-no-hello`, `${s0}: both slots read 0 g with NO reconnect → still held`, e.getState().hardware.held && modes(e) === "HARDWARE LOST",
      J({ held: e.getState().hardware.held, mode: modes(e) }), "SPEC §1: reconnect + hello");
  }
  // d) failing pair then a fresh good pair (same connection) and after reconnect
  {
    const e = lostCancel(s0); e.claim(); e.connectSerial({ fw: "qa" }); S1(e, 0); S2(e, 40);
    const h1 = e.getState().hardware.held;
    S1(e, 0); S2(e, 0);
    const h2 = e.getState().hardware.held;
    e.disconnectSerial({}); e.connectSerial({ fw: "qa" }); S1(e, 0); S2(e, 0);
    const h3 = e.getState().hardware.held;
    c(`C1-${s0}-recheck`, `${s0}: S2 fails (40 g); later re-check on same connection; then a new reconnect + good pair (observation)`, h1 === true,
      J({ afterFail: h1, sameConnRecheck: h2, afterNewReconnect: h3, st: st(e), mode: modes(e) }), "SPEC §1");
  }
}
// cancel while already reconnected (LIVE, held cancel-only) → both-slot tare still required
{
  const { e } = mk({ hardware: hw() }); liveTo(e, "AT_BAY"); e.disconnectSerial({}); e.connectSerial({ fw: "qa" }); S1(e, 0);
  e.cancelTask(); e.claim(); S1(e, 0);
  const h1 = e.getState().hardware.held; e.scan("ST:TOTE:T01"); const p1 = e.getState().restockTask.scannedTote;
  S2(e, 0); const h2 = e.getState().hardware.held;
  c("C1-cancel-after-reconnect", "AT_BAY lost, reconnect (S1 read before cancel), cancel, claim, S1 only → held; + S2 → resume",
    h1 !== false && p1 == null && h2 === false, J({ h1, p1, h2, mode: modes(e) }), "SPEC §1: readings taken before cancel do not count; both slots");
}
// Forge call (1): CLAIMED resume (no cancel) on one good S1 reading
{
  const { e } = mk({ hardware: hw() }); liveTo(e, "CLAIMED"); e.disconnectSerial({}); e.connectSerial({ fw: "qa" }); S1(e, 0);
  const h1 = e.getState().hardware.held;
  c("CALL1-claimed-S1-only", "no cancel: CLAIMED lost, reconnect, S1=0 only → resumes (Forge call 1)", h1 === false, J({ held: h1 }), "SPEC §1 l.23 'a passing tare check (±15 g)'; Scout ruling (1)");
  S2(e, 40);
  c("CALL1-claimed-late-bad-S2", "then S2=40 g arrives (same zero_report answer) → held again", e.getState().hardware.held === true, J({ held: e.getState().hardware.held, msg: e.getState().message }), "Scout ruling (1): any bad slot fails");
}
{
  const { e } = mk({ hardware: hw() }); liveTo(e, "PLACED"); e.disconnectSerial({}); e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2 }); e.connectSerial({ fw: "qa" }); S1(e, 0);
  const v1 = e.getRunMeta().runValid;
  c("CALL1-endrun-S1-only", "end-of-run: one good S1 reading only → valid (Forge call 1)", v1 === true, J({ v1 }), "Scout ruling (1)");
  S2(e, 40); const v2 = e.getRunMeta().runValid;
  c("CALL2-endrun-S2-same-check-overturns", "S2=40 in the same check overturns the S1 pass", v2 === false, J({ v2 }), "Scout ruling (2)");
  e.disconnectSerial({}); e.connectSerial({ fw: "qa" }); S1(e, 0); S2(e, 0);
  c("CALL2-endrun-later-recheck-final", "a later reconnect + good pair never flips the failed decision", e.getRunMeta().runValid === false, J({ v3: e.getRunMeta().runValid }), "Scout ruling (2) / c56370a");
}
for (const [lbl, f, want, note] of [
  ["same connection, S2=99 later", (e) => S2(e, 99), true, false],
  ["same connection, S1=99 + S2=99 later", (e) => { S1(e, 99); S2(e, 99); }, true, false],
  ["new hello (no disconnect), S1=0 + S2=99", (e) => { e.connectSerial({ fw: "qa" }); S1(e, 0); S2(e, 99); }, true, false],
  ["SECOND disconnect after the pass, never reconnect, endRun", (e) => { e.disconnectSerial({}); e.endRun(); }, false, true],
]) {
  const { e } = mk({ hardware: hw() }); liveTo(e, "PLACED"); e.disconnectSerial({}); e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2 }); e.connectSerial({ fw: "qa" }); S1(e, 0); S2(e, 0);
  const v0 = e.getRunMeta().runValid; f(e);
  c(`CALL2-endrun-pass-then-${lbl}`, `end-of-run passed, then ${lbl}${note ? " (observation: a NEW disconnect reopens validity, conservative)" : ""}`, v0 === true && e.getRunMeta().runValid === want,
    J({ v0, v: e.getRunMeta().runValid }), "Scout ruling (2): a later re-check never flips a decision");
}
// F4 live unload re-check
for (const [lbl, ev, want] of [["unlit S2", { t: "unload", bay: 2, g: 0, tote_g: 2500 }, "AT_BAY"], ["59%", { t: "unload", bay: 1, g: 1025, tote_g: 2500 }, "AT_BAY"],
  ["60%", { t: "unload", bay: 1, g: 1000, tote_g: 2500 }, "PLACED"], ["61%", { t: "unload", bay: 1, g: 975, tote_g: 2500 }, "PLACED"], ["no grams fields", { t: "unload", bay: 1 }, "PLACED"]]) {
  const { e } = mk({ hardware: hw() }); liveTo(e, "AT_BAY"); e.ingestSerialEvents([ev]);
  c(`F4-live-${lbl}`, `LIVE unload ${lbl} → ${want}`, st(e) === want, J({ st: st(e), msg: e.getState().message }), "R5");
}
for (const [lbl, df, want] of [["59%", 0.59, "AT_BAY"], ["60%", 0.6, "PLACED"], ["61%", 0.61, "PLACED"]]) {
  const { e } = mk(); simTo(e, "AT_BAY"); e.simulateRemoval("S1", { dropFraction: df });
  c(`F4-sim-${lbl}`, `SIM lift ${lbl} → ${want}`, st(e) === want, st(e), "R5");
}
for (const [lbl, pat, want] of [["spread 20 g", [0, 20], "PLACED"], ["spread 21 g", [0, 21], "AT_BAY"], ["±20 around mean (40 spread)", [-20, 20], "PLACED?"]]) {
  const { e } = mk(); simTo(e, "AT_BAY"); e.applyLoadSamples("S1", Array.from({ length: 10 }, (_, i) => ({ grams: 500 + pat[i % 2] })));
  c(`F4-stable-${lbl}`, `post-lift stability ${lbl}`, want.endsWith("?") ? true : st(e) === want, st(e), "R5 '10 samples within ±20 g' (ambiguity 1)");
}
const fails = out.filter((x) => !x.pass);
writeFileSync(new URL("./results-c1-f4.json", import.meta.url), J({ total: out.length, failed: fails.length, cases: out }, null, 2));
console.log(out.length, "cases", fails.length, "fail");
for (const x of out) console.log(x.pass ? "ok  " : "FAIL", x.id, x.actual);
