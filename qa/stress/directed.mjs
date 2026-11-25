// Directed adversarial cases: rules R1-R8 boundaries, wrong scans, cancel, guide, LEDs, disconnects.
import { evaluateLocationTrust, evaluateScaleHealth } from "../../app/lib/rules.mjs";
import { createScanDebouncer } from "../../app/lib/scan-input.mjs";
import { SwitchableCradle } from "../../app/lib/hardware.mjs";
import { mk, simTo, liveTo, st, lastEv, evCount, newEvents, baseRules, STATES, SHELF, T0 } from "./lib.mjs";

const r = (pass, expected, actual, spec) => ({ pass, expected, actual, spec });
const J = (v) => JSON.stringify(v);

export function runDirected(R) {
  // ---------------- R1 ----------------
  const MIN = 60000;
  for (const [label, ageMs, want] of [["29:59", 30 * MIN - 1000, true], ["30:00", 30 * MIN, true], ["30:01", 30 * MIN + 1000, false]]) {
    R.run("R1", `R1-age-${label}`, `observation age ${label}, mapRev matches → trusted=${want}`, () => {
      const ev = evaluateLocationTrust({ capturedAt: T0, mapRev: 2, readable: true }, { mapRev: 2 }, T0 + ageMs, baseRules);
      return r(ev.trusted === want, `trusted ${want}`, `trusted ${ev.trusted}`, "R1: ≤ 30 min old AND mapRev equals");
    });
  }
  R.run("R1", "R1-maprev-mismatch-fresh", "fresh (0 s) but mapRev 1 vs fixture 2 → stale", () => {
    const ev = evaluateLocationTrust({ capturedAt: T0, mapRev: 1, readable: true }, { mapRev: 2 }, T0, baseRules);
    return r(ev.stale && !ev.trusted, "stale", J({ stale: ev.stale, trusted: ev.trusted }), "R1: mapRev mismatch → bay shown STALE");
  });
  R.run("R1", "R1-unreadable", "readable:false observation is never trusted", () => {
    const ev = evaluateLocationTrust({ capturedAt: T0, mapRev: 2, readable: false }, { mapRev: 2 }, T0, baseRules);
    return r(!ev.trusted, "not trusted", J(ev.trusted), "R1: latest readable observation");
  });
  // Engine-level: seeded B3 sighting is at -180 s. Advance so age crosses 30 min.
  for (const [label, adv, want] of [["29:59", 30 * MIN - 180000 - 1000, false], ["30:00", 30 * MIN - 180000, false], ["30:01", 30 * MIN - 180000 + 1000, true]]) {
    R.run("R1", `R1-engine-B3-${label}`, `engine twin: B3 sighting age ${label} → stale=${want}`, () => {
      const { e, clock } = mk();
      clock.advance(adv);
      const b3 = e.getState().bays.find((b) => b.bayId === "B3");
      return r(b3.stale === want, `B3 stale ${want}`, `B3 stale ${b3.stale}`, "R1");
    });
  }
  R.run("R1", "R1-engine-A2-stale", "seed: A2 shown STALE (mapRev 1 vs 2), B3 current", () => {
    const { e } = mk();
    const s = e.getState();
    return r(s.locate.a2Stale && s.locate.b3Current, "A2 stale, B3 current", J({ a2: s.locate.a2Stale, b3: s.locate.b3Current }), "§6 step 1");
  });

  // ---------------- R5 drop fraction & stability ----------------
  for (const [pct, want] of [[0.59, "AT_BAY"], [0.6, "PLACED"], [0.61, "PLACED"]]) {
    R.run("R5", `R5-drop-${Math.round(pct * 100)}`, `lift from lit S1 with ${Math.round(pct * 100)}% drop → ${want}`, () => {
      const { e } = mk();
      simTo(e, "AT_BAY");
      e.simulateRemoval("S1", { dropFraction: pct });
      return r(st(e) === want, want, st(e), "R5: drops by ≥ 60% of that tote's calibrated mass");
    });
  }
  for (const [n, want] of [[9, "AT_BAY"], [10, "PLACED"]]) {
    R.run("R5", `R5-samples-${n}`, `${n} stable samples after lift → ${want}`, () => {
      const { e } = mk();
      simTo(e, "AT_BAY");
      e.simulateRemoval("S1", { sampleCount: n });
      return r(st(e) === want, want, st(e), "R5: stable (10 samples within ±20 g)");
    });
  }
  // stability band: spread exactly 20 g, 21 g, and ±20 g around mean (40 g spread)
  for (const [label, pattern, want] of [
    ["spread20", [0, 20], "PLACED"],
    ["spread21", [0, 21], "AT_BAY"],
    ["pm20-around-mean(spread40)", [-20, 20], "PLACED"],
  ]) {
    R.run("R5", `R5-band-${label}`, `post-lift samples alternate ${J(pattern)} g offsets → ${want} (spec literal)`, () => {
      const { e } = mk();
      simTo(e, "AT_BAY");
      const samples = Array.from({ length: 10 }, (_, i) => ({ grams: 500 + pattern[i % 2] }));
      e.applyLoadSamples("S1", samples);
      return r(st(e) === want, want, st(e), "R5: stable (10 samples within ±20 g, ~1 s)");
    });
  }
  R.run("R5", "R5-unlit-slot-at-AT_BAY", "T02 on S2, task on S1 lit; lifting S2 → 'Wrong slot', state AT_BAY, guide cleared", () => {
    const { e } = mk();
    e.claim();
    e.placeTote("S2", "T02");
    e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); e.scan("ST:BAY:B3");
    const n = evCount(e);
    e.simulateRemoval("S2");
    const evs = newEvents(e, n);
    const ws = evs.find((x) => x.message === "Wrong slot");
    const s = e.getState();
    return r(st(e) === "AT_BAY" && ws && ws.accepted === false && s.screenGuide === null,
      "AT_BAY, Wrong slot logged accepted:false, guide null",
      J({ state: st(e), wrongSlot: ws ?? null, guide: s.screenGuide }), "R5: removal from the unlit slot → 'Wrong slot' alert");
  });
  R.run("R5", "R5-lift-at-LOADED", "lifting T01 at LOADED (no LED lit) → 'Wrong slot', stays LOADED", () => {
    const { e } = mk();
    simTo(e, "LOADED");
    e.simulateRemoval("S1");
    const m = lastEv(e, (x) => x.message === "Wrong slot");
    return r(st(e) === "LOADED" && m, "LOADED + Wrong slot", J({ state: st(e), msg: e.getState().message }), "R5 / §5 any rejection leaves state unchanged");
  });
  R.run("R5", "R5-similar-weight-T02-not-identity", "T02 (2490 g) on S1 instead of T01 → never LOADED (weight never identifies)", () => {
    const { e } = mk();
    e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T02");
    return r(st(e) === "CLAIMED", "CLAIMED", st(e), "R3 note: QR, not weight, catches the similar-weight case");
  });

  // ---------------- R6 shelf-check window ----------------
  for (const [label, dt, want] of [["0s(same instant)", 0, "PLACED"], ["119s", 119000, "VERIFIED"], ["120s", 120000, "VERIFIED"], ["121s", 121000, "PLACED"], ["-1s", -1000, "PLACED"]]) {
    R.run("R6", `R6-${label}`, `shelf check captured removal+${label} → ${want}`, () => {
      const { e } = mk();
      simTo(e, "PLACED");
      const rem = e.getState().restockTask.removalAt;
      e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2, capturedAt: rem + dt });
      const ok = st(e) === want && (want === "VERIFIED" || e.getState().message === "Old image");
      return r(ok, want + (want !== "VERIFIED" ? " + 'Old image'" : ""), `${st(e)} '${e.getState().message}'`, "R6: captured AFTER removal and ≤ 120 s after it");
    });
  }
  R.run("R6", "R6-before-PLACED", "shelf check at AT_BAY (no removal yet) never closes", () => {
    const { e } = mk();
    simTo(e, "AT_BAY");
    e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 5 });
    return r(st(e) === "AT_BAY", "AT_BAY", st(e), "R6");
  });
  for (const pre of ["OPEN", "CLAIMED", "LOADED"]) {
    R.run("R6", `R6-check-at-${pre}`, `passing-looking shelf check at ${pre} never closes`, () => {
      const { e } = mk();
      simTo(e, pre);
      e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2, capturedAt: T0 + 5000 });
      return r(st(e) === pre, pre, st(e), "§5 PLACED→VERIFIED only");
    });
  }

  // ---------------- R7 ----------------
  for (const [label, input, wantMsg] of [
    ["sku-not-decoded", { bayId: "B3", sku: "DEMO-CEREAL", skuDecoded: false, visibleQty: 2 }, "Unreadable, retake"],
    ["bay-not-decoded", { bayId: "B3", sku: "DEMO-CEREAL", bayDecoded: false, visibleQty: 2 }, "Unreadable, retake"],
    ["no-sku", { bayId: "B3", visibleQty: 2 }, "Unreadable, retake"],
    ["no-bay", { sku: "DEMO-CEREAL", visibleQty: 2 }, "Unreadable, retake"],
    ["lookalike", { bayId: "B3", sku: "DEMO-LOOKALIKE", visibleQty: 2 }, "Wrong SKU"],
    ["oats", { bayId: "B3", sku: "DEMO-OATS", visibleQty: 2 }, "Wrong SKU"],
    ["wrong-bay-A2", { bayId: "A2", sku: "DEMO-CEREAL", visibleQty: 2 }, "Wrong bay"],
    ["prop-bay-A1", { bayId: "A1", sku: "DEMO-CEREAL", visibleQty: 2 }, "Wrong bay"],
  ]) {
    R.run("R7", `R7-${label}`, `shelf check ${label} → stays PLACED, '${wantMsg}'`, () => {
      const { e } = mk();
      simTo(e, "PLACED");
      e.shelfCheck(input);
      return r(st(e) === "PLACED" && e.getState().message === wantMsg, `PLACED '${wantMsg}'`, `${st(e)} '${e.getState().message}'`, "R7 / §5 message wording");
    });
  }
  R.run("R7", "R7-scan-path-check", "QR path: scan SKU + B3 at PLACED then confirm qty 2 → VERIFIED", () => {
    const { e } = mk();
    simTo(e, "PLACED");
    e.scan("ST:SKU:DEMO-CEREAL"); e.scan("ST:BAY:B3");
    e.shelfCheck({ visibleQty: 2 });
    return r(st(e) === "VERIFIED", "VERIFIED", st(e), "R7");
  });
  R.run("R7", "R7-wrong-scan-not-pending", "at PLACED scan LOOKALIKE + A2 (rejected) then confirm qty 2 → not VERIFIED", () => {
    const { e } = mk();
    simTo(e, "PLACED");
    e.scan("ST:SKU:DEMO-LOOKALIKE"); e.scan("ST:BAY:A2");
    const rej = e.getState().events.filter((x) => x.type === "scan" && x.accepted === false).slice(-2).map((x) => x.message);
    e.shelfCheck({ visibleQty: 2 });
    return r(st(e) === "PLACED" && J(rej) === J(["Wrong SKU", "Wrong bay"]), "PLACED; rejections Wrong SKU, Wrong bay", J({ state: st(e), rej }), "§5: never stored as pending evidence");
  });

  // ---------------- R8 ----------------
  for (const [q, want] of [[0, "PLACED"], [1, "PARTIAL"], [2, "VERIFIED"], [3, "VERIFIED"]]) {
    R.run("R8", `R8-qty-${q}`, `visibleQty ${q} → ${want}`, () => {
      const { e } = mk();
      simTo(e, "PLACED");
      e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: q });
      return r(st(e) === want, want, `${st(e)} '${e.getState().message}'`, "R8: ≥2 verified; 1 PARTIAL; 0 not placed");
    });
  }
  for (const q of [-1, 1.5, "abc", null]) {
    R.run("R8", `R8-qty-junk-${q}`, `visibleQty ${J(q)} never VERIFIED`, () => {
      const { e } = mk();
      simTo(e, "PLACED");
      e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: q });
      return r(st(e) !== "VERIFIED", "not VERIFIED", st(e), "R8");
    });
  }
  R.run("R8", "R8-partial-then-verified", "PARTIAL at +10 s, later check qty 2 at +60 s → VERIFIED", () => {
    const { e } = mk();
    simTo(e, "PLACED");
    const rem = e.getState().restockTask.removalAt;
    e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 1, capturedAt: rem + 10000 });
    const a = st(e);
    e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2, capturedAt: rem + 60000 });
    return r(a === "PARTIAL" && st(e) === "VERIFIED", "PARTIAL → VERIFIED", `${a} → ${st(e)}`, "§5 PLACED→PARTIAL ... a later check can still verify");
  });
  R.run("R8", "R8-partial-then-late", "PARTIAL at +10 s, later qty 2 at +121 s (outside R6 window)", () => {
    const { e } = mk();
    simTo(e, "PLACED");
    const rem = e.getState().restockTask.removalAt;
    e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 1, capturedAt: rem + 10000 });
    e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2, capturedAt: rem + 121000 });
    // Recorded as observation (spec ambiguity), not pass/fail on a bug.
    return r(true, "ambiguous (see report)", `${st(e)} '${e.getState().message}'`, "§5 'a later check can still verify' vs R6 ≤120 s");
  });
  R.run("R8", "R8-partial-then-0", "PARTIAL then a qty 0 check: state stays PARTIAL", () => {
    const { e } = mk();
    simTo(e, "PARTIAL");
    e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 0 });
    return r(st(e) === "PARTIAL", "PARTIAL", st(e), "§5 state machine has no PARTIAL→PLACED edge");
  });
  R.run("R8", "R8-verified-then-qty1", "after VERIFIED, another shelf check with qty 1 must not move the task off VERIFIED", () => {
    const { e } = mk();
    simTo(e, "VERIFIED");
    e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 1 });
    return r(st(e) === "VERIFIED", "VERIFIED (terminal)", st(e), "§5: OPEN → CLAIMED → LOADED → AT_BAY → PLACED → VERIFIED; PLACED→PARTIAL is the only PARTIAL edge");
  });
  R.run("R8", "R8-verified-then-qty2-again", "after VERIFIED, a second passing check logs another VERIFIED event", () => {
    const { e } = mk();
    simTo(e, "VERIFIED");
    const n = e.getState().events.filter((x) => x.type === "shelf-check" && x.accepted === true).length;
    e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2 });
    const m = e.getState().events.filter((x) => x.type === "shelf-check" && x.accepted === true).length;
    return r(true, "observation", `accepted VERIFIED shelf-check events ${n} → ${m}`, "§5");
  });

  // ---------------- Scale tare ----------------
  for (const g of [14, 15, 16, -14, -15, -16, 15.0001]) {
    const want = Math.abs(g) <= 15;
    R.run("SCALE", `tare-${g}`, `recordTare before ${g} g → ok=${want}`, () => {
      const { e } = mk();
      const ev = e.recordTare("before", g);
      return r(ev.accepted === want && (want || e.getRunMeta().runValid === false), `accepted ${want}`, `accepted ${ev.accepted}, runValid ${e.getRunMeta().runValid}`, "Scale health ±15 g");
    });
  }
  R.run("SCALE", "tare-after-fail-invalidates-verified-run", "VERIFIED run then after-tare 16 g → run invalid", () => {
    const { e } = mk();
    e.recordTare("before", 0); simTo(e, "VERIFIED"); e.recordTare("after", 16);
    return r(e.getRunMeta().runValid === false && e.getRunMeta().tareOk === "N", "runValid false, tareOk N", J({ v: e.getRunMeta().runValid, ok: e.getRunMeta().tareOk }), "Scale health: else Recalibrate and run is invalid");
  });

  // ---------------- Wrong-scan matrix ----------------
  const payloads = [
    "ST:TOTE:T01", "ST:TOTE:T02", "ST:SKU:DEMO-CEREAL", "ST:SKU:DEMO-LOOKALIKE", "ST:SKU:DEMO-OATS",
    ...SHELF.map((b) => `ST:BAY:${b}`), "ST:LOC:BACKROOM-01", "ST:LOC:ENDCAP-01",
    "012345678905", "ST:", "ST:FOO:BAR", "ST:TOTE:T99", "ST:SKU:NOT-IN-SEED", "ST:BAY:Z9",
  ];
  const unknownSet = new Set(["012345678905", "ST:", "ST:FOO:BAR", "ST:TOTE:T99", "ST:SKU:NOT-IN-SEED", "ST:BAY:Z9"]);
  const states = ["OPEN", "CLAIMED", "CLAIMED+tote", "CLAIMED+case", "CLAIMED+both", "LOADED", "AT_BAY", "PLACED", "PARTIAL", "VERIFIED"];
  const matrix = [];
  for (const s0 of states) {
    for (const p of payloads) {
      const { e, si } = mk();
      simTo(e, s0);
      const before = e.getState();
      const guideBefore = before.screenGuide;
      const n = evCount(e);
      si.ingest(p, "usb");
      const after = e.getState();
      const evs = newEvents(e, n).filter((x) => x.type === "scan");
      const ev = evs.at(-1);
      const row = { state: s0, payload: p, after: after.restockTask.status, accepted: ev?.accepted, message: ev?.message, guideBefore, guideAfter: after.screenGuide };
      matrix.push(row);
      const base = s0.startsWith("CLAIMED") ? "CLAIMED" : s0;
      const recTote = ["CLAIMED+tote", "CLAIMED+both", "LOADED", "AT_BAY", "PLACED", "PARTIAL", "VERIFIED"].includes(s0);
      const recCase = ["CLAIMED+case", "CLAIMED+both", "LOADED", "AT_BAY", "VERIFIED"].includes(s0);
      // Expected classification from SPEC §5.
      let exp;
      if (unknownSet.has(p)) exp = "unknown";
      else if (p === "ST:TOTE:T01" && base === "CLAIMED" && !recTote) exp = "accepted";
      else if (p === "ST:SKU:DEMO-CEREAL" && base === "CLAIMED" && !recCase) exp = "accepted";
      else if (p === "ST:BAY:B3" && s0 === "LOADED") exp = "accepted";
      else if ((p === "ST:SKU:DEMO-CEREAL" || p === "ST:BAY:B3") && (s0 === "PLACED" || s0 === "PARTIAL")) exp = "accepted";
      else if (p === "ST:TOTE:T01" && recTote) exp = "duplicate";
      else if (p === "ST:SKU:DEMO-CEREAL" && recCase) exp = "duplicate"; // spec example "SKU scan at LOADED" is ambiguous; see report
      else if (p === "ST:BAY:B3" && (s0 === "AT_BAY" || s0 === "VERIFIED")) exp = "duplicate";
      else exp = "rejection";
      let act;
      if (!ev) act = "no-event";
      else if (ev.accepted === true) act = "accepted";
      else if (ev.message === "duplicate") act = "duplicate";
      else if (ev.message === "unknown") act = "unknown";
      else act = "rejection";
      row.expected = exp; row.actual = act;
      const stateOk = exp === "accepted" ? true : after.restockTask.status === before.restockTask.status;
      let guideOk = true;
      if (exp === "rejection") guideOk = after.screenGuide === null;
      if (exp === "duplicate" || exp === "unknown") guideOk = after.screenGuide === guideBefore;
      let msgOk = true;
      if (exp === "rejection" && /LOOKALIKE|OATS/.test(p)) msgOk = ev?.message === "Wrong SKU";
      if (exp === "rejection" && p === "ST:TOTE:T02" && base === "CLAIMED") msgOk = ev?.message === "Wrong tote";
      if (exp === "rejection" && /ST:BAY:(A1|A2|A3|B1|B2)/.test(p) && s0 === "LOADED") msgOk = ev?.message === "Wrong bay";
      R.check("SCAN", `scan-${s0}-${p}`, `ingest ${p} (usb) at ${s0}`, act === exp && stateOk && guideOk && msgOk, {
        expected: `${exp}; state ${exp === "accepted" ? "may advance" : "unchanged"}; guide ${exp === "rejection" ? "cleared" : exp === "accepted" ? "-" : "unchanged"}`,
        actual: `${act} (accepted=${ev?.accepted}, msg='${ev?.message}'); ${before.restockTask.status}→${after.restockTask.status}; guide ${guideBefore}→${after.screenGuide}`,
        spec: "§5 rejection / duplicate / unknown rules; message wording",
      });
    }
  }

  // Engine-direct foreign code (bypassing the input layer) at LOADED
  R.run("SCAN", "engine-direct-foreign-at-LOADED", "engine.scan('012345678905') directly at LOADED: guide behaviour", () => {
    const { e } = mk();
    simTo(e, "LOADED");
    e.scan("012345678905");
    const ev = lastEv(e, (x) => x.type === "scan");
    return r(true, "observation (input layer is the real entry point)", J({ msg: ev.message, guide: e.getState().screenGuide }), "§5 unknown");
  });

  // ---------------- Debounce ----------------
  const deb = (label, steps, wantReach, spec) => R.run("DEBOUNCE", `debounce-${label}`, label, () => {
    const { e, si, clock } = mk();
    simTo(e, "CLAIMED+tote");
    const reached = [];
    for (const [dt, src, p] of steps) {
      clock.advance(dt);
      const n = evCount(e);
      const res = si.ingest(p, src);
      reached.push(!res.skipped && newEvents(e, n).some((x) => x.type === "scan"));
    }
    return r(J(reached) === J(wantReach), J(wantReach), J(reached), spec);
  });
  deb("T01 usb twice within 1499 ms → second dropped, not logged", [[0, "usb", "ST:TOTE:T01"], [1499, "usb", "ST:TOTE:T01"]], [true, false], "identical reads within 1.5 s are one physical scan");
  deb("T01 usb twice 1501 ms apart → both reach engine (2nd is duplicate)", [[0, "usb", "ST:TOTE:T01"], [1501, "usb", "ST:TOTE:T01"]], [true, true], "A read after 1.5 s reaches the engine");
  deb("T01 usb twice exactly 1500 ms apart (boundary, observation)", [[0, "usb", "ST:TOTE:T01"], [1500, "usb", "ST:TOTE:T01"]], [true, true], "boundary: implementation uses < 1500");
  deb("T01 usb then webcam 100 ms later → both reach (keyed by source)", [[0, "usb", "ST:TOTE:T01"], [100, "webcam", "ST:TOTE:T01"]], [true, true], "keyed by (source, code)");
  deb("T02 then T01 usb 100 ms apart → both reach (different codes)", [[0, "usb", "ST:TOTE:T02"], [100, "usb", "ST:TOTE:T01"]], [true, true], "keyed by (source, code)");
  deb("unknown code twice within 1 s → second dropped", [[0, "usb", "0123"], [1000, "usb", "0123"]], [true, false], "debounce at input layer");
  deb("three reads at 0/1000/2000 ms (window measured from last accepted read)", [[0, "usb", "ST:TOTE:T01"], [1000, "usb", "ST:TOTE:T01"], [1000, "usb", "ST:TOTE:T01"]], [true, false, true], "observation: window from last accepted read");
  R.run("DEBOUNCE", "debounce-reset-on-transition", "CLAIMED+both, tote on S1 via scan order: SKU at t, then same SKU 100 ms after a state change reaches engine", () => {
    const { e, si, clock } = mk();
    e.claim(); e.placeTote("S1", "T01");
    si.ingest("ST:SKU:DEMO-CEREAL", "usb");
    clock.advance(100);
    si.ingest("ST:TOTE:T01", "usb"); // → LOADED (state change → reset)
    const s1 = st(e);
    clock.advance(100);
    const n = evCount(e);
    const res = si.ingest("ST:SKU:DEMO-CEREAL", "usb");
    const reached = !res.skipped && newEvents(e, n).some((x) => x.type === "scan");
    return r(s1 === "LOADED" && reached, "LOADED; repeat reaches engine", J({ s1, reached }), "debounce cleared whenever the task state changes");
  });
  R.run("DEBOUNCE", "debounce-reset-on-cancel", "scan T01, cancel, claim, T01 again 200 ms later → reaches engine", () => {
    const { e, si, clock } = mk();
    e.claim(); si.ingest("ST:TOTE:T01", "usb");
    clock.advance(100); e.cancelTask(); e.claim();
    clock.advance(100);
    const n = evCount(e);
    const res = si.ingest("ST:TOTE:T01", "usb");
    const ok = !res.skipped && e.getState().restockTask.scannedTote === "T01" && newEvents(e, n).some((x) => x.type === "scan" && x.accepted === true);
    return r(ok, "reaches engine and is accepted", J({ skipped: res.skipped, scannedTote: e.getState().restockTask.scannedTote }), "including cancel");
  });
  R.run("DEBOUNCE", "debounce-no-reset-without-state-change", "T02 rejected (no state change), T02 again 500 ms later → dropped", () => {
    const { e, si, clock } = mk();
    e.claim(); si.ingest("ST:TOTE:T02", "usb"); clock.advance(500);
    const res = si.ingest("ST:TOTE:T02", "usb");
    return r(res.skipped === true, "skipped", J(res.skipped), "debounce");
  });
  R.run("DEBOUNCE", "debouncer-unit-1500", "createScanDebouncer: accept at 0, 1499 dropped, 1500 accepted", () => {
    let t = 0;
    const d = createScanDebouncer({ now: () => t });
    const a = d.shouldAccept("X", { source: "usb" }); t = 1499; const b = d.shouldAccept("X", { source: "usb" }); t = 1500; const c = d.shouldAccept("X", { source: "usb" });
    return r(a && !b && c, "true,false,true", J([a, b, c]), "within 1.5 s");
  });

  // ---------------- Cancel ----------------
  for (const s0 of ["OPEN", "CLAIMED", "LOADED", "AT_BAY", "PLACED", "PARTIAL", "VERIFIED"]) {
    const allowed = ["CLAIMED", "LOADED", "AT_BAY"].includes(s0);
    for (const guide of [false, true]) {
      R.run("CANCEL", `cancel-${s0}-shelfGuide=${guide}`, `cancel at ${s0} (shelfGuide ${guide}) → ${allowed ? "OPEN" : "refused"}`, () => {
        const { e } = mk({ shelfGuide: guide });
        simTo(e, s0);
        const n = evCount(e);
        e.cancelTask();
        const s = e.getState();
        const tc = newEvents(e, n).find((x) => x.type === "task_cancelled");
        if (allowed) {
          const ok = s.restockTask.status === "OPEN" && s.restockTask.slot === null && !s.cartLeds.S1 && !s.cartLeds.S2 &&
            s.screenGuide === null && Object.values(s.shelfLeds).every((v) => !v) && tc?.accepted === true && tc?.state === s0;
          return r(ok, "OPEN, slot null, LEDs off, guide clear, task_cancelled{accepted:true,state:" + s0 + "}",
            J({ st: s.restockTask.status, slot: s.restockTask.slot, leds: s.cartLeds, guide: s.screenGuide, shelf: s.shelfLeds, tc }), "§5 Cancel");
        }
        return r(s.restockTask.status === s0 && tc?.accepted === false, `${s0} unchanged, logged accepted:false`, J({ st: s.restockTask.status, tc }), "§5 Cancel: not allowed at PLACED or later");
      });
    }
  }
  R.run("CANCEL", "cancel-CLAIMED-with-tote-on-slot", "tote placed at CLAIMED then cancel: re-claim + both scans", () => {
    const { e } = mk();
    e.claim(); e.placeTote("S1", "T01"); e.cancelTask();
    const t01 = e.getState().totes.find((t) => t.toteId === "T01");
    const occ = e.getState().cradle.S1.occupancy;
    e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL");
    return r(true, "observation", J({ afterCancel: { toteSlot: t01.slot, toteStatus: t01.status, S1occupancy: occ }, afterRescan: st(e) }), "§5 Cancel clears the slot assignment");
  });
  R.run("CANCEL", "cancel-then-full-run", "cancel at AT_BAY then a full clean run reaches VERIFIED", () => {
    const { e } = mk();
    simTo(e, "AT_BAY"); e.cancelTask();
    e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); e.scan("ST:BAY:B3"); e.simulateRemoval("S1");
    e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2 });
    return r(st(e) === "VERIFIED", "VERIFIED", `${st(e)} '${e.getState().message}'`, "§5");
  });

  // ---------------- Guide lifecycle ----------------
  for (const guide of [false, true]) {
    R.run("GUIDE", `guide-lifecycle-shelfGuide=${guide}`, `guide on at LOADED/AT_BAY, off at PLACED; shelf LEDs ${guide ? "follow guide" : "never on"}`, () => {
      const { e } = mk({ shelfGuide: guide });
      const trace = [];
      const snap = (lbl) => { const s = e.getState(); trace.push([lbl, s.screenGuide, Object.entries(s.shelfLeds).filter(([, v]) => v).map(([k]) => k).join("")]); };
      simTo(e, "LOADED"); snap("LOADED");
      e.scan("ST:BAY:A2"); snap("wrongbay");
      e.scan("ST:TOTE:T01"); snap("dup");
      e.scan("ST:BAY:B3"); snap("AT_BAY");
      e.simulateRemoval("S1"); snap("PLACED");
      // SPEC: "Guide (screen, or shelf light when enabled)" — with shelfGuide on, the shelf light IS the guide.
      const want = guide
        ? [["LOADED", null, "B3"], ["wrongbay", null, ""], ["dup", null, ""], ["AT_BAY", null, "B3"], ["PLACED", null, ""]]
        : [["LOADED", "B3", ""], ["wrongbay", null, ""], ["dup", null, ""], ["AT_BAY", "B3", ""], ["PLACED", null, ""]];
      return r(J(trace) === J(want), J(want), J(trace), "§5 Guide");
    });
  }
  R.run("GUIDE", "guide-dup-keeps", "LOADED guide on, duplicate T01 keeps guide", () => {
    const { e } = mk(); simTo(e, "LOADED"); e.scan("ST:TOTE:T01");
    return r(e.getState().screenGuide === "B3", "B3", e.getState().screenGuide, "§5 not on a duplicate");
  });
  R.run("GUIDE", "guide-AT_BAY-after-rejection", "AT_BAY, wrong bay A2 clears guide; is there any accepted step that brings it back before PLACED?", () => {
    const { e } = mk(); simTo(e, "AT_BAY"); e.scan("ST:BAY:A2"); const g1 = e.getState().screenGuide; e.scan("ST:BAY:B3"); const g2 = e.getState().screenGuide;
    return r(g1 === null, "cleared on rejection", J({ afterReject: g1, afterB3: g2, B3logged: lastEv(e, (x) => x.type === "scan").message }), "§5 Guide reappears on the next accepted step");
  });
  R.run("GUIDE", "shelfGuide-true-LED-log", "shelfGuide true: every shelf LED change has a led log entry", () => {
    const { e } = mk({ shelfGuide: true });
    let prev = { ...e.getState().shelfLeds };
    const bad = [];
    const ops = [() => e.claim(), () => e.scan("ST:TOTE:T01"), () => e.scan("ST:SKU:DEMO-CEREAL"), () => e.placeTote("S1", "T01"),
      () => e.scan("ST:TOTE:T02"), () => e.scan("ST:BAY:B3"), () => e.scan("ST:BAY:A1"), () => e.cancelTask(),
      () => e.claim(), () => e.scan("ST:TOTE:T01"), () => e.scan("ST:SKU:DEMO-CEREAL"), () => e.placeTote("S1", "T01"), () => e.scan("ST:BAY:B3"), () => e.simulateRemoval("S1")];
    for (const op of ops) {
      const n = evCount(e); op();
      const cur = { ...e.getState().shelfLeds };
      if (J(cur) !== J(prev) && !newEvents(e, n).some((x) => x.type === "led")) bad.push(J(cur));
      prev = cur;
    }
    return r(bad.length === 0, "every change logged", J(bad), "§5: Every LED change ... is written to the event log");
  });

  // ---------------- Event log completeness (happy path) ----------------
  R.run("LOG", "log-happy-path", "§6 milestone sequence: every step logged with timestamp and correct accepted flag", () => {
    const { e } = mk();
    e.recordTare("before", 0);
    e.claim(); e.scan("ST:TOTE:T02"); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01");
    e.scan("ST:BAY:A2"); e.scan("ST:BAY:B3"); e.simulateRemoval("S1"); e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2 }); e.recordTare("after", 0);
    const ev = e.getState().events;
    const want = [
      ["tare", true], ["claim", true], ["scan", false, "Wrong tote"], ["scan", true], ["scan", true], ["loaded", true],
      ["scan", false, "Wrong bay"], ["led", true, "S1 LED on"], ["scan", true], ["removed", true], ["led", true, "leds_off"], ["shelf-check", true, "VERIFIED"], ["tare", true],
    ];
    const missing = want.filter(([t, a, m]) => !ev.some((x) => x.type === t && x.accepted === a && (m == null || x.message === m)));
    const badTs = ev.filter((x) => typeof x.at !== "number" || !Number.isFinite(x.at));
    const nonMono = ev.some((x, i) => i > 0 && x.at < ev[i - 1].at);
    return r(missing.length === 0 && badTs.length === 0 && !nonMono && st(e) === "VERIFIED", "all steps present, numeric monotonic timestamps",
      J({ missing, badTs: badTs.length, nonMono, types: ev.map((x) => `${x.type}:${x.accepted}:${x.message}`) }), "§6 Pass: the event log has each step with timestamps");
  });
  R.run("LOG", "log-csv-roundtrip", "events.csv has one row per event plus header", () => {
    const { e } = mk(); simTo(e, "VERIFIED");
    const csv = e.exportEventsCsv().trim().split("\n");
    return r(csv.length === e.getState().events.length + 1, String(e.getState().events.length + 1), String(csv.length), "§3 Exported to CSV for QA");
  });

  // ---------------- Mid-run disconnect (LIVE) ----------------
  const hw = () => new SwitchableCradle();
  for (const s0 of ["CLAIMED", "CLAIMED+onslot", "LOADED", "AT_BAY"]) {
    R.run("DISCONNECT", `disc-${s0}-held`, `LIVE disconnect at ${s0}: task held, scans/shelf check refused, run invalid`, () => {
      const { e } = mk({ hardware: hw() });
      liveTo(e, s0);
      const base = st(e);
      e.disconnectSerial({ reason: "qa" });
      e.scan("ST:BAY:B3"); e.scan("ST:TOTE:T01");
      e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2 });
      e.ingestSerialEvents([{ t: "unload", bay: 1, g: 0, tote_g: 2500 }]);
      const s = e.getState();
      const cancelOnlyWant = s0 !== "CLAIMED";
      return r(st(e) === base && s.hardware.mode === "HARDWARE LOST" && s.hardware.held && s.hardware.cancelOnly === cancelOnlyWant && e.getRunMeta().runValid === false,
        `${base}, HARDWARE LOST, held, cancelOnly ${cancelOnlyWant}, runValid false`,
        J({ st: st(e), mode: s.hardware.mode, held: s.hardware.held, cancelOnly: s.hardware.cancelOnly, runValid: e.getRunMeta().runValid }), "§1 Mid-run disconnect");
    });
  }
  for (const [g, want] of [[14, true], [15, true], [16, false], [-16, false]]) {
    R.run("DISCONNECT", `disc-CLAIMED-resume-tare-${g}`, `CLAIMED disconnect, reconnect + hello, tare ${g} g → resume=${want}`, () => {
      const { e } = mk({ hardware: hw() });
      liveTo(e, "CLAIMED"); e.disconnectSerial({ reason: "qa" }); e.connectSerial({ fw: "qa" });
      e.resumeZeroCheck({ grams: g });
      const held = e.getState().hardware.held;
      return r(held === !want, `held ${!want}`, `held ${held}`, "§1 resume after reconnect + hello + a passing tare check (±15 g)");
    });
  }
  R.run("DISCONNECT", "disc-CLAIMED-no-hello", "CLAIMED disconnect, tare 0 g reported WITHOUT reconnect → still held", () => {
    const { e } = mk({ hardware: hw() });
    liveTo(e, "CLAIMED"); e.disconnectSerial({ reason: "qa" });
    e.resumeZeroCheck({ grams: 0 });
    return r(e.getState().hardware.held === true, "held", J(e.getState().hardware.held), "§1 reconnect + hello");
  });
  R.run("DISCONNECT", "disc-CLAIMED-resume-then-verified", "CLAIMED disconnect → resume → finish LIVE → VERIFIED, runValid stays false", () => {
    const { e } = mk({ hardware: hw() });
    liveTo(e, "CLAIMED"); e.disconnectSerial({ reason: "qa" }); e.connectSerial({ fw: "qa" }); e.resumeZeroCheck({ grams: 0 });
    e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.ingestSerialEvents([{ t: "load", bay: 1, g: 2500 }]); e.scan("ST:BAY:B3");
    e.ingestSerialEvents([{ t: "unload", bay: 1, g: 0, tote_g: 2500 }]); e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2 });
    return r(st(e) === "VERIFIED" && e.getRunMeta().runValid === false, "VERIFIED, runValid false", J({ st: st(e), v: e.getRunMeta().runValid }), "§1 run is invalid for scoring");
  });
  R.run("DISCONNECT", "disc-CLAIMED-resume-bad-S2", "CLAIMED disconnect, reconnect, zero_report S1=0 g ok, S2=500 g (way off) in the same batch", () => {
    const { e } = mk({ hardware: hw() });
    liveTo(e, "CLAIMED"); e.disconnectSerial({ reason: "qa" }); e.connectSerial({ fw: "qa" });
    e.ingestSerialEvents([{ t: "zero_report", bay: 1, g: 0, limit_g: 15, ok: true }, { t: "zero_report", bay: 2, g: 500, limit_g: 15, ok: false }]);
    const held = e.getState().hardware.held;
    return r(held === true, "held (S2 fails ±15 g tare)", `held ${held}, msg '${e.getState().message}'`, "Scale health: unloaded reading must be within ±15 g of tare; §1 tare check runs on empty slots");
  });
  R.run("DISCONNECT", "disc-PLACED-endrun-bad-S2", "PLACED LIVE disconnect, VERIFIED, reconnect, zero_report S1=0 ok + S2=500 g in one batch → run must not be valid", () => {
    const { e } = mk({ hardware: hw() });
    liveTo(e, "PLACED"); e.disconnectSerial({ reason: "qa" });
    e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2 });
    e.connectSerial({ fw: "qa" });
    e.ingestSerialEvents([{ t: "zero_report", bay: 1, g: 0, limit_g: 15, ok: true }, { t: "zero_report", bay: 2, g: 500, limit_g: 15, ok: false }]);
    const v = e.getRunMeta().runValid;
    return r(v !== true, "runValid not true (S2 is 500 g off tare)", `runValid ${J(v)}`, "Scale health: unloaded reading must be within ±15 g of tare before and after each run; else ... run is invalid for scoring");
  });
  R.run("DISCONNECT", "disc-PLACED-endrun-bad-S2-first", "same, but S2=500 g listed first", () => {
    const { e } = mk({ hardware: hw() });
    liveTo(e, "PLACED"); e.disconnectSerial({ reason: "qa" });
    e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2 });
    e.connectSerial({ fw: "qa" });
    e.ingestSerialEvents([{ t: "zero_report", bay: 2, g: 500, limit_g: 15, ok: false }, { t: "zero_report", bay: 1, g: 0, limit_g: 15, ok: true }]);
    const v = e.getRunMeta().runValid;
    return r(v === false, "runValid false", `runValid ${J(v)}`, "Scale health");
  });
  R.run("DISCONNECT", "sim-mode-disconnect-mid-run", "SIMULATED run at AT_BAY, POST hardware/disconnect (no cart ever connected): LED/state consistency", () => {
    const { e } = mk({ hardware: hw() });
    simTo(e, "AT_BAY");
    const n = evCount(e);
    e.disconnectSerial({ reason: "qa" });
    const a = { engineLeds: e.getState().cartLeds, hwLeds: { S1: e.hardware.getLeds().S1, S2: e.hardware.getLeds().S2 }, st: st(e), logged: newEvents(e, n).map((x) => x.type + ":" + x.message) };
    e.simulateRemoval("S1");
    const b = { st: st(e), msg: e.getState().message, engineLeds: e.getState().cartLeds };
    return r(J(a.engineLeds) === J(a.hwLeds) && b.st === "PLACED", "cart LED view matches hardware and the lift still completes R5 (or the call is refused/logged)", J({ a, b }), "§5 Every LED change ... is written to the event log; §1 SIMULATED mode is chosen per run");
  });
  R.run("DISCONNECT", "serial-events-while-not-live", "no cart ever connected (SIMULATED), AT_BAY: POST hardware/events unload → is it accepted as R5 and logged as source serial?", () => {
    const { e } = mk({ hardware: hw() });
    simTo(e, "AT_BAY");
    e.ingestSerialEvents([{ t: "unload", bay: 1, g: 0, tote_g: 2500 }]);
    const rem = lastEv(e, (x) => x.type === "removed");
    return r(!(st(e) === "PLACED" && rem?.source === "serial" && e.getState().hardware.mode === "SIMULATED"), "serial events refused (or not labelled serial) while no cart is connected",
      J({ st: st(e), source: rem?.source, mode: e.getState().hardware.mode }), "§1 if no port is connected the app stays on CradleSimulator and labels hardware SIMULATED");
  });
  R.run("DISCONNECT", "disc-CLAIMED-resume-single-unstable-sample", "CLAIMED disconnect, reconnect, one unstable weight sample 5 g → resume? (observation)", () => {
    const { e } = mk({ hardware: hw() });
    liveTo(e, "CLAIMED"); e.disconnectSerial({ reason: "qa" }); e.connectSerial({ fw: "qa" });
    e.ingestSerialEvents([{ t: "weight", bay: 1, g: 5, stable: false }]);
    return r(true, "observation", `held ${e.getState().hardware.held}`, "§1 a passing tare check (±15 g)");
  });
  for (const s0 of ["LOADED", "AT_BAY"]) {
    R.run("DISCONNECT", `disc-${s0}-reconnect-tare-still-cancel-only`, `${s0} disconnect, reconnect + passing tare → still cancel-only (no resume)`, () => {
      const { e } = mk({ hardware: hw() });
      liveTo(e, s0); e.disconnectSerial({ reason: "qa" }); e.connectSerial({ fw: "qa" }); e.resumeZeroCheck({ grams: 0 });
      e.scan("ST:BAY:B3"); e.ingestSerialEvents([{ t: "unload", bay: 1, g: 0, tote_g: 2500 }]);
      return r(st(e) === s0 && e.getState().hardware.held, `${s0}, held`, J({ st: st(e), held: e.getState().hardware.held }), "§1 the only allowed action is cancel");
    });
    R.run("DISCONNECT", `disc-${s0}-cancel-then-sim-weights`, `${s0} LIVE disconnect → cancel → can simulated weights now satisfy R5 for the same task?`, () => {
      const { e } = mk({ hardware: hw() });
      liveTo(e, s0); e.disconnectSerial({ reason: "qa" }); e.cancelTask();
      const afterCancel = { st: st(e), mode: e.getState().hardware.mode };
      e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); e.scan("ST:BAY:B3"); e.simulateRemoval("S1");
      e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2 });
      const removed = e.getState().events.filter((x) => x.type === "removed" && x.accepted === true).at(-1);
      return r(!(removed && removed.source === "sim"), "no R5 from simulated weights for this task; restart from CLAIMED after reconnect + empty-slot tare",
        J({ afterCancel, final: st(e), removedSource: removed?.source, runValid: e.getRunMeta().runValid, taskId: e.getState().restockTask.id }),
        "§1: once a task has used LIVE hardware, simulated weight events can never satisfy R5 for that task ... the tare check runs on empty slots after reconnect, and the task restarts from CLAIMED");
    });
  }
  for (const s0 of ["PLACED", "PARTIAL"]) {
    for (const [label, after, want] of [["tare-ok", (e) => { e.connectSerial({ fw: "qa" }); e.resumeZeroCheck({ grams: 0 }); }, true],
      ["tare-16", (e) => { e.connectSerial({ fw: "qa" }); e.resumeZeroCheck({ grams: 16 }); }, false],
      ["never-reconnect", (e) => { e.endRun(); }, false]]) {
      R.run("DISCONNECT", `disc-${s0}-${label}`, `LIVE disconnect at ${s0}: shelf check finishes; end-of-run ${label} → runValid ${want}`, () => {
        const { e } = mk({ hardware: hw() });
        liveTo(e, s0); e.disconnectSerial({ reason: "qa" });
        const held = e.getState().hardware.held;
        e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2 });
        const s1 = st(e);
        after(e);
        return r(!held && s1 === "VERIFIED" && e.getRunMeta().runValid === want, `not held, VERIFIED, runValid ${want}`,
          J({ held, s1, runValid: e.getRunMeta().runValid }), "§1 At PLACED or PARTIAL ... run stays valid only if the end-of-run tare check passes after reconnect");
      });
    }
  }
  R.run("DISCONNECT", "sim-weight-after-live", "LIVE LOADED: simulated place/lift/samples all refused", () => {
    const { e } = mk({ hardware: hw() });
    liveTo(e, "AT_BAY");
    e.simulateRemoval("S1"); e.applyLoadSamples("S1", Array.from({ length: 10 }, () => ({ grams: 0 }))); e.placeTote("S2", "T02");
    return r(st(e) === "AT_BAY", "AT_BAY", st(e), "§1 simulated weight events can never satisfy R5");
  });
  R.run("MODE", "mode-switch-sim-to-live-mid-run", "SIM run at LOADED then connectSerial → refused, stays SIMULATED", () => {
    const { e } = mk({ hardware: hw() });
    simTo(e, "LOADED"); e.connectSerial({ fw: "qa" });
    const s = e.getState();
    return r(s.hardware.mode === "SIMULATED" && st(e) === "LOADED" && lastEv(e, (x) => x.type === "serial")?.accepted === false, "refused, SIMULATED", J({ mode: s.hardware.mode, st: st(e) }), "§1 never switched to mid-run");
  });
  for (const s0 of ["CLAIMED", "AT_BAY", "PLACED", "PARTIAL"]) {
    R.run("MODE", `mode-switch-sim-${s0}`, `SIM run at ${s0}, connectSerial → refused`, () => {
      const { e } = mk({ hardware: hw() });
      simTo(e, s0); e.connectSerial({ fw: "qa" });
      return r(e.getState().hardware.mode === "SIMULATED" && st(e) === s0, "SIMULATED", e.getState().hardware.mode, "§1");
    });
  }
  R.run("MODE", "mode-live-to-sim-mid-run", "LIVE run at LOADED then plain disconnect → HARDWARE LOST (not silently SIMULATED)", () => {
    const { e } = mk({ hardware: hw() });
    liveTo(e, "LOADED"); e.disconnectSerial({});
    return r(e.getState().hardware.mode === "HARDWARE LOST", "HARDWARE LOST", e.getState().hardware.mode, "§1");
  });

  // ---------------- Shelf lights never on (default) ----------------
  R.run("LIGHTS", "no-shelf-light-full-matrix", "shelfGuide false: across all scan-matrix and cancel cases no shelf light, no shelf led command", () => {
    let bad = 0;
    for (const s0 of states) for (const p of payloads) {
      const { e, si } = mk(); simTo(e, s0); si.ingest(p, "usb"); e.cancelTask();
      const s = e.getState();
      if (Object.values(s.shelfLeds).some(Boolean) || s.events.some((x) => x.type === "led" && /"slot":"(A[123]|B[123])"/.test(String(x.payload)))) bad++;
    }
    return r(bad === 0, "0 violations", String(bad), "§1 ST-M1 fails if any turns on");
  });

  return { matrix };
}
