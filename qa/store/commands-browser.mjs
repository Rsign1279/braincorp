import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const { chromium } = await import(process.env.STOCKTRACE_PLAYWRIGHT_PATH || "playwright");
const base = process.env.STOCKTRACE_URL || "http://127.0.0.1:4173/";
const output = process.env.STOCKTRACE_BROWSER_OUTPUT;
if (output) await mkdir(output, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.STOCKTRACE_CHROMIUM,
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const results = [];
async function shot(page, name) {
  if (output) await page.screenshot({ path: join(output, name) });
}

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, serviceWorkers: "block" });
  await page.route("**/api/store-agent", route => route.fulfill({ json: { provider: null } }));
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    window.SpeechRecognition = class {
      start() { queueMicrotask(() => this.onstart?.()); }
      stop() {
        queueMicrotask(() => {
          const result = Object.assign([{ transcript: "Scan aisle eight", confidence: .97 }], { isFinal: true });
          this.onresult?.({ resultIndex: 0, results: [result] });
          this.onend?.();
        });
      }
      abort() {}
    };
  });
  const open = hash => page.goto(new URL(hash, base).href, { waitUntil: "networkidle" });
  await open("#store");
  const chat = page.getByRole("log", { name: "Command conversation" });
  const input = page.getByRole("textbox", { name: "Your message to StockTrace" });
  const send = page.getByRole("button", { name: "Send", exact: true });
  async function type(text) {
    await input.fill(text);
    await send.click();
  }
  const reply = () => chat.locator('[data-sender="assistant"]').last();
  async function answer(pattern) {
    await page.waitForFunction(text => new RegExp(text, "i").test(document.querySelector('.ops-chat [data-sender="assistant"]:last-child')?.textContent), pattern.source);
    assert.match(await reply().textContent(), pattern);
  }
  await chat.getByText(/^What can I do for you/).waitFor();
  await page.waitForFunction(() => (document.querySelector(".ops-world")?.width ?? 0) > 400);
  await input.fill("Status");
  await send.press("Space");
  await answer(/ready/i);
  assert.match(await chat.locator('[data-sender="typed"]').last().textContent(), /status/i);
  await input.fill("Help");
  await input.press("Enter");
  await answer(/mapped store tasks/i);
  assert.equal(await input.evaluate(element => document.activeElement === element), true);
  results.push("Space activates focused Send and Enter keeps the command textbox focused");
  await shot(page, "stocktrace-command-console.png");

  await type("Drop off oats");
  await answer(/where should i/i);
  await type("At Customer Service");
  await answer(/simulated handoff/i);
  await type("Pause");
  await answer(/paused/i);
  const frozen = await page.locator("[data-field=clock]").textContent();
  await page.waitForTimeout(300);
  assert.equal(await page.locator("[data-field=clock]").textContent(), frozen);
  await page.getByRole("button", { name: "Mission controls", exact: true }).click();
  await page.locator("[data-option=speed]").selectOption("12");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await type("Resume");
  await answer(/Resuming/i);
  await answer(/acknowledged.*customer service|customer service.*acknowledged/i);
  assert.equal(await page.locator(".store-ops").getAttribute("data-result"), "complete");
  results.push("typed clarification, pause/resume, visible route and acknowledged delivery");

  await type("Change the payroll");
  await answer(/which product you want checked/i);
  assert.equal(await page.locator(".store-ops").getAttribute("data-result"), "complete");
  await type("How do you verify a restock?");
  await answer(/60 percent/i);
  assert.match(await reply().textContent(), /two minutes/i);
  results.push("unsupported request stays idle and pitch-backed answer preserves exact gates");

  await page.getByRole("button", { name: "Start dictation" }).click();
  await page.getByRole("button", { name: "Stop dictation" }).click();
  await chat.locator('[data-sender="voice"]').waitFor();
  assert.match(await chat.locator('[data-sender="voice"]').textContent(), /Scan aisle eight/);
  assert.equal(await input.inputValue(), "");
  await answer(/aisle 8/i);
  await page.waitForFunction(() => document.querySelector(".store-ops")?.dataset.done === "true");
  await answer(/aisle 8/i);
  results.push("the final dictated command automatically starts the requested aisle scan");

  await type("Run the pitch restock demo");
  await page.waitForURL(/#autonomy$/);
  await page.locator("[data-option=speed]").selectOption("4");
  const confirmation = page.getByRole("form", { name: "Associate shelf confirmation" });
  await confirmation.waitFor({ timeout: 60_000 });
  assert.equal(await page.locator('[data-field=verdict]').textContent(), "PLACED");
  await shot(page, "stocktrace-pitch-confirmation.png");
  await confirmation.locator("select").selectOption("2");
  await confirmation.getByRole("button", { name: "Confirm count" }).click();
  await page.waitForFunction(() => document.querySelector("[data-field=phase]")?.textContent === "Verified");
  await page.getByRole("link", { name: "Store commands" }).click();
  await page.waitForURL(/#store$/);
  await type("What happened?");
  await answer(/verified the restock at B3/i);
  assert.match(await reply().textContent(), /wrong tote and wrong bay/i);
  results.push("pitch routing, manual count and live rejection summary");

  await type("Run the pitch restock demo");
  await page.waitForURL(/#autonomy$/);
  await page.locator("[data-option=speed]").selectOption("4");
  await confirmation.waitFor({ timeout: 60_000 });
  await page.getByRole("link", { name: "Store commands" }).click();
  await page.waitForURL(/#store$/);
  await type("Cancel");
  await answer(/pitch proof cancelled/i);
  await page.locator('#tabs [href="#autonomy"]').click();
  await page.waitForURL(/#autonomy$/);
  await page.waitForFunction(() => document.querySelector("[data-field=verdict]")?.textContent === "CANCELLED");
  assert.equal(await confirmation.isVisible(), false);
  results.push("cancelling from commands closes the pending pitch confirmation");

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 1, serviceWorkers: "block" });
  await mobile.route("**/api/store-agent", route => route.fulfill({ json: { provider: null } }));
  await mobile.addInitScript(() => {
    Object.defineProperty(window, "SpeechRecognition", { value: undefined });
    Object.defineProperty(window, "webkitSpeechRecognition", { value: undefined });
  });
  await mobile.goto(new URL("#store", base).href, { waitUntil: "networkidle" });
  await mobile.getByRole("heading", { name: "Ask StockTrace" }).waitFor();
  assert.equal(await mobile.getByRole("button", { name: "Start dictation" }).isDisabled(), true);
  await mobile.getByRole("textbox", { name: "Your message to StockTrace" }).fill("help");
  await mobile.getByRole("button", { name: "Send", exact: true }).click();
  await mobile.getByText(/mapped store tasks/i).waitFor();
  assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  assert.deepEqual(errors, []);
  results.push("mobile typing with speech unavailable and zero page errors");
  console.log(JSON.stringify({ passed: results.length, results }, null, 2));
} finally {
  await browser.close();
}
