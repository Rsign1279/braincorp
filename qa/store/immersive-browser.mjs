import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const { chromium } = await import(process.env.STOCKTRACE_PLAYWRIGHT_PATH || "playwright");
const base = process.env.STOCKTRACE_URL || "http://127.0.0.1:4173/";
const output = process.env.STOCKTRACE_BROWSER_OUTPUT;
if (output) await mkdir(output, { recursive: true });

const testKey = "sk-proj-immersion-test-key-0000";
const secondKey = "sk-immersion-test-key-0000";
const promptProposal = "A short guided relocation to the detergent fixture suits this rehearsal";
const promptInvalid = "I wonder whether the western battery display would make a scenic waypoint";
const promptAbort = "Please opine about the current situation";
const promptMilk = "Could you get the milk from the aisle and check if it's there?";
const promptMilkFollowup = "Thanks, how many did you see?";
const promptUnavailable = "What do you think about today's rehearsal?";
const readOnlyPrompt = "Don't go to Household Chemicals";
const results = [];
let releaseDelayedRequest;
const browser = await chromium.launch({
  executablePath: process.env.STOCKTRACE_CHROMIUM,
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function installBrowserDoubles() {
  const activity = { starts: 0, stops: 0, aborts: 0, abortedFetches: [], spoken: [], providerAudio: [], releasedAudio: [], pausedAudio: 0 };
  window.__immersiveActivity = activity;
  const captureFetch = window.fetch.bind(window);
  window.fetch = (input, options) => {
    const url = new URL(typeof input === "string" ? input : input.url, location.href);
    if (url.pathname === "/web/voice/ready.mp3") return Promise.resolve(new Response(null, { status: 503 }));
    if (url.pathname === "/api/store-agent" && options?.signal) {
      const text = options.body ? JSON.parse(options.body).text : undefined;
      options.signal.addEventListener("abort", () => { activity.abortedFetches.push(text); }, { once: true });
    }
    return captureFetch(input, options);
  };

  window.SpeechRecognition = class {
    start() {
      activity.starts++;
      activity.activeDictation = this;
      queueMicrotask(() => this.onstart?.());
    }
    stop() {
      activity.stops++;
      queueMicrotask(() => {
        const line = Object.assign([{ transcript: activity.nextUtterance ?? "Scan aisle eight", confidence: .98 }], { isFinal: true });
        this.onresult?.({ resultIndex: 0, results: [line] });
        this.onend?.();
      });
    }
    abort() {
      activity.aborts++;
      queueMicrotask(() => {
        const stale = Object.assign([{ transcript: "Late muted transcript", confidence: .95 }], { isFinal: true });
        this.onresult?.({ resultIndex: 0, results: [stale] });
        this.onend?.();
      });
    }
  };
  // Keep this harness deterministic. The real device voice has its own playback check.
  const NativeWorker = window.Worker;
  window.Worker = class extends EventTarget {
    constructor(url, options) {
      super();
      if (!String(url).endsWith("/web/voice-worker.js")) return new NativeWorker(url, options);
    }
    postMessage({ id, text }) {
      if (text) queueMicrotask(() => this.dispatchEvent(new MessageEvent("message", { data: { id, failed: true } })));
    }
    terminate() {}
  };

  const revoke = URL.revokeObjectURL.bind(URL);
  URL.revokeObjectURL = url => { activity.releasedAudio.push(url); revoke(url); };
  let playingAudio;
  activity.finishProviderAudio = () => playingAudio?.onended?.();
  window.Audio = class {
    constructor(url) { this.url = url; }
    async play() {
      playingAudio = this;
      activity.providerAudio.push(this.url);
      queueMicrotask(() => this.onplaying?.());
    }
    pause() {
      if (playingAudio === this) playingAudio = undefined;
      activity.pausedAudio++;
    }
  };
  let utterance;
  activity.finishSpeaking = () => {
    const finished = utterance;
    utterance = null;
    if (finished) finished.dispatchEvent(new Event("end"));
  };
  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    value: {
      getVoices: () => [],
      speak(message) {
        utterance = message;
        activity.spoken.push(message.text);
        queueMicrotask(() => message.dispatchEvent(new Event("start")));
      },
      cancel() { activity.finishSpeaking(); },
    },
  });
}

async function geometry(page, fullscreen = false) {
  const bounds = await page.evaluate(() => {
    const measure = selector => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { top: rect.top, left: rect.left, bottom: rect.bottom, right: rect.right, height: rect.height, width: rect.width };
    };
    return {
      stage: measure(".ops-stage"), canvas: measure(".ops-world"), input: measure("#ops-command-input"),
      viewport: { width: innerWidth, height: innerHeight }, pageWidth: document.documentElement.scrollWidth,
    };
  });
  assert(bounds.pageWidth <= bounds.viewport.width + 2, "document fits viewport width");
  assert(bounds.stage.width >= bounds.viewport.width - 4, "3D stage fills viewport width");
  assert(bounds.stage.height >= bounds.viewport.height - (fullscreen ? 4 : 85), "3D stage occupies the viewport behind the overlay");
  for (const key of ["top", "left", "right", "bottom"]) {
    assert(Math.abs(bounds.canvas[key] - bounds.stage[key]) <= 2, `canvas aligns with stage ${key}`);
  }
  assert(bounds.input.width > 70 && bounds.input.height > 34, "command field remains usable inside the overlay");
  assert(bounds.input.left >= -1 && bounds.input.right <= bounds.viewport.width + 1, "command field stays inside horizontal viewport");
  assert(bounds.input.top >= 0 && bounds.input.bottom <= bounds.viewport.height + 4, "command field stays visible vertically");
}

async function camera(page, name) {
  const button = page.getByRole("button", { name, exact: true });
  await button.click();
  assert.equal(await button.getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator(".ops-stage").getAttribute("data-camera-view"), name.toLowerCase());
}

async function orb(page, state) {
  await page.waitForFunction(value => document.querySelector(".ops-orb")?.dataset.assistantState === value, state);
}

async function reply(page, pattern) {
  try {
    await page.waitForFunction(source => {
      const last = document.querySelector(".ops-chat")?.lastElementChild;
      return last?.dataset.sender === "assistant" && new RegExp(source, "i").test(last.textContent);
    }, pattern.source, { timeout: 25_000 });
  } catch (error) {
    throw new Error(`Expected ${pattern}. Conversation: ${await controls(page).chat.innerText()}`, { cause: error });
  }
}

function controls(page) {
  const chat = page.getByRole("log", { name: "Command conversation" });
  const input = page.getByRole("textbox", { name: "Your message to StockTrace" });
  return {
    chat,
    input,
    async send(text) {
      if (text !== undefined) await input.fill(text);
      await page.getByRole("button", { name: "Send", exact: true }).click();
    },
  };
}

function spokenToggle(page) {
  return page.getByRole("checkbox", { name: "Spoken replies" })
    .or(page.getByRole("button", { name: /^(?:Enable |Disable )?Spoken replies/i })).first();
}

async function openStore(page, { settings = false } = {}) {
  const url = new URL("#store", base);
  if (settings) url.searchParams.set("assistant", "settings");
  await page.goto(url.href, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Store operations" }).waitFor();
  await page.waitForFunction(() => document.querySelector(".ops-world")?.width > 300);
}

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(installBrowserDoubles);

  const requests = [];
  let managedSpeech = false;
  let providerFailure;
  const delayedRequest = deferred();
  let pendingResponse;
  await page.route("**/api/store-agent", async route => {
    const request = route.request();
    if (request.method() === "GET") {
      await route.fulfill({ json: { provider: null, remoteVoice: managedSpeech } });
      return;
    }
    const body = request.postDataJSON();
    requests.push({
      kind: body?.kind,
      text: body?.text,
      history: body?.history,
      authorized: request.headers().authorization === `Bearer ${testKey}`,
      authorizedSecondKey: request.headers().authorization === `Bearer ${secondKey}`,
      hasAuthorization: Boolean(request.headers().authorization),
      hasCredentialInBody: [testKey, secondKey].some(key => request.postData()?.includes(key)),
    });
    if (providerFailure) {
      await route.fulfill(providerFailure);
      return;
    }
    if (body?.kind === "voice") {
      await route.fulfill({
        status: 200,
        headers: { "X-StockTrace-Provider": "groq" },
        contentType: "audio/wav",
        body: Buffer.from("RIFF fixture"),
      });
      return;
    }
    const payload = { action: "navigate", mission: null, zoneId: "chemicals", itemId: null, channel: null, text: null, message: "Proposed navigation." };
    if (body?.text === promptInvalid) payload.zoneId = "../../unsupported-zone";
    if (body?.text === promptMilkFollowup) Object.assign(payload, { action: "help", zoneId: null, message: "I confirmed two cartons in the milk cooler." });
    if (body?.text === promptAbort) {
      pendingResponse = deferred();
      releaseDelayedRequest = pendingResponse.resolve;
      delayedRequest.resolve();
      await pendingResponse.promise;
    }
    try {
      await route.fulfill({ status: 200, json: { message: payload.message, intent: payload } });
    } catch {
      // Cancellation closes a network request before its deliberately delayed fixture can answer.
    }
  });
  await openStore(page);
  await geometry(page);
  await orb(page, "idle");
  await page.waitForFunction(() => document.querySelector(".ops-orb canvas").width > 80);
  for (const name of ["Follow", "Onboard", "Map", "Overview"]) await camera(page, name);
  await page.getByRole("button", { name: "Enter fullscreen", exact: true }).click();
  await page.getByRole("button", { name: "Exit fullscreen", exact: true }).waitFor();
  assert(await page.evaluate(() => document.fullscreenElement?.classList.contains("store-ops") ||
    document.querySelector(".store-ops").classList.contains("ops-expanded")));
  await geometry(page, true);
  await page.getByRole("button", { name: "Exit fullscreen", exact: true }).click();
  await page.getByRole("button", { name: "Enter fullscreen", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => Boolean(document.fullscreenElement || document.querySelector(".ops-expanded"))), false);
  results.push("desktop full-viewport canvas, four camera settings, and fullscreen entry/exit");
  if (output) await page.screenshot({ path: join(output, "stocktrace-immersive-overview.png") });

  await page.getByRole("button", { name: "Mission controls", exact: true }).click();
  await page.locator('[data-option="speed"]').selectOption("1");
  await page.locator('[data-action="close-telemetry"]').click();

  const { chat, send, input } = controls(page);
  assert.equal(await page.evaluate(() => window.__immersiveActivity.starts), 0, "microphone starts only when asked");
  await page.getByRole("button", { name: "Start dictation", exact: true }).click();
  await orb(page, "listening");
  await page.evaluate(() => window.__immersiveActivity.activeDictation.onspeechstart?.());
  await orb(page, "hearing");
  await page.getByRole("button", { name: "Stop dictation", exact: true }).click();
  await chat.locator('[data-sender="voice"]').waitFor();
  assert.equal(await input.inputValue(), "");
  await reply(page, /scan.*aisle 8/i);
  await orb(page, "speaking");
  assert((await page.evaluate(() => window.__immersiveActivity.spoken)).some(text => /aisle 8/i.test(text)));
  await spokenToggle(page).click();
  await send("Cancel");
  await reply(page, /mission cancelled/i);
  const previousAborts = await page.evaluate(() => window.__immersiveActivity.aborts);

  await page.getByRole("button", { name: "Start dictation", exact: true }).click();
  await orb(page, "listening");
  await page.getByRole("button", { name: "Mute microphone", exact: true }).click();
  await orb(page, "muted");
  assert.equal(await input.inputValue(), "");
  assert.equal(await chat.locator('[data-sender="voice"]').count(), 1, "a late transcript cannot send a muted command");
  assert.equal(await page.evaluate(() => window.__immersiveActivity.aborts), previousAborts + 1);
  await page.getByRole("button", { name: "Unmute microphone", exact: true }).click();
  await orb(page, "idle");
  assert.equal(await page.evaluate(() => window.__immersiveActivity.starts), 2, "unmute does not resume capture");

  await page.getByRole("button", { name: "Start dictation", exact: true }).click();
  await orb(page, "listening");
  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Hardware" }).click();
  await page.waitForURL(/#hardware$/);
  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Store operations" }).click();
  await page.waitForURL(/#store$/);
  await orb(page, "idle");
  assert.equal(await page.evaluate(() => window.__immersiveActivity.aborts), previousAborts + 2, "leaving the store stops capture");
  assert.equal(await input.inputValue(), "");
  results.push("a final voice transcript dispatches automatically and mute or hash navigation cancels capture");

  const spokenBeforeToggle = await page.evaluate(() => window.__immersiveActivity.spoken.length);
  await send("How do you verify a restock?");
  await reply(page, /60 percent/i);
  assert.equal(await page.evaluate(() => window.__immersiveActivity.spoken.length), spokenBeforeToggle);
  await spokenToggle(page).click();
  await send("How do you verify a restock?");
  await reply(page, /60 percent/i);
  await orb(page, "speaking");
  const utterance = await page.evaluate(() => window.__immersiveActivity.spoken.at(-1));
  assert.match(utterance, /60 percent/i);
  await page.evaluate(() => window.__immersiveActivity.finishSpeaking());
  await orb(page, "idle");
  await spokenToggle(page).click();
  results.push("the spoken replies toggle controls typed responses and the speaking orb");

  managedSpeech = true;
  await page.reload({ waitUntil: "domcontentloaded" });
  await orb(page, "idle");
  await page.getByRole("button", { name: "Mission controls", exact: true }).click();
  await page.locator('[data-option="speed"]').selectOption("1");
  await page.locator('[data-action="close-telemetry"]').click();
  await send("Scan aisle eight");
  await reply(page, /scan.*aisle 8/i);
  await send("Cancel");
  await reply(page, /mission cancelled/i);
  const settings = page.getByRole("button", { name: "Assistant settings", exact: true });
  const dialog = page.locator(".ops-settings");
  const key = dialog.getByLabel("API key");
  async function connect(credential = testKey) {
    await settings.click();
    assert.equal(await key.getAttribute("type"), "password", "credential entry is a password field");
    await key.fill(credential);
    await dialog.getByRole("button", { name: "Use key", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await key.inputValue(), "", "using the key clears the form field");
    assert.match(await page.locator("[data-connection]").textContent(), /Assistant connected/);
  }
  await connect();
  const spokenBeforeProvider = await page.evaluate(() => window.__immersiveActivity.spoken.length);
  await spokenToggle(page).click();
  await orb(page, "speaking");
  const remoteVoice = await page.evaluate(() => window.__immersiveActivity.providerAudio.at(-1));
  assert.match(remoteVoice, /^blob:/);
  assert.equal(await page.evaluate(() => window.__immersiveActivity.spoken.length), spokenBeforeProvider);
  assert(requests.some(request => request.kind === "voice" && !request.hasAuthorization && !request.hasCredentialInBody));
  await spokenToggle(page).click();
  await orb(page, "idle");
  assert(await page.evaluate(url => window.__immersiveActivity.releasedAudio.includes(url), remoteVoice));
  results.push("configured replies play mocked provider audio and release its object URL on mute");
  await send(promptInvalid);
  await reply(page, /which product you want checked or where/i);
  assert.equal(await page.locator(".store-ops").getAttribute("data-result"), "cancelled");
  await send(readOnlyPrompt);
  await reply(page, /keep the cart where it is|no new task started/i);
  assert.equal(await page.locator(".store-ops").getAttribute("data-result"), "cancelled");

  await send(promptProposal);
  await reply(page, /do you want me to drive to household chemicals.*confirm/i);
  assert.equal(await page.locator(".store-ops").getAttribute("data-result"), "cancelled");
  await send("Yes");
  await reply(page, /heading to household chemicals/i);
  assert.equal(await page.locator(".store-ops").getAttribute("data-result"), "pending");
  await send("Cancel");
  await reply(page, /mission cancelled/i);
  assert.equal(await page.locator(".store-ops").getAttribute("data-result"), "cancelled");

  const delayedPost = page.waitForRequest(request => request.url().endsWith("/api/store-agent") && request.postData()?.includes(promptAbort));
  await send(promptAbort);
  await delayedPost;
  await orb(page, "thinking");
  await delayedRequest.promise;
  assert(pendingResponse, "the delayed provider fixture should receive the command");
  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Hardware" }).click();
  await page.waitForURL(/#hardware$/);
  await page.waitForFunction(prompt => window.__immersiveActivity.abortedFetches.includes(prompt), promptAbort);
  pendingResponse.resolve();
  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Store operations" }).click();
  await page.waitForURL(/#store$/);
  await orb(page, "idle");
  assert.equal(await page.locator(".store-ops").getAttribute("data-result"), "cancelled", "an aborted reply cannot start a late task");
  assert.match(await page.locator("[data-connection]").textContent(), /Local assistant/,
    "leaving Store Operations clears the provider credential");
  assert(requests.length >= 3);
  assert(requests.every(request => !request.hasCredentialInBody &&
    (request.kind === "voice" ? !request.hasAuthorization : request.authorized)),
    "credential appears only in the same-origin chat Authorization header");
  assert.equal(await page.evaluate(keyValue => {
    const values = [localStorage, sessionStorage].flatMap(storage => Object.values(storage));
    return [...values, document.cookie, document.body.innerText].some(value => value.includes(keyValue));
  }, testKey), false, "key stays out of persisted storage and visible text");
  results.push("OpenAI waits for confirmation of inferred tasks and rejects invalid, negated, and stale responses without exposing credentials");

  await connect();
  await settings.click();
  await dialog.getByRole("button", { name: "Disconnect", exact: true }).click();
  if (await dialog.isVisible()) await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  const requestCount = requests.length;
  await send(promptProposal);
  await reply(page, /which product you want checked/i);
  assert.equal(requests.length, requestCount, "disconnect clears the remote credential and uses local handling");

  await page.getByRole("button", { name: "Mission controls", exact: true }).click();
  await page.locator('[data-option="speed"]').selectOption("12");
  await page.locator('[data-action="close-telemetry"]').click();
  await send("Notify Jordan to check the cereal label");
  await reply(page, /simulated phone message/i);
  await page.waitForFunction(() => document.querySelector(".store-ops")?.dataset.done === "true", null, { timeout: 30_000 });
  assert.equal(await page.locator('[data-field="notification-status"]').textContent(), "Acknowledged");
  assert.match(await page.locator(".ops-dialogue").textContent(), /Jordan.+cereal label|cereal label.+Jordan/i);
  assert.equal(requests.length, requestCount, "associate exchange is local to the simulation");
  results.push("disconnect stops remote requests and simulated Jordan acknowledgement remains local");
  await connect(secondKey);
  const voiceFirstRequest = requests.length;
  const browserSpeechCount = await page.evaluate(() => window.__immersiveActivity.spoken.length);
  await spokenToggle(page).click();
  await orb(page, "speaking");
  await page.evaluate(() => window.__immersiveActivity.finishProviderAudio());
  await orb(page, "idle");
  const helpVoice = page.waitForRequest(request =>
    request.url().endsWith("/api/store-agent") && request.method() === "POST" &&
    request.postDataJSON()?.kind === "voice" && /what should i do first/i.test(request.postDataJSON().text));
  await send("Help");
  await reply(page, /try.*scan the whole store/i);
  const spokenHelp = (await helpVoice).postDataJSON().text;
  assert(spokenHelp.length <= 200 && !spokenHelp.includes("Scan the whole store"));
  await orb(page, "speaking");
  await page.evaluate(() => window.__immersiveActivity.finishProviderAudio());
  await orb(page, "idle");
  await page.evaluate(text => { window.__immersiveActivity.nextUtterance = text; }, promptMilk);
  const countAudio = page.waitForRequest(request =>
    request.url().endsWith("/api/store-agent") && request.method() === "POST" &&
    request.postDataJSON()?.kind === "voice" && /found 2 cartons of milk/i.test(request.postDataJSON().text));
  await page.getByRole("button", { name: "Start dictation", exact: true }).click();
  await orb(page, "listening");
  await page.getByRole("button", { name: "Stop dictation", exact: true }).click();
  await reply(page, /(?:go to|heading to) the milk cooler/i);
  await orb(page, "speaking");
  assert(!requests.slice(voiceFirstRequest).some(request => /found 2 cartons of milk/i.test(request.text)),
    "verified count narration queues behind the guidance");
  await page.evaluate(() => window.__immersiveActivity.finishProviderAudio());
  await reply(page, /found 2 cartons of milk in the cooler/i);
  await countAudio;
  await orb(page, "speaking");
  assert.equal(await page.locator(".store-ops").getAttribute("data-result"), "complete");
  assert.match(await page.locator("[data-field=inventory]").textContent(), /Shelf 2 of 2 expected/);
  assert.equal(await page.evaluate(() => window.__immersiveActivity.spoken.length), browserSpeechCount);
  const voiceRequests = requests.slice(voiceFirstRequest);
  assert(voiceRequests.every(request => request.kind === "voice" && !request.hasAuthorization && !request.hasCredentialInBody),
    "Groq supplies audio while the stock check runs locally");
  await spokenToggle(page).click();
  await page.getByRole("button", { name: "Mission controls", exact: true }).click();
  await page.locator('[data-option="speed"]').selectOption("6");
  await page.locator('[data-action="close-telemetry"]').click();
  const callsBeforeFollowup = requests.length;
  await send(promptMilkFollowup);
  await reply(page, /confirmed two cartons/i);
  const followupRequests = requests.slice(callsBeforeFollowup);
  assert.equal(followupRequests.length, 1, "the conversational follow-up uses OpenAI chat with spoken replies off");
  assert(followupRequests.every(request => request.kind === "chat" && request.authorizedSecondKey && !request.hasCredentialInBody));
  assert(followupRequests[0].history.some(entry => entry.role === "assistant" && /found 2 cartons of milk/.test(entry.text)));
  await send(secondKey);
  await dialog.waitFor();
  assert(!await controls(page).chat.textContent().then(content => content.includes(secondKey)));
  assert.equal(requests.length, callsBeforeFollowup + 1, "a key pasted into chat should never be sent");
  results.push("Groq speaks concise guidance and the verified count while the dictated stock check dispatches locally");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();

  const callsBeforeNavigation = requests.length;
  await send("Go to Electronics");
  await reply(page, /navigating to electronics/i);
  await reply(page, /arrived at electronics/i);
  assert.equal(await page.locator(".store-ops").getAttribute("data-result"), "complete");
  assert.equal(requests.length, callsBeforeNavigation, "the contradictory but valid navigation fixture cannot replace a mapped instruction");
  results.push("the provider's valid Chemicals proposal cannot override an explicit Electronics destination");

  providerFailure = { status: 429, json: { code: "rate_limited" } };
  await send(promptUnavailable);
  await reply(page, /The assistant is busy/i);
  assert.equal(requests.length, callsBeforeNavigation + 1, "the conversational fixture actually entered the rate-limited provider");
  providerFailure = { status: 502, json: { code: "provider_error" } };
  await send(promptUnavailable);
  await reply(page, /The assistant is currently unavailable/i);
  assert.equal(requests.length, callsBeforeNavigation + 2, "conversational requests report an unavailable provider");
  const callsBeforePlacement = requests.length;
  await send("go get some and put it on the floor");
  await reply(page, /Where should I set a carton of milk down/i);
  await send("milk");
  await reply(page, /Where should I set a carton of milk down/i);
  await send("where you are ight now");
  await reply(page, /I’ll get a carton of milk and set it on the floor/i);
  await reply(page, /I put one carton of milk on the floor beside the spot where I started/i);
  assert.equal(await page.locator(".store-ops").getAttribute("data-result"), "complete");
  assert.equal(requests.length, callsBeforePlacement, "floor-placement clarification can finish without OpenAI");
  await send(promptMilk);
  await reply(page, /found 1 carton of milk in the cooler/i);
  assert.equal(requests.length, callsBeforePlacement, "verification of the remaining carton also runs locally during the outage");
  results.push("OpenAI rate limits and unavailable responses leave local placement and stock verification available");

  assert.deepEqual(errors, []);
  await page.close();

  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1,
    isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await phone.addInitScript(() => {
    Object.defineProperty(window, "SpeechRecognition", { value: undefined });
    Object.defineProperty(window, "webkitSpeechRecognition", { value: undefined });
    HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error("Fullscreen unavailable in this test browser"));
  });
  await phone.route("**/api/store-agent", route => route.fulfill({ json: { provider: null, remoteVoice: false } }));
  await openStore(phone, { settings: true });
  const phoneDialog = phone.getByRole("dialog", { name: "Connect an AI provider" });
  await phoneDialog.getByLabel("API key").waitFor();
  assert.equal(await phoneDialog.getByLabel("API key").evaluate(el => el === document.activeElement), true);
  await phoneDialog.getByRole("button", { name: "Close", exact: true }).click();
  await geometry(phone);
  assert.equal(await phone.getByRole("button", { name: "Start dictation", exact: true }).isDisabled(), true);
  assert.equal(await phone.locator('[data-action="fullscreen"]').isVisible(), false);
  await phone.setViewportSize({ width: 600, height: 844 });
  await phone.getByRole("button", { name: "Enter fullscreen", exact: true }).click();
  await phone.getByRole("button", { name: "Exit fullscreen", exact: true }).waitFor();
  assert.equal(await phone.locator(".store-ops").evaluate(element => element.classList.contains("ops-expanded")), true);
  await geometry(phone, true);
  await phone.getByRole("button", { name: "Exit fullscreen", exact: true }).click();
  assert.equal(await phone.locator(".store-ops").evaluate(element => element.classList.contains("ops-expanded")), false);
  await phone.setViewportSize({ width: 390, height: 844 });
  await controls(phone).send("Help");
  await reply(phone, /mapped store tasks/i);
  if (output) await phone.screenshot({ path: join(output, "stocktrace-immersive-mobile.png") });
  results.push("mobile viewport stays full-screen, expansion works without native fullscreen, and typing remains available without speech");
  console.log(JSON.stringify({ passed: results.length, results }, null, 2));
} catch (error) {
  console.error(JSON.stringify({ completedBeforeFailure: results }, null, 2));
  throw error;
} finally {
  releaseDelayedRequest?.();
  await browser.close();
}
