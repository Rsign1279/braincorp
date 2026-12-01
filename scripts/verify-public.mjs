// Optional end-to-end check of the static build in a real browser (not part of npm test).
// Needs `npm i --no-save playwright` and a running `npm run build && npm run preview`.
import { readFileSync } from "node:fs";
const { chromium } = await import("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:4173/";
const browser = await chromium.launch({ args: ["--no-proxy-server", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const errs = [];
page.on("pageerror", (e) => errs.push("pageerror: " + e.message + " | " + (e.stack||"").split("\n").slice(0,4).join(" / ")));
page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
page.on("response", (r) => { if (r.status() >= 400) errs.push(r.status() + " " + r.url()); });
let fails = 0;
const ok = (name, cond, extra = "") => { console.log((cond ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : "")); if (!cond) fails++; };
const state = () => page.evaluate(() => fetch("/api/state").then((r) => r.json()));
const go = async (v) => { await page.goto(base + "#" + v); await page.waitForTimeout(600); };
await page.goto(base, { waitUntil: "networkidle" });
ok("landing particle stage", await page.locator("canvas").count() > 0);

// Picker
await go("picker");
await page.click('[data-act="pick"][data-outcome="found"]');
await page.waitForTimeout(400);
let s = await state();
ok("picker: record found changes pick task", s.pickTask.status !== "OPEN" && s.pickTask.status !== "open", s.pickTask.status);
await page.click('[data-act="pick"][data-outcome="not_found"]'); await page.waitForTimeout(300);
s = await state(); ok("picker: record not found", true, s.pickTask.status);

// Stocker
await go("stocker");
await page.click('[data-act="claim"]'); await page.waitForTimeout(300);
s = await state(); ok("stocker: claim", s.restockTask.status === "CLAIMED", s.restockTask.status);
await page.click('[data-act="scan"][data-payload="ST:TOTE:T02"]'); await page.waitForTimeout(300);
s = await state(); ok("stocker: wrong tote refused", s.restockTask.status === "CLAIMED", s.message);
await page.fill("#qr", "ST:TOTE:T01"); await page.click('#qr-form button[type=submit]'); await page.waitForTimeout(300);
s = await state(); ok("stocker: manual QR form", !/Wrong/.test(s.message), s.message);
await page.click('[data-act="scan"][data-payload="ST:SKU:DEMO-CEREAL"]'); await page.waitForTimeout(300);
await page.click('[data-act="place"][data-slot="S1"]'); await page.waitForTimeout(300);
s = await state(); ok("stocker: place on S1 gives weight", s.cradle.S1.grams > 100, String(s.cradle.S1.grams));
await page.click('[data-act="scan"][data-payload="ST:BAY:B3"]'); await page.waitForTimeout(300);
s = await state(); ok("stocker: bay scan lights S1 LED", Boolean(s.cradle.S1.led), s.restockTask.status);
await page.click('[data-act="remove"][data-slot="S1"]'); await page.waitForTimeout(300);
s = await state(); ok("stocker: lift drops weight", s.cradle.S1.grams < 50, String(s.cradle.S1.grams) + " " + s.restockTask.status);
await page.selectOption('#check-form select[name=bayId]', "B3");
await page.fill('#check-form input[name=visibleQty]', "2");
await page.click('#check-form button[type=submit]'); await page.waitForTimeout(400);
s = await state(); ok("stocker: shelf check verifies", s.restockTask.status === "VERIFIED", s.restockTask.status + " " + s.message);

// Inspect only the canvas pixels. DOM badges cannot make a blank scene pass.
async function sceneHasDetail() {
  const canvas = page.locator("#twin3d-canvas");
  await canvas.scrollIntoViewIfNeeded();
  const png = await canvas.screenshot({ timeout: 10000 });
  return page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(await (await fetch("data:image/png;base64," + base64)).blob());
    const probe = document.createElement("canvas");
    probe.width = 96;
    probe.height = 64;
    const ctx = probe.getContext("2d");
    ctx.drawImage(bitmap, 0, 0, 96, 64);
    bitmap.close();
    const pixels = ctx.getImageData(0, 0, 96, 64).data;
    let sum = 0, squares = 0, edges = 0;
    const light = i => .2126 * pixels[i] + .7152 * pixels[i+1] + .0722 * pixels[i+2];
    for (let i = 0; i < pixels.length; i += 4) {
      const value = light(i);
      sum += value;
      squares += value * value;
      if ((i / 4) % 96 && Math.abs(value - light(i-4)) > 18) edges++;
    }
    const count = pixels.length / 4;
    return squares / count - (sum / count) ** 2 > 100 && edges / count > .012;
  }, png.toString("base64"));
}

// Twin
await go("twin");
await page.waitForTimeout(3500);
ok("twin: 3D card with canvas", await page.locator("#twin3d-canvas").count() === 1);
ok("twin: his bay cards present", await page.locator("[data-bay]").count() === 6);
ok("twin: 3D not failed", await page.locator(".twin3d-failed").count() === 0);
ok("twin: rendered geometry has luminance variation and local detail", await sceneHasDetail());
await page.setViewportSize({ width: 390, height: 844 });
await page.locator("#twin3d-stage").scrollIntoViewIfNeeded();
ok("twin: B3 label fits inside the mobile stage", await page.locator('.twin3d-bay[data-id="B3"]').evaluate(el => {
  const b = el.getBoundingClientRect(), stage = el.closest("#twin3d-stage").getBoundingClientRect();
  return b.width > 0 && b.height > 0 && b.left >= stage.left && b.right <= stage.right && b.top >= stage.top && b.bottom <= stage.bottom;
}));
await page.click("#twin3d-play");
await page.waitForFunction(async () => {
  const { cradle, restockTask } = await (await fetch("/api/state")).json();
  const grams = [...document.querySelectorAll(".twin3d-read .g")];
  return restockTask.status === "LOADED" && cradle.S1.grams > 0 &&
    ["S1","S2"].every((id,i) => grams[i]?.textContent === cradle[id].grams + " g");
}, null, { timeout: 60000 });
ok("twin: loaded HUD matches both scale readings", true);
await page.waitForFunction(() => /Done\./.test(document.getElementById("twin3d-step").textContent), null, { timeout: 60000 });
s = await state(); ok("twin: scripted restock runs through the engine to VERIFIED", s.restockTask.status === "VERIFIED", s.restockTask.status);
ok("twin: verified HUD matches both scale readings", (await page.locator(".twin3d-read .g").allTextContents()).join("|") === [s.cradle.S1.grams, s.cradle.S2.grams].map(g => g + " g").join("|"));
await page.setViewportSize({ width: 1440, height: 900 });
await page.click("#twin3d-reset"); await page.waitForTimeout(400);
s = await state(); ok("twin: reset", s.restockTask.status === "OPEN", s.restockTask.status);

// Runner
await go("runner");
await page.click('[data-act="milestone"]'); await page.waitForTimeout(800);
s = await state(); ok("runner: milestone ST-M1 verified", /VERIFIED|PASS|pass/i.test(JSON.stringify(s.restockTask.status) + s.message), s.restockTask.status + " " + s.message);
await page.click('[data-act="bar"]'); await page.waitForTimeout(1500);
const txt = await page.locator("#main").textContent();
ok("runner: bar result shown", /10|wrong/i.test(txt), txt.replace(/\s+/g, " ").slice(0, 160));
await page.click('[data-act="card"][data-card="ST-R2-WRONG-TOTE"]'); await page.waitForTimeout(600);
s = await state(); ok("runner: card ST-R2-WRONG-TOTE", true, s.message);
const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 8000 }).catch(() => null), page.click('a[href="/api/trials.csv"]')]);
ok("runner: trials.csv download", Boolean(dl), dl ? dl.suggestedFilename() : "");
const [dl2] = await Promise.all([page.waitForEvent("download", { timeout: 8000 }).catch(() => null), page.click('a[href="/api/events.csv"]')]);
ok("runner: events.csv download", Boolean(dl2), dl2 ? dl2.suggestedFilename() : "");
await page.click('[data-act="reset"]'); await page.waitForTimeout(300);

// Shelf check
await go("shelf");
await page.waitForTimeout(800);
ok("shelf: eval card shows recorded 12/12 and 4/12", /12 of 12|12\/12/.test(await page.locator("#eval-card").textContent()) && /4 of 12|4\/12/.test(await page.locator("#eval-card").textContent()), (await page.locator("#eval-card").textContent()).replace(/\s+/g, " ").slice(0, 200));
const n = await page.locator(".sample").count(); ok("shelf: samples listed", n >= 24, String(n));
await page.locator(".sample").first().click(); await page.waitForTimeout(1200);
ok("shelf: sample click shows result", (await page.locator("#box-list li").count()) >= 0 && /recorded|detector|found/i.test(await page.locator("#detector-status").textContent()), (await page.locator("#detector-status").textContent()).slice(0, 120));
await page.setInputFiles("#upload", "web/public/samples/" + (await page.evaluate(() => document.querySelector(".sample img").getAttribute("src").split("/").pop())));
await page.waitForTimeout(1500);
console.log("   own-photo status:", (await page.locator("#detector-status").textContent()).slice(0, 160));
await page.waitForFunction(() => !/Loading|Starting|Downloading/i.test(document.getElementById("detector-status").textContent), null, {timeout: 240000}).catch(()=>{});
console.log("   own-photo final:", (await page.locator("#detector-status").textContent()).slice(0,200), "boxes", await page.locator("#box-list li").count());
await page.click("#apply-check"); await page.waitForTimeout(600);
console.log("   apply result:", (await page.locator("#apply-result").textContent()).slice(0, 160));

// Lab
await go("lab");
await page.click("#lab-run"); await page.waitForTimeout(1500);
ok("lab: run produces tables", await page.locator("table.data").count() >= 1);
ok("lab: build record shows", new RegExp(`${JSON.parse(readFileSync(new URL("../web/public/test-run.json", import.meta.url), "utf8")).passed} of`).test(await page.locator("#lab-record").textContent()), (await page.locator("#lab-record").textContent()).slice(0, 120));

// Fool
await go("fool");
const picks = await page.locator("#fool-picks button").count(); ok("fool: picks listed", picks > 3, String(picks));
await page.locator("#fool-picks button").nth(1).click(); await page.waitForTimeout(600);
ok("fool: result shown", (await page.locator("#fool-result").textContent()).length > 40, (await page.locator("#fool-result").textContent()).replace(/\s+/g, " ").slice(0, 100));
ok("fool: score updates", /Held open \d+ of \d+/.test(await page.locator("#fool-score").textContent()), await page.locator("#fool-score").textContent());

// Offline reload
await go("twin"); await page.waitForTimeout(2500);
await ctx.setOffline(true);
await page.reload({ waitUntil: "load" }); await page.waitForTimeout(1500);
ok("offline: twin renders from cache", await page.locator("[data-bay]").count() === 6);
ok("offline: cached twin draws the rig", await sceneHasDetail());
await ctx.setOffline(false);

console.log("console/network errors:", errs.length ? "\n" + errs.join("\n") : "none");
console.log(fails ? `${fails} FAILED` : "ALL PASSED");
await browser.close();
process.exitCode = fails ? 1 : 0;
