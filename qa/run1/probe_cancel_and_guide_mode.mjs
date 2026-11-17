import { createEngine } from "/tmp/st-ad72dc6/app/lib/engine.mjs";
import { createClock } from "/tmp/st-ad72dc6/app/lib/clock.mjs";
import { readFileSync } from "node:fs";
const rules = JSON.parse(readFileSync("/tmp/st-ad72dc6/config/rules.json","utf8"));
const mk = (r=rules)=>{const c=createClock();c.freeze(1e12);return createEngine({clock:c,rules:r});};
let e = mk();
e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1","T01"); e.scan("ST:BAY:B3");
e.cancelTask(); let s=e.getState(); console.log("cancel@AT_BAY:", s.restockTask.status, s.cartLeds);
e.scan("ST:BAY:B3"); s=e.getState(); console.log("rescan B3:", s.restockTask.status, s.cartLeds, s.message);
e.simulateRemoval("S1"); s=e.getState(); console.log("lift S1:", s.restockTask.status, s.message);
// in-memory shelfGuide:true (config file untouched) to size the wrong-tote path
e = mk({...rules, shelfGuide:true});
e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1","T01");
console.log("guide mode LOADED shelfLeds on:", Object.entries(e.getState().shelfLeds).filter(([k,v])=>v).map(([k])=>k));
e.scan("ST:TOTE:T02"); s=e.getState();
console.log("guide mode after Wrong tote:", s.message, Object.entries(s.shelfLeds).filter(([k,v])=>v).map(([k])=>k));
