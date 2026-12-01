// Computed-style audit of every main view: smallest text, contrast, uppercase, tracking, font families, gradients and shadows.
// Usage: node qa-site/audit.mjs [baseUrl]   (needs a running preview and playwright)
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || import.meta.url);
const { chromium } = require("playwright");
const base = process.argv[2] || "http://127.0.0.1:4173/";
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ["--no-proxy-server", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const VIEWS = ["landing", "picker", "stocker", "twin", "runner", "shelf", "lab", "fool"];
const problems = new Map();
const fonts = new Set();
let audited = 0, minSize = 999, minContrast = 999;
for (const width of [390, 1440]) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.goto(base, { waitUntil: "load" });
  await page.waitForTimeout(1000);
  for (const view of VIEWS) {
    if (view !== "landing") { await page.evaluate((v) => { location.hash = "#" + v; }, view); await page.waitForTimeout(view === "twin" ? 3000 : 700); }
    const found = await page.evaluate(() => {
      const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(",").map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
      const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
      const bgOf = (el) => { const stack = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a === 1) break; } } let acc = { r: 17, g: 21, b: 26, a: 1 }; for (const c of stack.reverse()) acc = over(c, acc); return acc; };
      const out = [];
      const fam = new Set();
      for (const el of document.querySelectorAll("body *")) {
        if (el.closest("canvas, script, style, [hidden], .hidden, .twin3d-stage")) continue;
        const direct = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
        if (!direct) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === "hidden" || cs.opacity === "0") continue;
        const size = parseFloat(cs.fontSize);
        const fg = parse(cs.color);
        const bg = bgOf(el);
        const fgc = over({ ...fg, a: fg.a * 1 }, bg);
        const l1 = lum(fgc), l2 = lum(bg);
        const contrast = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        const tag = el.tagName.toLowerCase() + (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).join(".") : "");
        fam.add(cs.fontFamily.split(",")[0].replace(/"/g, ""));
        const ls = cs.letterSpacing === "normal" ? 0 : parseFloat(cs.letterSpacing) / size;
        out.push({ tag, text: el.textContent.trim().slice(0, 40), size, contrast: Math.round(contrast * 100) / 100, upper: cs.textTransform === "uppercase", ls: Math.round(ls * 1000) / 1000, hasBg: cs.backgroundImage !== "none", shadow: cs.boxShadow !== "none" ? cs.boxShadow : "", blur: cs.backdropFilter !== "none" ? cs.backdropFilter : "" });
      }
      return { out, fam: [...fam] };
    });
    found.fam.forEach((f) => fonts.add(f));
    for (const e of found.out) {
      audited++; minSize = Math.min(minSize, e.size); minContrast = Math.min(minContrast, e.contrast);
      const why = [];
      if (e.size < 13) why.push(`size ${e.size}px`);
      if (e.contrast < 4.5 && !/Landing/.test(view)) why.push(`contrast ${e.contrast}`);
      if (e.upper) why.push("uppercase");
      if (e.ls > 0.02) why.push(`tracking ${e.ls}em`);
      if (e.hasBg) why.push("background-image");
      if (e.blur) why.push("backdrop-filter");
      if (!why.length) continue;
      const key = `${view}|${e.tag}|${why.join(",")}`;
      if (!problems.has(key)) problems.set(key, `${width}px ${view}: <${e.tag}> "${e.text}" -> ${why.join(", ")}`);
    }
  }
  await ctx.close();
}
console.log("audited text elements:", audited, "| smallest font px:", minSize, "| lowest contrast:", minContrast);
console.log("font families used:", [...fonts].join(" | "));
console.log(problems.size ? [...problems.values()].join("\n") : "no problems found");
await browser.close();
