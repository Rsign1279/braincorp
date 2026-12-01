// Screenshots of every main view at four widths. Usage: node qa-site/shoot.mjs <outDir> [baseUrl]
// Needs a running preview (npm run preview) and playwright (npm i --no-save playwright).
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || import.meta.url);
const { chromium } = require("playwright");
const out = process.argv[2];
const base = process.argv[3] || "http://127.0.0.1:4173/";
mkdirSync(out + "/slices", { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ["--no-proxy-server", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const WIDTHS = (process.env.WIDTHS ? process.env.WIDTHS.split(",").map(Number) : [390, 768, 1024, 1440]).map((w) => [w, w < 600 ? 844 : w < 900 ? 1024 : w < 1200 ? 768 : 900]);
const PANELS = ["hero", "stream", "form", "shaped", "verify"];
const VIEWS = ["picker", "stocker", "twin", "runner", "shelf", "lab", "fool"];
for (const [w, h] of WIDTHS) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.goto(base, { waitUntil: "load" });
  await page.waitForTimeout(1200);
  for (const name of PANELS) {
    await page.evaluate((n) => {
      const el = document.querySelector(`.panel.${n}`);
      window.scrollTo(0, el.getBoundingClientRect().top + scrollY);
    }, name);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${out}/${w}-landing-${name}.png` });
  }
  for (const view of VIEWS) {
    await page.evaluate((v) => { location.hash = "#" + v; }, view);
    await page.waitForTimeout(view === "twin" ? 3500 : 900);
    await page.evaluate(() => {
      const el = document.getElementById("console");
      window.scrollTo(0, el.getBoundingClientRect().top + scrollY);
    });
    await page.waitForTimeout(300);
    const box = await page.evaluate(() => ({ y: Math.round(document.getElementById("console").getBoundingClientRect().top + scrollY), h: document.documentElement.scrollHeight }));
    await page.screenshot({ path: `${out}/${w}-${view}.png`, fullPage: true, clip: { x: 0, y: box.y, width: w, height: box.h - box.y } });
    if (process.env.SLICE && w <= Number(process.env.SLICE)) {
      const step = 1000;
      for (let y = box.y, i = 1; y < box.h; y += step, i++) {
        await page.screenshot({ path: `${out}/slices/${w}-${view}-${i}.png`, fullPage: true, clip: { x: 0, y, width: w, height: Math.min(step, box.h - y) } });
      }
    }
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  console.log(w, "horizontal overflow px:", overflow);
  await ctx.close();
}
await browser.close();
