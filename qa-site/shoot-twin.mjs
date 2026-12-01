// 3D twin card in the states seed, LOADED, flight and VERIFIED at four widths, plus a wheel-scroll probe.
// Usage: node qa-site/shoot-twin.mjs <outDir> [baseUrl]   (needs a running preview and playwright)
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || import.meta.url);
const { chromium } = require("playwright");
const out = process.argv[2];
const base = process.argv[3] || "http://127.0.0.1:4173/";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ["--no-proxy-server", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const WIDTHS = (process.env.WIDTHS ? process.env.WIDTHS.split(",").map(Number) : [390, 768, 1024, 1440]).map((w) => [w, w < 600 ? 844 : w < 900 ? 1024 : w < 1200 ? 768 : 900]);
const post = (page, path, body) =>
  page.evaluate(([p, b]) => fetch(p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b ?? {}) }).then((r) => r.json()), [path, body]);
for (const [w, h] of WIDTHS) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "#twin", { waitUntil: "load" });
  await page.waitForTimeout(1500);
  await post(page, "/api/reset");
  await page.evaluate(() => location.reload());
  await page.waitForTimeout(3500);
  const stage = page.locator(".twin3d-stage");
  const shot = async (name) => {
    await page.locator(".twin3d").scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await page.locator(".twin3d").screenshot({ path: `${out}/${w}-3d-${name}.png` });
  };
  const settle = async (ms = 1800) => { await page.evaluate(() => globalThis.StockTraceUI?.refresh?.()); await page.waitForTimeout(ms); };
  await shot("seed");
  const b3 = await page.evaluate(() => [...document.querySelectorAll(".twin3d-bay")].map((e) => e.textContent.replace(/\s+/g, " ").trim()));
  console.log(w, "seed bay labels:", JSON.stringify(b3));
  await post(page, "/api/claim"); await post(page, "/api/scan", { payload: "ST:TOTE:T01", source: "sim" });
  await post(page, "/api/scan", { payload: "ST:SKU:DEMO-CEREAL", source: "sim" });
  await post(page, "/api/place", { slot: "S1", toteId: "T01" });
  await settle(2600);
  await shot("LOADED");
  await post(page, "/api/scan", { payload: "ST:BAY:B3", source: "sim" });
  await settle(1800);
  await shot("AT_BAY");
  await post(page, "/api/remove", { slot: "S1", dropFraction: 1 });
  await settle(600);
  await shot("flight-1");
  await page.waitForTimeout(1000);
  await shot("flight-2");
  await page.waitForTimeout(1500);
  await shot("flight-3");
  await post(page, "/api/shelf-check", { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2, skuDecoded: true, bayDecoded: true });
  await settle(3500);
  await shot("VERIFIED");
  const labels = await page.evaluate(() => [...document.querySelectorAll(".twin3d-bay")].map((e) => e.textContent.replace(/\s+/g, " ").trim()));
  console.log(w, "verified bay labels:", JSON.stringify(labels));
  const box = await stage.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const before = await page.evaluate(() => scrollY);
  await page.mouse.wheel(0, 240);
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => scrollY);
  console.log(w, "wheel over canvas moved page by", after - before, "px; page errors:", errors.length ? errors.join("|") : "none");
  await ctx.close();
}
await browser.close();
