// Rendered-text scan: every all-caps word of 3+ letters that a visitor can see in each view (landing included).
// Usage: node qa-site/caps-rendered.mjs [baseUrl]
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || import.meta.url);
const { chromium } = require("playwright");
const base = process.argv[2] || "http://127.0.0.1:4173/";
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ["--no-proxy-server", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const ALLOW = /^(QR|LED|LEDS|SKU|SKUS|ESP32|HX711|USB|CSV|CAD|R[1-8]|T0[12]|S[12]|[AB][1-3]|PCK|RST|SPEC|MVP|CT|AM|PM|OPEN|CLAIMED|LOADED|AT_BAY|PLACED|PARTIAL|VERIFIED)$/;
const VIEWS = ["landing", "picker", "stocker", "twin", "runner", "shelf", "lab", "fool"];
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
const page = await ctx.newPage();
await page.goto(base, { waitUntil: "load" });
await page.waitForTimeout(1000);
for (const view of VIEWS) {
  if (view !== "landing") { await page.evaluate((v) => { location.hash = "#" + v; }, view); await page.waitForTimeout(view === "twin" ? 3000 : 700); }
  const words = await page.evaluate(() => {
    const seen = {};
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || el.closest("script, style, canvas, [hidden], .hidden")) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      const text = cs.textTransform === "uppercase" ? n.textContent.toUpperCase() : n.textContent;
      for (const m of text.matchAll(/\b[A-Z][A-Z_0-9-]{2,}\b/g)) seen[m[0]] = (seen[m[0]] ?? 0) + 1;
    }
    return seen;
  });
  const bad = Object.entries(words).filter(([w]) => !w.split("-").every((p) => ALLOW.test(p) || /^\d+$/.test(p) || /^ST$|^TOTE$|^BAY$|^LOC$|^SKU$|^DEMO$/.test(p)));
  console.log(`${view.padEnd(8)} ${bad.length ? bad.map(([w, n]) => `${w}x${n}`).join(" ") : "none"}`);
}
await browser.close();
