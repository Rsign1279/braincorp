import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const { chromium } = await import(process.env.STOCKTRACE_PLAYWRIGHT_PATH || "playwright");
const base = process.env.STOCKTRACE_URL || "http://127.0.0.1:3000/index.html";
const screenshots = process.env.STOCKTRACE_BROWSER_OUTPUT;
if (screenshots) await mkdir(screenshots, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.STOCKTRACE_CHROMIUM,
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

try {
  const page = await browser.newPage({ serviceWorkers: "block", viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    window.SpeechRecognition = class {
      start() { queueMicrotask(() => this.onstart?.()); }
      stop() {
        queueMicrotask(() => {
          this.onresult?.({ results: [Object.assign([{ transcript: "Receive shipment SHIP-102" }], { isFinal: true })], resultIndex: 0 });
          this.onend?.();
        });
      }
      abort() {}
    };
  });
  await page.route("**/web/voice-worker.js", route => route.fulfill({
    contentType: "text/javascript", body: "self.onmessage = ({data}) => self.postMessage({id: data.id, failed: true});",
  }));
  await page.route("**/api/store-agent", route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { provider: null, remoteVoice: false } });
    const request = route.request().postDataJSON();
    if (request.kind === "voice") return route.fulfill({ status: 502 });
    assert.match(request.text, /blue freight thing/i);
    return route.fulfill({ headers: { "X-StockTrace-Provider": "openai" }, json: {
      message: "Proposed tote lookup.", intent: { action: "pilot", operation: "locate-container", ref: "TOTE-101" },
    } });
  });
  await page.goto(new URL("#store", base).href);
  await page.getByRole("heading", { name: "Store operations" }).waitFor();
  await page.getByRole("button", { name: "Mission controls" }).click();
  await page.getByLabel("Speed").selectOption("12");
  const examples = page.getByText("Try a store workflow", { exact: true });
  await examples.click();
  const example = page.getByRole("button", { name: "Audit shipment SHIP-101", exact: true });
  await example.click();
  const input = page.getByRole("textbox", { name: "Your message to StockTrace" });
  assert.equal(await input.inputValue(), "Audit shipment SHIP-101");
  const ops = page.locator(".store-ops");
  assert.equal(await ops.getAttribute("data-result"), "pending");
  const log = page.getByRole("log", { name: "Command conversation" });
  const latest = log.locator('[data-sender="assistant"]:last-child p');

  async function run(command, result) {
    await input.fill(command);
    await input.press("Enter");
    try {
      await latest.filter({ hasText: result.pattern }).waitFor({ timeout: 95_000 });
    } catch (error) {
      throw new Error(`${command}: ${await log.innerText()}\nBrowser errors: ${errors.join("; ")}`, { cause: error });
    }
    assert.equal(await ops.getAttribute("data-result"), result.status);
  }

  await input.clear();
  await page.getByRole("button", { name: "Start dictation", exact: true }).click();
  await page.getByRole("button", { name: "Stop dictation", exact: true }).click();
  await log.getByText("Receive shipment SHIP-102", { exact: true }).waitFor();
  await latest.filter({ hasText: /SHIP-102.*review/i }).waitFor();
  assert.equal(await ops.getAttribute("data-result"), "needs-review");
  await log.getByRole("button", { name: "View evidence" }).last().click();
  const evidence = page.getByRole("region", { name: "Workflow evidence" });
  await evidence.waitFor();
  assert.match(await evidence.innerText(), /SHIP-102/);
  if (screenshots) await page.screenshot({ path: join(screenshots, "stocktrace-receiving-review.png") });
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Download log/ }).click()]);
  assert.match(download.suggestedFilename(), /stocktrace-store-command\.json/);
  await page.locator('[data-action="close-telemetry"]').click();

  await run("Pick order ORDER-101", { status: "complete", pattern: /ORDER-101.*(?:picked|verified)/i });
  await run("Stage order ORDER-101 at Customer Service", { status: "complete", pattern: /ORDER-101 at Customer Service/i });
  await run("Restock oats in Aisle 8", { status: "complete", pattern: /(?:verified|restocked).*(?:oats|shelf)/i });
  if (screenshots) {
    await log.getByRole("button", { name: "View evidence" }).last().click();
    await evidence.waitFor();
    await page.screenshot({ path: join(screenshots, "stocktrace-restock-verified.png") });
    await page.locator('[data-action="close-telemetry"]').click();
  }
  await run("Check the milk cooler temperature", { status: "needs-review", pattern: /°C.*associate/i });
  await page.getByRole("button", { name: "Assistant settings" }).click();
  await page.getByLabel("API key", { exact: true }).fill("sk-synthetic-browser-test-123456");
  await page.getByRole("button", { name: "Use key", exact: true }).click();
  await input.fill("Could you track that blue freight thing for me?");
  await input.press("Enter");
  await latest.filter({ hasText: /do you want me to trace.*TOTE-101.*confirm/i }).waitFor();
  assert.equal(await ops.getAttribute("data-result"), "needs-review");
  await run("Yes", { status: "complete", pattern: /TOTE-101.*(?:dock|verified)/i });
  assert.deepEqual(errors, []);
  console.log("Live browser verified workflow examples, scripted dictation, exception evidence and export, order pick and stage, reserve restock, and a confirmed model proposal.");
} finally {
  await browser.close();
}
