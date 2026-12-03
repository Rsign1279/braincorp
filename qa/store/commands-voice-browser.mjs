import assert from "node:assert/strict";

const { chromium } = await import(process.env.STOCKTRACE_PLAYWRIGHT_PATH || "playwright");
const base = process.env.STOCKTRACE_URL || "http://127.0.0.1:4173/";
const browser = await chromium.launch({
  executablePath: process.env.STOCKTRACE_CHROMIUM,
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

try {
  const page = await browser.newPage({ serviceWorkers: "block", viewport: { width: 1440, height: 1000 } });
  await page.route("**/api/store-agent", route => route.fulfill({ json: { provider: null } }));
  await page.addInitScript(() => {
    window.SpeechRecognition = class {
      start() {
        window.testRecognition = this;
        queueMicrotask(() => this.onstart?.());
      }

      abort() { this.aborted = true; }
    };
  });
  await page.goto(new URL("#store", base).href);
  const chat = page.getByRole("log", { name: "Command conversation" });
  const voiceMessages = chat.locator('[data-sender="voice"]');
  const mic = page.getByRole("button", { name: "Start dictation" });
  const input = page.getByRole("textbox", { name: "Your message to StockTrace" });
  const send = page.getByRole("button", { name: "Send", exact: true });

  const dictate = text => page.evaluate(text => {
    const result = Object.assign([{ transcript: text }], { isFinal: true });
    window.testRecognition.onresult({ results: [result] });
  }, text);

  await mic.click();
  await page.evaluate(() => { window.testLateTranscript = window.testRecognition.onresult; });
  await page.getByRole("button", { name: "Mute microphone" }).click();
  assert.equal(await page.evaluate(() => window.testRecognition.aborted), true);
  await page.evaluate(() => {
    const result = Object.assign([{ transcript: "Scan aisle four" }], { isFinal: true });
    window.testLateTranscript({ results: [result] });
  });
  assert.equal(await voiceMessages.count(), 0);
  assert.equal(await mic.isDisabled(), true);
  await page.getByRole("button", { name: "Unmute microphone" }).click();

  await input.fill("Navigate to Toys");
  await mic.click();
  await dictate("Help");
  await voiceMessages.getByText("Help", { exact: true }).waitFor();
  assert.equal(await input.inputValue(), "Navigate to Toys");
  assert.equal(await send.isEnabled(), true);

  await mic.click();
  const limit = await input.evaluate(element => element.maxLength);
  // The old hard cutoff left the scan instruction and dropped its correction.
  await dictate("Scan aisle eight".padEnd(limit) + " wait stop");
  assert.match(await page.locator(".ops-speech-status").textContent(), /voice request was longer than/i);
  assert.equal(await voiceMessages.count(), 1);
  assert.equal(await input.inputValue(), "Navigate to Toys");

  await mic.click();
  await dictate("Scan aisle eight");
  await chat.getByText(/scanning aisle 8/i).waitFor();
  assert.equal(await voiceMessages.count(), 2);
  assert.equal(await input.inputValue(), "Navigate to Toys");
  assert.equal(await send.isEnabled(), true);
  console.log("Passed voice checks for mute, late callbacks, draft retention, overlength rejection, and a subsequent mission.");
} finally {
  await browser.close();
}
