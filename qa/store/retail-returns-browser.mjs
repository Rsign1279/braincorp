import assert from "node:assert/strict";

const { chromium } = await import(process.env.STOCKTRACE_PLAYWRIGHT_PATH || "playwright");
const base = process.env.STOCKTRACE_URL || "http://127.0.0.1:3000/index.html";
const browser = await chromium.launch({
  executablePath: process.env.STOCKTRACE_CHROMIUM,
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
  const errors = [];
  const posts = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.url, location.href);
      if (url.pathname === "/api/store-agent" && (init?.method ?? "GET") === "GET") {
        return Promise.resolve(Response.json({ provider: "openai", remoteVoice: false }));
      }
      return fetch(input, init);
    };
    window.SpeechRecognition = class {
      start() {
        window.stocktraceTestRecognizer = this;
        queueMicrotask(() => this.onstart?.());
      }
      stop() {
        const transcript = window.stocktraceTestTranscript;
        queueMicrotask(() => {
          this.onresult?.({ results: [Object.assign([{ transcript }], { isFinal: true })], resultIndex: 0 });
          this.onend?.();
        });
      }
      abort() {}
    };
  });
  await page.route("**/web/voice-worker.js", route => route.fulfill({
    contentType: "text/javascript",
    body: "self.onmessage = ({data}) => self.postMessage({id: data.id, failed: true});",
  }));
  await page.route("**/api/store-agent", async route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { provider: "openai", remoteVoice: false } });
    const body = route.request().postDataJSON();
    if (body.kind === "voice") return route.fulfill({ status: 502 });
    posts.push(body);
    const placed = body.context.floorItems.find(item => item.itemId === "2-percent-milk");
    assert(placed, "OpenAI needs the actual placement in its context");
    const intent = {
      action: "return", itemId: placed.itemId, placementId: placed.placementId,
      mission: null, zoneId: null, channel: null, text: null,
      message: "I suggest returning the item to its original shelf.",
    };
    return route.fulfill({ json: { intent, message: intent.message } });
  });
  await page.goto(new URL("#store", base).href);
  await page.getByRole("heading", { name: "Store operations" }).waitFor();
  await page.getByText("OpenAI · server key", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Mission controls" }).click();
  await page.getByLabel("Speed").selectOption("12");
  await page.locator('[data-action="close-telemetry"]').click();

  const chat = page.getByRole("log", { name: "Command conversation" });
  const input = page.getByRole("textbox", { name: "Your message to StockTrace" });
  const chatToggle = page.getByRole("button", { name: "Ask StockTrace", exact: true });
  await chatToggle.click();
  assert.equal(await chatToggle.getAttribute("aria-expanded"), "false");
  assert.equal(await input.isVisible(), false);
  await chatToggle.press("Enter");
  await input.waitFor();
  const latest = chat.locator('[data-sender="assistant"]:last-child p');
  async function ask(text) {
    await input.fill(text);
    await input.press("Enter");
  }
  async function answer(pattern, timeout = 45_000) {
    try {
      await latest.filter({ hasText: pattern }).waitFor({ timeout });
    } catch (error) {
      throw new Error(`Expected ${pattern}. Chat: ${await chat.innerText()}. Browser errors: ${errors.join(", ")}`, { cause: error });
    }
  }
  async function finished(pattern, timeout) {
    await answer(pattern, timeout);
    assert.equal(await page.locator(".store-ops").getAttribute("data-result"), "complete");
  }

  await ask("Get a carton of milk and put it on the floor right here.");
  await finished(/one carton of milk on the floor/i);
  await page.locator(".ops-store-receipt").getByText(/floor drop recorded/i).waitFor();
  await ask("Check inventory for this exact type of milk.");
  await finished(/milk.*1 on the shelf/i);

  const returnText = "Yo, you know the thing that you just put on the ground that I asked you to do earlier? Put it right back on the shelf that you got it from.";
  await page.evaluate(text => { window.stocktraceTestTranscript = text; }, returnText);
  await page.getByRole("button", { name: "Start dictation" }).click();
  await page.evaluate(() => window.stocktraceTestRecognizer.onspeechstart?.());
  await page.locator('[data-field="assistant-state"]').getByText("Hearing you", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Stop dictation" }).click();
  await chat.locator('[data-sender="voice"]').filter({ hasText: returnText }).waitFor();
  await finished(/put whole milk back.*shelf slot.*verified 2/i);
  await page.locator(".ops-store-receipt").getByText(/original shelf slot verified/i).waitFor();

  await ask("Scan the shelf for that exact type of milk.");
  await finished(/found 2 cartons of milk/i);
  await ask("Deliver the status for how much of each item we have on the shelf, in the aisle, and in the back room.");
  await finished(/inventory report is ready/i);
  await chat.getByRole("button", { name: "View inventory" }).last().click();
  const report = page.getByRole("region", { name: "Inventory report" });
  await report.getByRole("columnheader", { name: "Back room" }).waitFor();
  assert((await report.getByRole("row").count()) > 5);
  assert.match(await report.getByRole("row").filter({ hasText: /2% milk/i }).textContent(), /2.*2.*Unverified/);
  assert.match(await report.getByRole("row").filter({ hasText: /whole grain oats/i }).textContent(), /2.*2.*2/);
  await page.locator('[data-action="close-telemetry"]').click();

  await ask("Do a backflip.");
  await answer(/outside the cart’s store permissions/i);
  assert.equal(posts.length, 0, "clear simulator commands and permission refusals run locally");

  await ask("Put 2% milk on the floor beside the cart.");
  await finished(/2% milk on the floor/i);
  await ask("Could you reconcile the displaced sample from this run?");
  await answer(/do you want me to.*2% milk.*yes.*confirm/i);
  assert.equal(await page.locator(".store-ops").getAttribute("data-result"), "complete");
  assert.equal(posts.length, 1);
  await ask("Yes.");
  await finished(/put 2% milk back.*shelf slot.*verified 2/i);
  assert.equal(posts.length, 1, "confirmation executes the verified proposal locally");
  await ask("Tell Jordan.");
  await answer(/what should i tell jordan/i);
  await ask("The milk is back on its shelf.");
  await answer(/do you want me to send jordan.*yes.*confirm/i);
  assert.equal(await page.locator('[data-field="notification-status"]').textContent(), "Quiet");
  await ask("Yes.");
  await finished(/jordan acknowledged the simulated voice message/i);
  assert.equal(posts.length, 1, "associate voice stays within the simulation");
  await ask("Put milk on the floor at Electronics.");
  await finished(/put one carton of milk on the floor at electronics/i);
  await ask("Put oats on the floor in the stockroom.");
  await finished(/put one unit of whole grain oats on the floor at reserve stockroom/i);
  await ask("Search the whole store for items on the ground and put them back where they belong.");
  await answer(/search the mapped store and stockroom/i);
  await finished(/including the stockroom.*spotted 2 floor items.*returned 2.*verified/i, 180_000);
  assert.equal(await page.locator('[data-count="floorReturned"]').textContent(), "2");
  assert.equal(posts.length, 1, "the floor-recovery sweep runs without a provider");
  assert.deepEqual(errors, []);
  console.log("Verified directed returns, inventory, confirmed OpenAI proposal, and mapped floor patrol with two original-slot returns.");
} finally {
  await browser.close();
}
