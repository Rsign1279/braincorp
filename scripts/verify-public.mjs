// Optional end-to-end check of the static build in a real browser (not part of npm test).
// Needs Playwright (`npm i --no-save playwright`, or PLAYWRIGHT_MODULE=/path/to/playwright-core/index.mjs)
// and a running `npm run build && npm run preview`. BASE_URL defaults to http://127.0.0.1:4173/.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:4173/";
const browser = await chromium.launch({ args: ["--no-proxy-server", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errs = [];
page.on("pageerror", (e) => errs.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
page.on("response", (r) => { if (r.status() >= 400) errs.push(r.status() + " " + r.url()); });
let fails = 0;
const ok = (name, cond, extra = "") => { console.log((cond ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : "")); if (!cond) fails++; };
const go = async (route) => { await page.goto(base + route); await page.waitForTimeout(600); };
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// Only canvas pixels count, so a blank scene cannot pass on DOM text.
async function canvasHasDetail(selector) {
  const png = await page.locator(selector).screenshot({ timeout: 10000 });
  return page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(await (await fetch("data:image/png;base64," + base64)).blob());
    const probe = document.createElement("canvas");
    probe.width = 96;
    probe.height = 64;
    const c = probe.getContext("2d");
    c.drawImage(bitmap, 0, 0, 96, 64);
    bitmap.close();
    const px = c.getImageData(0, 0, 96, 64).data;
    let sum = 0, squares = 0, edges = 0;
    const light = (i) => .2126 * px[i] + .7152 * px[i + 1] + .0722 * px[i + 2];
    for (let i = 0; i < px.length; i += 4) {
      const v = light(i);
      sum += v;
      squares += v * v;
      if ((i / 4) % 96 && Math.abs(v - light(i - 4)) > 18) edges++;
    }
    const n = px.length / 4;
    return squares / n - (sum / n) ** 2 > 100 && edges / n > .012;
  }, png.toString("base64"));
}

// Hero
await go("");
ok("hero: particle stage canvas", await page.locator("canvas#fx-stage").count() === 1);
ok("hero: only Store operations and Hardware are linked", (await page.locator("header a[href^='#']").evaluateAll((els) => els.map((e) => e.getAttribute("href")).filter((h) => h !== "#"))).join() === "#store,#hardware");
ok("hero: headline", /Proof that the shelf is right/.test((await page.locator("h1").textContent()).replace(/\s+/g, " ")));
ok("hero: particle stage draws", await canvasHasDetail("canvas#fx-stage"));
for (const [width, height] of [[390, 844], [768, 1024], [1024, 768], [1440, 900]]) {
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(200);
  ok("hero: no horizontal overflow at " + width, await overflow() <= 0);
}
await page.setViewportSize({ width: 1440, height: 900 });

// Removed routes fall back to the hero
for (const route of ["#picker", "#autonomy", "#shelf", "#lab", "#fool", "#constructor", "#__proto__"]) {
  await go(route);
  ok("removed route " + route + " shows the hero", await page.evaluate(() => document.body.dataset.route) === "home" && await page.locator("#home").isVisible());
}

// Store operations
await page.locator('#site-nav [data-route="store"]').focus();
await page.keyboard.press("Enter");
await page.waitForFunction(() => document.activeElement === document.querySelector(".ops-title h2"));
ok("store: keyboard navigation focuses the loaded heading", true);
await page.waitForFunction(() => document.querySelector(".ops-world")?.width > 300, null, { timeout: 30000 });
await page.waitForTimeout(2500);
ok("store: heading", /Store operations/.test(await page.locator(".ops-title h2").textContent()));
ok("store: 3D scene has detail", await canvasHasDetail(".ops-world"));
await page.locator('[data-camera="overview"]').click();
ok("store: Overview camera pressed", await page.locator('[data-camera="overview"]').getAttribute("aria-pressed") === "true");
await page.locator('[data-action="telemetry"]').click();
ok("store: mission controls open", await page.locator("#ops-telemetry").isVisible());
await page.locator('[data-action="close-telemetry"]').click();
await page.fill("#ops-command-input", "run the pitch restock demo");
await page.keyboard.press("Enter");
await page.waitForSelector(".proof-sheet", { timeout: 15000 });
ok("store: the pitch restock opens the restock proof sheet", await page.locator(".proof-sheet h2").textContent() === "Restock proof");
await page.waitForFunction(() => !/Briefing/.test(document.querySelector('.proof-sheet [data-field="phase"]').textContent), null, { timeout: 30000 });
ok("store: the proof run advances", true, await page.locator('.proof-sheet [data-field="phase"]').textContent());
await page.locator('.proof-sheet [data-action="close"]').click();
ok("store: closing the proof sheet returns to the store", await page.locator(".proof-sheet").count() === 0 && await page.locator(".ops-world").isVisible());
ok("store: no horizontal overflow", await overflow() <= 0);

// Hardware
await go("#hardware");
await page.waitForFunction(() => document.querySelector(".parts-list button"), null, { timeout: 30000 });
ok("hardware: 73 parts listed", /73 of 73/.test(await page.locator(".parts-count").textContent()));
await page.waitForFunction(() => document.querySelector(".parts-scene")?.getAttribute("aria-busy") === "false", null, { timeout: 60000 });
ok("hardware: exploded model has detail", await canvasHasDetail(".parts-scene canvas"));
await page.fill(".parts-filters input", "wheel");
ok("hardware: search filters the list", (await page.locator(".parts-list button").count()) < 73);
await page.locator(".parts-list button").first().click();
ok("hardware: selecting a part shows its details", (await page.locator("#parts-selected-name").textContent()).length > 0);
await page.locator('[data-set="kit"]').click();
ok("hardware: full kit view", await page.locator('[data-set="kit"]').getAttribute("aria-pressed") === "true");
for (const [width, height] of [[390, 844], [768, 1024], [1024, 768], [1440, 900]]) {
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(200);
  ok("hardware: no horizontal overflow at " + width, await overflow() <= 0);
}
await page.setViewportSize({ width: 1440, height: 900 });

// Offline reload
await go("");
await page.waitForTimeout(2500);
await ctx.setOffline(true);
await page.reload({ waitUntil: "load" });
await page.waitForTimeout(1500);
ok("offline: hero renders from cache", await page.locator("h1").isVisible());
await ctx.setOffline(false);

console.log("console/network errors:", errs.length ? "\n" + errs.join("\n") : "none");
fails += errs.length;
console.log(fails ? fails + " FAILED" : "ALL PASSED");
await browser.close();
process.exitCode = fails ? 1 : 0;
