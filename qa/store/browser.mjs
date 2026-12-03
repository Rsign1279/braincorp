import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const { chromium } = await import(process.env.STOCKTRACE_PLAYWRIGHT_PATH || "playwright");
const base = process.env.STOCKTRACE_URL || "http://127.0.0.1:4173/";
const output = process.env.STOCKTRACE_BROWSER_OUTPUT;
if (output) await mkdir(output, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.STOCKTRACE_CHROMIUM,
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
async function screenshot(page, name) {
  if (output) await page.screenshot({ path: join(output, name) });
}
async function rendered(canvas) {
  const bytes = await canvas.screenshot();
  return canvas.evaluate(async (_, data) => {
    const picture = await createImageBitmap(await (await fetch("data:image/png;base64," + data)).blob());
    const sample = document.createElement("canvas");
    sample.width = sample.height = 32;
    const ctx = sample.getContext("2d");
    ctx.drawImage(picture, 0, 0, 32, 32);
    return new Set(ctx.getImageData(0,0,32,32).data.filter((_, index) => index % 4 === 0)).size > 20;
  }, bytes.toString("base64"));
}

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1020 }, acceptDownloads: true });
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  await page.goto(new URL("#store", base).href, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Store operations" }).waitFor();
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".ops-world")?.width > 400);
  assert(await rendered(page.locator(".ops-world")), "Store overview produced varied pixels");
  await screenshot(page, "stocktrace-store-overview.png");
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await page.getByRole("button", { name: "Onboard", exact: true }).click();
  await page.getByRole("button", { name: "Follow", exact: true }).click();
  await page.getByRole("button", { name: "Mission controls", exact: true }).click();
  await page.locator('[data-option="speed"]').selectOption("12");

  for (const [scenario, counts] of [
    ["path", { replans: "1" }],
    ["stock", { stock: "1", handoffs: "1" }],
    ["assist", { handoffs: "1" }],
    ...(!process.env.STOCKTRACE_QUICK_BROWSER ? [["sweep", { shelves: "68" }]] : []),
  ]) {
    await page.locator('[data-option="mission"]').selectOption(scenario);
    await page.getByRole("button", { name: "Start mission", exact: true }).click();
    await page.waitForFunction(() => document.querySelector(".store-ops")?.dataset.done === "true", null, { timeout: 165_000 });
    assert.equal(await page.locator(".store-ops").getAttribute("data-result"), "complete", scenario);
    for (const [key, value] of Object.entries(counts)) assert.equal(await page.locator(`[data-count="${key}"]`).textContent(), value, `${scenario}:${key}`);
    if (scenario === "stock") assert.match(await page.locator('[data-field="inventory"]').textContent(), /Shelf 0 of 2 expected.+Reserve 2/);
    if (scenario === "assist") {
      assert.equal(await page.getByRole("button", { name: "Spoken replies" }).getAttribute("aria-pressed"), "false");
      assert.equal(await page.locator('[data-field="notification-status"]').textContent(), "Acknowledged");
      const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download log" }).click()]);
      const report = JSON.parse(await readFile(await file.path(), "utf8"));
      assert.equal(report.mode, "simulation");
      assert(report.payload.acknowledgedAt > report.payload.sentAt);
      assert(report.dialogue.some(entry => entry.channel === "voice"));
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      await screenshot(page, "stocktrace-store-assist.png");
    }
  }

  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Hardware", exact: true }).click();
  await page.getByRole("heading", { name: "Exploded assembly" }).waitFor();
  await page.waitForFunction(() => document.querySelector(".parts-scene")?.getAttribute("aria-busy") === "false");
  assert(await rendered(page.locator(".parts-scene canvas")), "Hardware model produced varied pixels");
  await screenshot(page, "stocktrace-hardware.png");
  await page.getByRole("searchbox", { name: "Search parts" }).fill("HX711");
  assert((await page.locator(".parts-list button").count()) > 0);
  await page.locator(".parts-list button").first().click();
  await page.getByRole("button", { name: "Isolate part" }).click();
  assert.equal(await page.getByRole("button", { name: "Isolate part" }).getAttribute("aria-pressed"), "true");
  for (const url of ["/cad/stl/mini/mini_deck.stl", "/cad/web/store_hardware.glb"]) {
    assert(await page.evaluate(async path => {
      const response = await fetch(path);
      return response.ok && (await response.blob()).size > 0;
    }, url), url);
  }
  assert.deepEqual(pageErrors, []);

  for (const route of ["store", "hardware"]) {
    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 1, hasTouch: true });
    await mobile.goto(new URL("#" + route, base).href, { waitUntil: "networkidle" });
    await mobile.getByRole("heading", { name: route === "store" ? "Store operations" : "Exploded assembly" }).waitFor();
    assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, route);
    await mobile.close();
  }
  console.log("Store and hardware browser verification passed.");
} finally {
  await browser.close();
}
