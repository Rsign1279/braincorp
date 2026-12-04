import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const { chromium } = await import(process.env.STOCKTRACE_PLAYWRIGHT_PATH || "playwright");
const url = new URL("#store", process.env.STOCKTRACE_URL || "http://127.0.0.1:4173/index.html").href;
const output = process.env.STOCKTRACE_BROWSER_OUTPUT;
if (output) await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.STOCKTRACE_CHROMIUM,
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

async function start(page) {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Store operations" }).waitFor();
  const stage = page.locator(".store-ops");
  await page.waitForFunction(() => document.querySelector(".ops-world")?.width > 400, null, { timeout: 75_000 });
  assert.equal(await page.evaluate(() => Boolean(document.createElement("canvas").getContext("webgl2"))), true);
  await page.getByRole("button", { name: "Mission controls" }).dispatchEvent("click");
  await page.getByLabel("Speed").evaluate(select => {
    select.value = "12";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const input = page.getByRole("textbox", { name: "Your message to StockTrace" });
  const log = page.getByRole("log", { name: "Command conversation" });
  return {
    stage, log,
    async command(text, result) {
      await input.evaluate((field, request) => {
        field.value = request;
        field.form.requestSubmit();
      }, text);
      const latest = log.locator('[data-sender="assistant"]:last-child p');
      try {
        await latest.filter({ hasText: result }).waitFor({ timeout: 90_000 });
      } catch (error) {
        throw new Error(`${text}\n${await log.innerText()}`, { cause: error });
      }
    },
  };
}

try {
  const errors = [];
  const page = await browser.newPage({ viewport: { width: 1180, height: 760 }, serviceWorkers: "block", reducedMotion: "reduce" });
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/store-agent", route => route.fulfill({ json: { provider: null } }));
  const sandbox = await start(page);
  await sandbox.command("Could you go see if there’s any chocolate ice cream? Try the back room if that freezer is empty.", /Freezer reserve B.*4 units/i);
  assert.equal(await sandbox.stage.getAttribute("data-result"), "complete");
  await sandbox.log.getByRole("button", { name: "View evidence" }).last().dispatchEvent("click");
  const table = page.getByRole("table", { name: "Stock observations by fixture" });
  const counts = await table.getByRole("row").allTextContents();
  assert.equal(counts.filter(row => /Aisle 3.*0 units/i.test(row)).length, 2);
  assert.equal(counts.filter(row => /Freezer reserve B.*4 units/i.test(row)).length, 1);
  if (output) await page.screenshot({ path: join(output, "chocolate-reserve-evidence.png") });
  await page.locator('[data-action="close-telemetry"]').dispatchEvent("click");
  await page.getByRole("button", { name: "Onboard", exact: true }).dispatchEvent("click");
  assert.equal(await page.locator(".ops-stage").getAttribute("data-camera-view"), "onboard");
  if (output) await page.screenshot({ path: join(output, "onboard-freezer.png") });
  await page.close();

  const planned = await browser.newPage({ viewport: { width: 1180, height: 760 }, serviceWorkers: "block", reducedMotion: "reduce" });
  planned.on("pageerror", error => errors.push(error.message));
  let plannedRequests = 0;
  await planned.route("**/api/store-agent", route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { provider: "openai", remoteVoice: false } });
    const request = route.request().postDataJSON();
    plannedRequests++;
    if (request.text === "Find the oat milk in the stockroom.") {
      assert.equal(request.kind, "world");
      return route.fulfill({ headers: { "X-StockTrace-Provider": "openai" }, json: {
        outcome: "answer", message: "Oat milk has no mapped stockroom bin. I can check a different milk or help you find oatmeal.",
      } });
    }
    if (!request.text.includes("head to Electronics")) return route.fulfill({
      status: 429, headers: { "Retry-After": "30" }, json: { code: "rate_limited", message: "OpenAI is rate limited." },
    });
    assert.equal(request.kind, "world");
    return route.fulfill({ headers: { "X-StockTrace-Provider": "openai" }, json: {
      outcome: "plan", message: "I can check the freezer and then head to Electronics.",
      plan: { steps: [
        { action: "scan", itemId: "chocolate-ice-cream", scope: "sales" },
        { action: "scan", itemId: "chocolate-ice-cream", scope: "reserve", when: "previous-empty" },
        { action: "navigate", zoneId: "electronics" },
      ] },
    } });
  });
  const agent = await start(planned);
  await planned.getByText("Assistant connected", { exact: true }).waitFor({ timeout: 25_000 });
  await agent.command("go check if theres milk in the shelf aisle and backroom\\", /Which product should I check\?.*Whole milk/i);
  assert.equal(await agent.stage.getAttribute("data-result"), "pending");
  await agent.command("milk", /Which product should I check\?.*Whole milk/i);
  await agent.command("whole milk", /Dairy secondary cooler.*1 unit.*Milk · Cooler 1.*2 units.*Back-room stock is unverified/i);
  assert.equal(await agent.stage.getAttribute("data-result"), "needs-review");
  assert.equal(plannedRequests, 0, "a local milk request must not depend on a rate-limited provider");
  if (output) await planned.screenshot({ path: join(output, "milk-shelf-and-back-room.png") });
  for (const [request, evidence] of [
    ["check for building toys", /^Building blocks: Toys.*units/i],
    ["try eggs", /^Large eggs: Dairy.*11 units/i],
    ["try rolled oats", /^Whole grain oats: Aisle 8.*visible|^Whole grain oats: Aisle 8.*2 units/i],
    ["try granulated sugar", /^Granulated sugar: Aisle 8.*21 units/i],
  ]) {
    await agent.command(request, evidence);
    assert.equal(await agent.stage.getAttribute("data-result"), "complete");
  }
  assert.equal(plannedRequests, 0, "the store catalog checks must dispatch without a live model");
  const directory = planned.locator(".ops-directory");
  await directory.locator("summary").dispatchEvent("click");
  await directory.getByRole("searchbox").fill("granulated sugar");
  await directory.getByRole("button", { name: "Ask about Granulated sugar" }).waitFor();
  assert.equal(await directory.getByRole("link", { name: "Download full directory" }).getAttribute("href"), "/store-directory.md");
  if (output) await planned.screenshot({ path: join(output, "granulated-sugar-directory.png") });
  await agent.command("Please check chocolate ice cream. Then head to Electronics", /Freezer reserve B.*4 units.*Arrived at Electronics/i);
  assert.equal(plannedRequests, 1);
  assert.equal(await agent.stage.getAttribute("data-result"), "complete");
  await agent.command("Find the oat milk in the stockroom.", /Oat milk has no mapped stockroom bin/i);
  assert.equal(plannedRequests, 2);
  assert.equal(await agent.log.getByText(/StockTrace · OpenAI/).count(), 0);
  assert.deepEqual(errors, []);
  console.log("Chromium verified stock checks for milk, building toys, eggs, oats and sugar, plus the directory, onboard view, and a composed OpenAI plan.");
} finally {
  await browser.close();
}
