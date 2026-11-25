// Randomized fuzz with fixed seeds. Shadow-checks invariants after every op.
import { mk, rng, STATES, SHELF } from "./lib.mjs";

const PAYLOADS = ["ST:TOTE:T01", "ST:TOTE:T02", "ST:SKU:DEMO-CEREAL", "ST:SKU:DEMO-LOOKALIKE", "ST:SKU:DEMO-OATS",
  ...SHELF.map((b) => `ST:BAY:${b}`), "ST:LOC:BACKROOM-01", "ST:LOC:ENDCAP-01", "012345678905", "ST:TOTE:T99", "ST:FOO:BAR", ""];
const ALLOWED = new Set(["OPEN>CLAIMED", "CLAIMED>LOADED", "LOADED>AT_BAY", "AT_BAY>PLACED", "PLACED>VERIFIED", "PLACED>PARTIAL",
  "PARTIAL>VERIFIED", "CLAIMED>OPEN", "LOADED>OPEN", "AT_BAY>OPEN"]);

export function runFuzz({ seeds, steps = 80, live = false, shelfGuide = false, guided = 0, debug = false }) {
  const violations = [];
  const counts = { runs: 0, ops: 0, verified: 0, partial: 0, placed: 0, exceptions: 0, transitions: {} };
  for (const seed of seeds) {
    counts.runs++;
    const R = rng(seed);
    const pickOne = (a) => a[Math.floor(R() * a.length)];
    const { e, si, clock } = mk({ shelfGuide });
    if (live) e.connectSerial({ fw: "fuzz" });
    // shadow evidence for the current attempt
    let ev = { tote: false, sku: false, bay: false, removed: false };
    const trace = [];
    let prevLeds = JSON.stringify(e.getState().cartLeds);
    let prevShelf = JSON.stringify(e.getState().shelfLeds);
    for (let i = 0; i < steps; i++) {
      counts.ops++;
      const before = e.getState();
      const prev = before.restockTask.status;
      const removalAt = before.restockTask.removalAt;
      const nEv = before.events.length;
      const k = R();
      let op, closeOk = null;
      try {
        if (guided && R() < guided) {
          const t = before.restockTask; const lit = before.cartLeds.S1 ? "S1" : before.cartLeds.S2 ? "S2" : null;
          if (prev === "OPEN") { op = "g:claim"; e.claim(); }
          else if (prev === "CLAIMED" && !t.scannedTote) { op = "g:ingest(T01)"; si.ingest("ST:TOTE:T01", pickOne(["usb", "webcam"])); }
          else if (prev === "CLAIMED" && !t.scannedCase) { op = "g:ingest(SKU)"; si.ingest("ST:SKU:DEMO-CEREAL", pickOne(["usb", "webcam"])); }
          else if (prev === "CLAIMED") {
            const slot = pickOne(["S1", "S2"]);
            if (live) { op = `g:serial(load ${slot})`; e.ingestSerialEvents([{ t: "load", bay: slot === "S1" ? 1 : 2, g: 2500 }]); }
            else { op = `g:place(${slot},T01)`; e.placeTote(slot, "T01"); }
          }
          else if (prev === "LOADED") { op = "g:ingest(B3)"; si.ingest("ST:BAY:B3", pickOne(["usb", "webcam"])); }
          else if (prev === "AT_BAY") {
            const slot = lit ?? t.slot ?? "S1";
            if (live) { op = `g:serial(unload ${slot})`; e.ingestSerialEvents([{ t: "unload", bay: slot === "S1" ? 1 : 2, g: 0, tote_g: 2500 }]); }
            else { op = `g:remove(${slot})`; e.simulateRemoval(slot); }
          }
          else if (prev === "PLACED" || prev === "PARTIAL") {
            const input = { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: pickOne([1, 2, 2, 3]) };
            op = `g:check(${JSON.stringify(input)})`;
            const capT = clock.now() + 1000;
            closeOk = removalAt != null && capT > removalAt && capT - removalAt <= 120000 && input.visibleQty >= 2;
            e.shelfCheck(input);
          }
          else { op = "g:noop-verified"; e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: pickOne([0, 1, 2]) }); closeOk = false; }
        } else if (k < 0.06) { op = "claim"; e.claim(); }
        else if (k < 0.40) {
          const p = pickOne(PAYLOADS); const src = pickOne(["usb", "webcam", "sim"]);
          op = `ingest(${p},${src})`; si.ingest(p, src);
        } else if (k < 0.50) { op = "advance"; clock.advance(pickOne([100, 900, 1499, 1500, 1501, 30000, 119000, 120000, 121000])); continue_(); }
        else if (k < 0.60) {
          if (live) {
            const t = pickOne(["load", "unload", "wrong_slot", "weight", "zero_report"]);
            const bay = pickOne([1, 2]);
            const evt = t === "weight" ? { t, bay, g: pickOne([0, 5, 16, 2500]), stable: R() < 0.5 } : t === "zero_report" ? { t, bay, g: pickOne([0, 14, 16]), limit_g: 15, ok: true } : { t, bay, g: t === "load" ? 2500 : 0, tote_g: 2500 };
            op = `serial(${JSON.stringify(evt)})`; e.ingestSerialEvents([evt]);
          } else { const s = pickOne(["S1", "S2"]); const t = pickOne(["T01", "T02"]); op = `place(${s},${t})`; e.placeTote(s, t); }
        } else if (k < 0.70) {
          const s = pickOne(["S1", "S2"]); const df = pickOne([0.3, 0.59, 0.6, 0.61, 1]); const n = pickOne([5, 9, 10, 12]);
          op = `remove(${s},${df},${n})`; e.simulateRemoval(s, { dropFraction: df, sampleCount: n });
        } else if (k < 0.82) {
          const input = { bayId: pickOne(["B3", "B3", "A2", "A1", undefined]), sku: pickOne(["DEMO-CEREAL", "DEMO-CEREAL", "DEMO-LOOKALIKE", undefined]),
            visibleQty: pickOne([0, 1, 2, 3, -1]) };
          if (R() < 0.15) input.skuDecoded = false;
          if (R() < 0.15) input.bayDecoded = false;
          const offs = pickOne([null, null, -1000, 0, 1000, 119000, 120000, 120001, 121000]);
          if (offs != null && removalAt != null) input.capturedAt = removalAt + offs;
          op = `check(${JSON.stringify(input)})`;
          // independent oracle of a legal close
          const pend = before.restockTask.pendingCheck ?? {};
          const sku = input.sku ?? pend.sku, bay = input.bayId ?? pend.bayId;
          const skuDec = input.skuDecoded ?? pend.skuDecoded ?? input.sku != null;
          const bayDec = input.bayDecoded ?? pend.bayDecoded ?? input.bayId != null;
          const cap = input.capturedAt; // when absent engine advances clock 1 s → within window if removalAt within 119 s
          const capT = cap ?? (clock.now() + 1000);
          closeOk = (prev === "PLACED" || prev === "PARTIAL") && removalAt != null && capT > removalAt && capT - removalAt <= 120000 &&
            skuDec && bayDec && sku === "DEMO-CEREAL" && bay === "B3" && Number(input.visibleQty) >= 2;
          e.shelfCheck(input);
        } else if (k < 0.90) { op = "cancel"; e.cancelTask(); }
        else if (k < 0.94) { op = "tare"; e.recordTare(pickOne(["before", "after"]), pickOne([0, 14, 15, 16])); }
        else if (live && k < 0.97) { op = "disconnect"; e.disconnectSerial({ reason: "fuzz" }); }
        else if (live) { op = "connect+zero"; e.connectSerial({ fw: "fuzz" }); e.resumeZeroCheck({ grams: pickOne([0, 14, 16]) }); }
        else { op = "claim"; e.claim(); }
      } catch (err) {
        counts.exceptions++;
        violations.push({ seed, step: i, kind: "exception", op, detail: String(err.stack ?? err).split("\n").slice(0, 3).join(" | "), trace: trace.slice(-12) });
        break;
      }
      function continue_() {}
      const s = e.getState();
      const next = s.restockTask.status;
      if (debug) console.log(i, op, next, JSON.stringify(s.cartLeds), JSON.stringify(e.hardware.getLeds?.()), s.hardware.mode, JSON.stringify(s.events.slice(nEv).map((x) => x.type + ":" + x.message)));
      trace.push(`${op} → ${next}`);
      const fresh = s.events.slice(nEv);
      for (const x of fresh) {
        if (x.type === "scan" && x.accepted === true) {
          if (x.payload === "ST:TOTE:T01") ev.tote = true;
          else if (x.payload === "ST:SKU:DEMO-CEREAL" && (x.state === "CLAIMED" || x.state === "LOADED")) ev.sku = true;
          else if (x.payload === "ST:BAY:B3" && x.state === "AT_BAY") ev.bay = true;
        }
        if (x.type === "loaded" && x.accepted === true) { ev.tote = true; ev.sku = true; }
        if (x.type === "removed" && x.accepted === true && prev === "AT_BAY") ev.removed = true;
      }
      if (!STATES.includes(next)) violations.push({ seed, step: i, kind: "bad-state", op, detail: next, trace: trace.slice(-12) });
      if (prev !== next) {
        const key = `${prev}>${next}`;
        counts.transitions[key] = (counts.transitions[key] ?? 0) + 1;
        if (!ALLOWED.has(key) && op !== "reset") violations.push({ seed, step: i, kind: "illegal-transition", op, detail: key, trace: trace.slice(-12) });
        if (next === "VERIFIED") {
          counts.verified++;
          if (!(ev.tote && ev.sku && ev.bay && ev.removed && closeOk)) violations.push({ seed, step: i, kind: "false-close", op, detail: JSON.stringify({ ev, closeOk }), trace: trace.slice(-12) });
        }
        if (next === "PARTIAL") counts.partial++;
        if (next === "PLACED") counts.placed++;
        if (next === "OPEN" || next === "CLAIMED" && prev === "OPEN") ev = { tote: false, sku: false, bay: false, removed: false };
      }
      if (!shelfGuide && (Object.values(s.shelfLeds).some(Boolean) || fresh.some((x) => x.type === "led" && /"slot":"(A[123]|B[123])"/.test(String(x.payload)))))
        violations.push({ seed, step: i, kind: "shelf-light-on", op, detail: JSON.stringify(s.shelfLeds), trace: trace.slice(-12) });
      const leds = JSON.stringify(s.cartLeds); const shelf = JSON.stringify(s.shelfLeds);
      if ((leds !== prevLeds || shelf !== prevShelf) && !fresh.some((x) => x.type === "led"))
        violations.push({ seed, step: i, kind: "led-change-not-logged", op, detail: `${prevLeds}→${leds} ${prevShelf}→${shelf}`, trace: trace.slice(-12) });
      prevLeds = leds; prevShelf = shelf;
      for (const x of fresh) if (x.type === "scan" && x.accepted === true && !["ST:TOTE:T01", "ST:SKU:DEMO-CEREAL", "ST:BAY:B3"].includes(x.payload))
        violations.push({ seed, step: i, kind: "wrong-accept", op, detail: JSON.stringify(x), trace: trace.slice(-12) });
    }
  }
  return { counts, violations };
}
