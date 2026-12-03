import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const { chromium } = await import(process.env.STOCKTRACE_PLAYWRIGHT_PATH || "playwright");
const base = process.env.STOCKTRACE_URL || "http://127.0.0.1:3000/index.html";
const output = process.env.STOCKTRACE_BROWSER_OUTPUT;
if (output) await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.STOCKTRACE_CHROMIUM,
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

async function station(viewport) {
  const page = await browser.newPage({ viewport, serviceWorkers: "block" });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(new URL("#store", base).href);
  await page.getByRole("heading", { name: "Store operations" }).waitFor();
  const setup = await page.evaluate(() => ({
    canvas: !!document.querySelector(".store-ops canvas"),
    webgl: !!document.createElement("canvas").getContext("webgl2"),
  }));
  assert.deepEqual(setup, { canvas: true, webgl: true });
  await page.getByRole("button", { name: "Mission controls" }).click();
  await page.getByLabel("Speed").selectOption("12");
  const input = page.getByRole("textbox", { name: "Your message to StockTrace" });
  const log = page.getByRole("log", { name: "Command conversation" });
  const latest = log.locator('[data-sender="assistant"]:last-child p');
  const ops = page.locator(".store-ops");
  return {
    page, errors,
    async run(command, pattern, status = "complete") {
      await input.fill(command);
      await input.press("Enter");
      try {
        await latest.filter({ hasText: pattern }).waitFor({ timeout: 90_000 });
        assert.equal(await ops.getAttribute("data-result"), status);
      } catch (error) {
        throw new Error(`${command}: ${await log.innerText()}\nBrowser errors: ${errors.join(", ")}`, { cause: error });
      }
    },
    async evidence(pattern, screenshot) {
      await log.getByRole("button", { name: "View evidence" }).last().click();
      const region = page.getByRole("region", { name: "Workflow evidence" });
      assert.match(await region.innerText(), pattern);
      if (screenshot && output) await page.screenshot({ path: join(output, screenshot) });
      await page.locator('[data-action="close-telemetry"]').click();
    },
  };
}

try {
  const [a, b] = await Promise.all([station({ width: 1440, height: 900 }), station({ width: 1100, height: 800 })]);
  await Promise.all([
    (async () => {
      await a.run("Look up barcode 0291042600031", /2%.*(?:milk|catalog)/i, "needs-review");
      await a.evidence(/0291042600031/);
      await a.run("Get a carton of milk and put it on the floor right here", /(?:placed|put|set).*milk.*floor/i);
      await a.run("Run the go back route", /(?:verified|returned|restored).*\b1\b|\b1\b.*(?:verified|returned|restored)/i);
      await a.evidence(/floor-1.*|milk/i, "floor-recovery.png");
      await a.run("Search reserve bins for oats", /reserve|stockroom/i);
      await a.run("Replay exception REPLAY-WRONG-BAY", /Replay REPLAY-WRONG-BAY passed/i);
      await a.evidence(/"result": "needs-review"/, "exception-replay.png");
    })(),
    (async () => {
      await b.run("Run the go back route", /(?:0|no).*(?:go.back|floor|return)/i);
      await b.run("Approve handoff of SUPPLY-101 to Electronics", /(?:authorization|approved|approval).*SUPPLY-101|SUPPLY-101.*(?:authorization|approved|approval)/i);
      await b.run("Deliver supplies SUPPLY-101 to Electronics", /(?:Electronics|SUPPLY-101).*(?:received|confirmed|receipt|acknowledged)|(?:received|confirmed).*Electronics/i);
      await b.evidence(/Electronics team/i, "associate-handoff.png");
      await b.run("Show the manager task board", /open associate requests.*task outcomes/i);
      await b.evidence(/deliver-supplies/);
    })(),
  ]);
  assert.deepEqual(a.errors, []);
  assert.deepEqual(b.errors, []);
  console.log("Two isolated Chromium sessions passed 9 app workflows and 5 evidence checks, with WebGL and zero page errors.");
} finally {
  await browser.close();
}
