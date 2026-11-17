// Run 3 probes. In-memory rules only, config/rules.json untouched.
const ROOT = process.env.ST_ROOT;
const { createEngine } = await import(`${ROOT}/app/lib/engine.mjs`);
const { createClock } = await import(`${ROOT}/app/lib/clock.mjs`);
const { readFileSync } = await import("node:fs");
const base = JSON.parse(readFileSync(`${ROOT}/config/rules.json`, "utf8"));
const mk = (r = base) => { const c = createClock(); c.freeze(1e12); return createEngine({ clock: c, rules: r }); };
const on = (e) => Object.entries(e.getState().shelfLeds).filter(([, v]) => v).map(([k]) => k);
const ledLines = (e) => e.getState().events.filter((x) => x.type === "led" && /"slot":"[AB]/.test(x.payload)).map((x) => x.payload);
// 1. shelfGuide:true probe: duplicate keeps the light, rejection clears it, next accepted step relights.
let e = mk({ ...base, shelfGuide: true });
e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01");
console.log("guide mode LOADED:", on(e));
e.scan("ST:TOTE:T01"); console.log("guide mode dup T01 at LOADED:", e.getState().message, on(e));
e.scan("ST:BAY:A2"); console.log("guide mode Wrong bay at LOADED:", e.getState().message, on(e));
e.scan("ST:SKU:DEMO-CEREAL"); console.log("guide mode dup case after rejection:", e.getState().message, on(e));
e.scan("ST:BAY:B3"); console.log("guide mode B3 -> AT_BAY:", e.getState().restockTask.status, on(e));
e.scan("ST:BAY:B3"); console.log("guide mode dup B3 at AT_BAY:", e.getState().message, on(e));
e.simulateRemoval("S1"); console.log("guide mode PLACED:", on(e), "shelf led lines:", ledLines(e).length);
// 2. Wrong SKU in the shelf-check input (not a scan): what reason is logged?
e = mk();
e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); e.scan("ST:BAY:B3"); e.simulateRemoval("S1");
const r = e.getState().restockTask.removalAt;
e.shelfCheck({ bayId: "B3", sku: "DEMO-LOOKALIKE", visibleQty: 2, capturedAt: r + 5000 });
let last = e.getState().events.at(-1);
console.log("check input sku=DEMO-LOOKALIKE:", JSON.stringify({ type: last.type, rule: last.rule, accepted: last.accepted, message: last.message }), e.getState().restockTask.status);
e.shelfCheck({ bayId: "A2", sku: "DEMO-CEREAL", visibleQty: 2, capturedAt: r + 6000 });
last = e.getState().events.at(-1);
console.log("check input bay=A2:", JSON.stringify({ type: last.type, rule: last.rule, accepted: last.accepted, message: last.message }), e.getState().restockTask.status);
