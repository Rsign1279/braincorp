import assert from "node:assert/strict";

const { chromium } = await import(process.env.STOCKTRACE_PLAYWRIGHT_PATH || "playwright");
const base = process.env.STOCKTRACE_URL || "http://127.0.0.1:4173/";
const browser = await chromium.launch({
  executablePath: process.env.STOCKTRACE_CHROMIUM,
  args: ["--no-sandbox", "--disable-webgl"],
});

try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  const requests = [];
  const errors = [];
  let propose = () => ({ intent: { action: "mission", mission: "sweep" }, message: "I’ll scan the whole store." });
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/store-agent", async route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { provider: "groq" } });
    const payload = route.request().postDataJSON();
    requests.push(payload);
    const planned = propose;
    const response = await planned(payload);
    await route.fulfill({ json: response }).catch(error => {
      if (planned !== lateProposal) throw error;
    });
  });
  await page.goto(new URL("#store", base).href);
  await page.getByText("Groq · server key", { exact: true }).waitFor();
  const chat = page.getByRole("log", { name: "Command conversation" });
  const input = page.getByRole("textbox", { name: "Your message to StockTrace" });
  const latest = () => chat.locator('[data-sender="assistant"] p').last();
  async function send(text) {
    await input.fill(text);
    await input.press("Enter");
  }
  async function answer(pattern) {
    await chat.locator('[data-sender="assistant"]:last-child p').filter({ hasText: pattern }).waitFor();
    assert.match(await latest().textContent(), pattern);
  }

  await send("Go to Electronics");
  await answer(/navigating to electronics/i);
  assert.equal(requests.length, 0);
  await send("Cancel");
  await answer(/mission cancelled/i);

  await send("Go to the entrance");
  await answer(/which one.*west entrance or east entrance/i);
  propose = () => ({ intent: { action: "navigate", zoneId: "entrance-east" }, message: "I’ll choose the East entrance." });
  await send("I don’t know");
  await answer(/which one.*west entrance or east entrance/i);
  assert.equal(await page.locator(".store-ops").getAttribute("data-result"), "cancelled");
  assert.equal(requests.at(-1).pending.action, "navigate");
  await send("Cancel");
  await answer(/request cleared/i);
  const callsBeforeClarification = requests.length;

  await send("Tell Jordan");
  await answer(/what should i tell Jordan/i);
  await send("Scan aisle 4");
  await answer(/scanning aisle 4/i);
  assert.equal(requests.length, callsBeforeClarification);
  await send("Cancel");
  await answer(/mission cancelled/i);

  await send("Go to");
  await answer(/which aisle or department/i);
  propose = () => ({ intent: { action: "help" }, message: "My name is StockTrace." });
  await send("What’s your name?");
  await answer(/my name is stocktrace/i);
  await send("East entrance");
  await answer(/navigating to east entrance/i);
  assert.equal(requests.length, callsBeforeClarification + 1);
  assert.equal(requests.at(-1).pending.action, "navigate");
  await send("Cancel");
  await answer(/mission cancelled/i);

  propose = () => ({ intent: { action: "place", zoneId: "here", itemId: "milk" }, message: "I’ll place it here." });
  await send("Don’t grab milk and set it on the floor here");
  await answer(/no new task started/i);
  assert.equal(await page.locator(".store-ops").getAttribute("data-result"), "cancelled");

  let release;
  let started;
  const seen = new Promise(resolve => { started = resolve; });
  async function lateProposal() {
    started();
    await new Promise(resolve => { release = resolve; });
    return { intent: { action: "navigate", zoneId: "electronics" }, message: "I’ll navigate." };
  }
  propose = lateProposal;
  await send("Survey where the televisions are displayed");
  await seen;
  await send("Cancel");
  await answer(/request cleared/i);
  release();
  await send("Help");
  await answer(/mapped store tasks/i);
  assert.equal(await chat.getByText(/i’m heading to electronics/i).count(), 0);
  assert.equal(await page.locator(".store-ops").getAttribute("data-result"), "cancelled");

  await page.getByRole("button", { name: "Mission controls", exact: true }).click();
  await page.locator('[data-option="speed"]').selectOption("12");
  await page.locator('[data-action="close-telemetry"]').click();
  propose = () => ({ intent: { action: "navigate", zoneId: "electronics" }, message: "I’ll navigate." });
  await send("Survey where the televisions are displayed");
  await answer(/do you want me to drive to electronics.*confirm/i);
  assert.equal(await page.locator(".store-ops").getAttribute("data-result"), "cancelled");
  await send("No");
  await answer(/keep the cart where it is/i);
  await send("Survey where the televisions are displayed");
  await answer(/do you want me to drive to electronics.*confirm/i);
  const beforeConfirmation = requests.length;
  await send("Yes");
  await answer(/arrived at electronics/i);
  assert.equal(requests.length, beforeConfirmation, "confirmation dispatches the displayed task without asking the provider again");
  assert.equal(await page.locator(".store-ops").getAttribute("data-result"), "complete");

  await send("Get milk from Electronics and check if it’s there");
  await answer(/did not identify milk/i);
  assert.equal(await page.locator(".store-ops").getAttribute("data-result"), "needs-review");
  propose = () => ({ intent: { action: "help" }, message: "The scan didn’t verify milk." });
  await send("What’s your name?");
  await answer(/didn’t verify milk/i);
  assert.equal(requests.at(-1).context.lastItemId, null);

  assert.deepEqual(errors, []);
  console.log("Passed dispatch checks for local precedence, ambiguous follow-ups, negation, late provider replies, explicit confirmation, and wrong-item evidence.");
} finally {
  await browser.close();
}
