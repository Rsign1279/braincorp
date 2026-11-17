// In-memory shelfGuide:true probe (config/rules.json untouched). Not a scored mode.
const ROOT = process.env.ST_ROOT;
const { createEngine } = await import(`${ROOT}/app/lib/engine.mjs`);
const { createClock } = await import(`${ROOT}/app/lib/clock.mjs`);
const { readFileSync } = await import("node:fs");
const rules = { ...JSON.parse(readFileSync(`${ROOT}/config/rules.json`, "utf8")), shelfGuide: true };
const mk = () => { const c = createClock(); c.freeze(1e12); return createEngine({ clock: c, rules }); };
const on = (e) => Object.entries(e.getState().shelfLeds).filter(([, v]) => v).map(([k]) => k);
let e = mk();
e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01");
console.log("LOADED shelf on:", on(e));
e.scan("ST:TOTE:T02"); console.log("after Wrong tote at LOADED:", e.getState().message, on(e));
e.scan("ST:BAY:B3"); console.log("AT_BAY shelf on:", on(e));
e.cancelTask(); console.log("after cancel at AT_BAY:", e.getState().restockTask.status, on(e));
e = mk(); e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); e.scan("ST:BAY:B3"); e.simulateRemoval("S1");
console.log("PLACED shelf on:", on(e));
// F4 follow-up (default rules): wrong QR during the shelf check is logged accepted:true. Does the check still reject?
const mk2 = () => { const c = createClock(); c.freeze(1e12); return createEngine({ clock: c }); };
e = mk2(); e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); e.scan("ST:BAY:B3"); e.simulateRemoval("S1");
e.scan("ST:SKU:DEMO-CEREAL"); e.scan("ST:BAY:A2");
const last = e.getState().events.at(-1);
console.log("default rules, ST:BAY:A2 at PLACED log:", JSON.stringify({ rule: last.rule, accepted: last.accepted, message: last.message }));
e.shelfCheck({ visibleQty: 2 }); console.log("then shelf check qty 2:", e.getState().restockTask.status, e.getState().message);
