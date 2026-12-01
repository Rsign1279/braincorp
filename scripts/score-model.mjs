#!/usr/bin/env node
/**
 * Run the open-vocabulary detector in headless Chromium on the bundled shelf images.
 * Writes site/public/model-eval.json from that run. Does not invent scores.
 *
 * Usage: node scripts/score-model.mjs
 */
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { evidenceFromDetections, CONFIDENCE_MIN } from "../app/lib/shelf-vision.mjs";

const ROOT = new URL("../site/public/", import.meta.url).pathname;
const PORT = Number(process.env.SCORE_PORT || 8797);
const CHROME = process.env.CHROME || "google-chrome";
const DEBUG_PORT = Number(process.env.DEBUG_PORT || 9231);
const QUERY = "cereal box";
const THRESHOLD = CONFIDENCE_MIN;

const pageHtml = `<!doctype html>
<meta charset="utf-8">
<title>scoring</title>
<pre id="log"></pre>
<script type="module">
const log = (line) => {
  document.getElementById("log").textContent += line + "\\n";
  window.__STATUS = line;
};
const loadCanvas = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext("2d").drawImage(img, 0, 0);
    resolve(canvas);
  };
  img.onerror = () => reject(new Error("Could not read " + src));
  img.src = src;
});
try {
  log("loading library");
  const mod = await import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1");
  mod.env.allowLocalModels = false;
  mod.env.useBrowserCache = true;
  mod.env.backends.onnx.wasm.numThreads = 1;
  log("loading weights");
  const pipe = await mod.pipeline("zero-shot-object-detection", "Xenova/owlvit-base-patch32", {
    device: "wasm",
    dtype: "q8",
    progress_callback: (update) => {
      const file = update?.file || update?.status || "";
      const raw = Number(update?.progress);
      const pct = Number.isFinite(raw) ? Math.round(raw <= 1 ? raw * 100 : raw) : "";
      window.__STATUS = "weights " + file + " " + pct;
    },
  });
  const pack = await (await fetch("/shelf-eval.json")).json();
  const warmup = pack.images[0];
  log("warmup " + warmup.id);
  const warmImg = await loadCanvas("/samples/" + warmup.file);
  const warmStart = performance.now();
  await pipe(warmImg, ["${QUERY}"], { threshold: 0.02 });
  const warmupMs = Math.round(performance.now() - warmStart);
  const images = [];
  for (const image of pack.images) {
    const img = await loadCanvas("/samples/" + image.file);
    const start = performance.now();
    const output = await pipe(img, ["${QUERY}"], { threshold: 0.02 });
    const latencyMs = Math.round(performance.now() - start);
    const list = Array.isArray(output?.[0]) ? output[0] : output;
    images.push({
      id: image.id,
      file: image.file,
      bayId: image.bayId,
      cereal: image.cereal,
      latencyMs,
      detections: Array.isArray(list) ? list : [],
    });
    log("scored " + image.id + " " + latencyMs + "ms");
  }
  window.__RAW = { warmupMs, images };
  document.title = "scored";
  log("done");
} catch (err) {
  window.__ERROR = err?.message || String(err);
  document.title = "failed";
  log("failed " + window.__ERROR);
}
</script>
`;

function contentType(file) {
  if (file.endsWith(".json")) return "application/json";
  if (file.endsWith(".png")) return "image/png";
  if (file.endsWith(".html")) return "text/html";
  return "application/octet-stream";
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (url.pathname === "/eval.html") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(pageHtml);
    return;
  }
  const rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
  if (!rel || rel.includes("..")) {
    res.writeHead(404);
    res.end();
    return;
  }
  try {
    const body = await readFile(join(ROOT, rel));
    res.writeHead(200, { "content-type": contentType(rel) });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
});

await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));

const chrome = spawn(CHROME, [
  "--headless=new",
  "--no-proxy-server",
  "--disable-gpu",
  "--disable-dev-shm-usage",
  `--remote-debugging-port=${DEBUG_PORT}`,
  `--user-data-dir=/tmp/stocktrace-model-${DEBUG_PORT}`,
  "about:blank",
], { stdio: "ignore" });

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitFor(url, tries = 50) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(500) });
      if (res.ok) return;
    } catch {}
    await sleep(150);
  }
  throw new Error(`timeout waiting for ${url}`);
}

async function cdp(ws, method, params, sessionId) {
  const id = cdp.next = (cdp.next ?? 0) + 1;
  const msg = { id, method, params };
  if (sessionId) msg.sessionId = sessionId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`CDP timeout ${method}`)), 20000);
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

try {
  await waitFor(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
  const ver = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`)).json();
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener("open", res);
    ws.addEventListener("error", rej);
  });
  const { targetId } = await cdp(ws, "Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp(ws, "Target.attachToTarget", { targetId, flatten: true });
  await cdp(ws, "Page.enable", {}, sessionId);
  await cdp(ws, "Runtime.enable", {}, sessionId);
  await cdp(ws, "Page.navigate", { url: `http://127.0.0.1:${PORT}/eval.html` }, sessionId);
  const deadline = Date.now() + 12 * 60 * 1000;
  let last = "";
  let raw = null;
  while (Date.now() < deadline) {
    const state = await cdp(ws, "Runtime.evaluate", {
      expression: "JSON.stringify({ title: document.title, status: window.__STATUS || '', error: window.__ERROR || '', raw: window.__RAW || null })",
      returnByValue: true,
    }, sessionId);
    const snap = JSON.parse(state.result.value);
    if (snap.status && snap.status !== last) {
      last = snap.status;
      console.log(snap.status);
    }
    if (snap.title === "failed") throw new Error(snap.error || "detector failed");
    if (snap.title === "scored" && snap.raw) {
      raw = snap.raw;
      break;
    }
    await sleep(1500);
  }
  ws.close();
  if (!raw) throw new Error("detector did not finish within 12 minutes");

  const pack = JSON.parse(await readFile(join(ROOT, "shelf-eval.json"), "utf8"));
  let found = 0;
  let falsePositives = 0;
  let imagesWithProduct = 0;
  let imagesWithoutProduct = 0;
  const images = raw.images.map((image) => {
    const evidence = evidenceFromDetections({
      detections: image.detections,
      query: QUERY,
      bayId: image.bayId,
      taskSku: "DEMO-CEREAL",
      threshold: THRESHOLD,
      source: "live-detector",
    });
    if (image.cereal > 0) {
      imagesWithProduct += 1;
      if (evidence.found) found += 1;
    } else {
      imagesWithoutProduct += 1;
      if (evidence.found) falsePositives += 1;
    }
    const scores = image.detections
      .map((det) => Number(det?.score ?? det?.confidence))
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => b - a);
    return {
      id: image.id,
      file: image.file,
      bayId: image.bayId,
      cereal: image.cereal,
      found: evidence.found,
      kept: evidence.visibleQty,
      latencyMs: image.latencyMs,
      topScore: scores[0] ?? null,
      boxes: evidence.boxes.map((box) => ({
        xmin: box.xmin, ymin: box.ymin, xmax: box.xmax, ymax: box.ymax, score: box.score,
      })),
    };
  });
  const result = {
    kind: "LIVE",
    detector: "open-vocabulary",
    runtime: "portable",
    device: "wasm",
    dtype: "q8",
    query: QUERY,
    threshold: THRESHOLD,
    seed: pack.seed,
    sampleSize: images.length,
    imagesWithProduct,
    found,
    falsePositives,
    imagesWithoutProduct,
    warmupMs: raw.warmupMs,
    note: "One headless-browser run of the open-vocabulary detector on the generated sample images in this folder. The threshold is the page cutoff and was not searched. A hit means at least one box was kept. This is not a store measurement and it is not the drawing-script color check.",
    images,
  };
  if (result.sampleSize !== pack.sampleSize) {
    throw new Error(`sample size ${result.sampleSize} does not match shelf pack ${pack.sampleSize}`);
  }
  await writeFile(join(ROOT, "model-eval.json"), JSON.stringify(result, null, 2) + "\n");
  console.log(`wrote model-eval.json found ${found}/${imagesWithProduct} false positives ${falsePositives}/${imagesWithoutProduct}`);
} finally {
  chrome.kill("SIGTERM");
  server.close();
}
