#!/usr/bin/env node
/**
 * Headless Chrome screenshots of picker, stocker, twin, and ST-M1 end state.
 * Usage: BASE=http://127.0.0.1:48213 node scripts/screenshots.mjs
 * Chrome: --headless=new --no-proxy-server (do not use 8765/8790/8791).
 */
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const BASE = process.env.BASE || "http://127.0.0.1:48213";
const OUT = process.env.OUT || new URL("../screenshots/", import.meta.url).pathname;
const DEBUG_PORT = Number(process.env.DEBUG_PORT || 48214);
const CHROME = process.env.CHROME || "google-chrome";

async function sleep(ms) {
  await new Promise((r) => setTimeout(r, ms));
}

async function waitFor(url, tries = 40) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(500) });
      if (res.ok) return;
    } catch {}
    await sleep(150);
  }
  throw new Error(`timeout waiting for ${url}`);
}

async function cdpSend(ws, method, params, sessionId) {
  const id = cdpSend.nextId = (cdpSend.nextId ?? 0) + 1;
  const msg = { id, method, params };
  if (sessionId) msg.sessionId = sessionId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`CDP timeout ${method}`)), 15000);
    function onMsg(ev) {
      let data;
      try { data = JSON.parse(ev.data); } catch { return; }
      if (data.id === id) {
        clearTimeout(timer);
        ws.removeEventListener("message", onMsg);
        if (data.error) reject(new Error(JSON.stringify(data.error)));
        else resolve(data.result);
      }
    }
    ws.addEventListener("message", onMsg);
    ws.send(JSON.stringify(msg));
  });
}

async function withChrome(fn) {
  const chrome = spawn(CHROME, [
    "--headless=new",
    "--no-proxy-server",
    "--disable-gpu",
    "--hide-scrollbars",
    "--window-size=1440,1100",
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=/tmp/stocktrace-chrome-${DEBUG_PORT}`,
    "about:blank",
  ], { stdio: "ignore" });
  try {
    await waitFor(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
    await fn();
  } finally {
    chrome.kill("SIGTERM");
  }
}

async function screenshot(ws, url, file) {
  const { targetId } = await cdpSend(ws, "Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdpSend(ws, "Target.attachToTarget", { targetId, flatten: true });
  await cdpSend(ws, "Page.enable", {}, sessionId);
  await cdpSend(ws, "Runtime.enable", {}, sessionId);
  const nav = cdpSend(ws, "Page.navigate", { url }, sessionId);
  await new Promise((resolve) => {
    function onMsg(ev) {
      let data;
      try { data = JSON.parse(ev.data); } catch { return; }
      if (data.method === "Page.loadEventFired" && data.sessionId === sessionId) {
        ws.removeEventListener("message", onMsg);
        resolve();
      }
    }
    ws.addEventListener("message", onMsg);
  });
  await nav;
  await sleep(400);
  await cdpSend(ws, "Runtime.evaluate", {
    expression: "document.querySelector('#main')?.scrollIntoView({ block: 'start' })",
  }, sessionId);
  await sleep(500);
  const { data } = await cdpSend(ws, "Page.captureScreenshot", { format: "png", fromSurface: true }, sessionId);
  await writeFile(file, Buffer.from(data, "base64"));
  await cdpSend(ws, "Target.closeTarget", { targetId });
  console.log("wrote", file);
}

await mkdir(OUT, { recursive: true });
await waitFor(`${BASE}/api/health`);
await fetch(`${BASE}/api/reset`, { method: "POST" });

await withChrome(async () => {
  const ver = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`)).json();
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  await screenshot(ws, `${BASE}/#picker`, join(OUT, "picker.png"));
  await screenshot(ws, `${BASE}/#stocker`, join(OUT, "stocker.png"));
  await screenshot(ws, `${BASE}/#twin`, join(OUT, "twin.png"));
  const mil = await fetch(`${BASE}/api/milestone`, { method: "POST", body: "{}" });
  const body = await mil.json();
  if (body.restockTask?.status !== "VERIFIED") {
    throw new Error(`milestone did not verify: ${body.restockTask?.status} ${body.error ?? ""}`);
  }
  await screenshot(ws, `${BASE}/#stocker`, join(OUT, "milestone-1-end.png"));
  ws.close();
});
