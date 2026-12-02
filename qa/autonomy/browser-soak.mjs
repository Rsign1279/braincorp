import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";

const { chromium } = await import(process.env.STOCKTRACE_PLAYWRIGHT_PATH || "playwright");
const duration = Number(process.env.STOCKTRACE_SOAK_HOURS ?? 3) * 3_600_000;
const reportPath = process.env.STOCKTRACE_SOAK_OUTPUT ?? "browser-soak-results.json";
assert(Number.isFinite(duration) && duration > 0);
const started = performance.now();
const results = {
  mode: "browser wall clock", scenario: "detour", wallMs: 0, completed: 0,
  errors: [], webglContextLosses: 0, peakJsHeapBytes: 0,
};
let browser;
async function report() {
  results.wallMs = Math.round(performance.now() - started);
  console.log(JSON.stringify(results));
  await writeFile(reportPath, JSON.stringify(results, null, 2) + "\n");
}
try {
  browser = await chromium.launch({
    executablePath: process.env.STOCKTRACE_CHROMIUM,
    args: ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({ viewport: { width: 1024, height: 740 } });
  await page.addInitScript(() => {
    window.contextLosses = 0;
    document.addEventListener("webglcontextlost", () => { window.contextLosses++; }, true);
  });
  page.on("pageerror", error => results.errors.push(error.message));
  page.on("crash", () => results.errors.push("Browser page crashed"));
  page.on("response", response => {
    if (response.status() >= 400) results.errors.push(`HTTP ${response.status()} on ${new URL(response.url()).pathname}`);
  });
  await page.goto(process.env.STOCKTRACE_URL || "http://127.0.0.1:4173/#autonomy", { waitUntil: "networkidle" });
  await page.waitForFunction(() => document.querySelector(".auton-world")?.width > 400);
  await page.locator('[data-option="scenario"]').selectOption("detour");
  await page.locator('[data-option="speed"]').selectOption("4");
  await page.locator('[data-option="repeat"]').check();
  await page.getByRole("button", { name: "Start mission", exact: true }).click();
  const protocol = await page.context().newCDPSession(page);
  const runningAt = performance.now();
  let checkpoint = runningAt;
  let lastProgress = runningAt;
  while (performance.now() - runningAt < duration) {
    await delay(1000);
    const probe = await page.evaluate(() => ({
      completed: Number(document.querySelector(".auto").dataset.completed),
      graphics: !document.querySelector(".auton-world").hidden,
      losses: window.contextLosses,
    }));
    results.webglContextLosses = probe.losses;
    assert(probe.graphics && !probe.losses, "WebGL renderer or context was lost");
    assert.equal(results.errors.length, 0, results.errors[0]);
    assert(Number.isFinite(probe.completed) && probe.completed >= results.completed, "Mission loop regressed");
    if (probe.completed > results.completed) lastProgress = performance.now();
    results.completed = probe.completed;
    assert(performance.now() - lastProgress < 120_000, "No verified detour completed for two minutes");
    if (performance.now() - checkpoint >= 60_000) {
      const heap = await protocol.send("Runtime.getHeapUsage");
      results.peakJsHeapBytes = Math.max(results.peakJsHeapBytes, heap.usedSize);
      await report();
      checkpoint = performance.now();
    }
  }
  assert(results.completed > 0, "No mission completed during the soak");
  const heap = await protocol.send("Runtime.getHeapUsage");
  results.peakJsHeapBytes = Math.max(results.peakJsHeapBytes, heap.usedSize);
  results.passed = true;
} catch (error) {
  results.passed = false;
  results.failure = error.message;
  process.exitCode = 1;
} finally {
  await browser?.close();
  await report();
}
