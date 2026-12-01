import { evidenceFromDetections } from "../app/lib/shelf-vision.mjs";
import { reachPlaced } from "../app/lib/scenarios.mjs";
import { session } from "./static-api.js";

let samplesPending = null;

export function loadSamples() {
  if (!samplesPending) {
    samplesPending = Promise.all([
      fetch("/web/shelf-eval.json").then((res) => {
        if (!res.ok) throw new Error("Sample score file is missing.");
        return res.json();
      }),
      fetch("/web/model-eval.json").then((res) => (res.ok ? res.json() : null)),
    ]).then(([pack, model]) => ({ ...pack, model }));
  }
  return samplesPending;
}

function evidenceForImage(image, query, taskSkuValue) {
  const boxes = image.recorded?.[query] ?? (query === "cereal box" ? image.boxes : []);
  return evidenceFromDetections({
    detections: (boxes ?? []).map((box) => ({ box, score: null, label: "recorded" })),
    query,
    bayId: image.bayId,
    taskSku: taskSkuValue,
    source: "recorded-fallback",
  });
}

const store = { lastEvidence: null };
const taskSku = () => session.engine.getState().restockTask.sku;
const refreshApp = () => globalThis.StockTraceUI?.refresh?.();

const MODEL = "Xenova/owlvit-base-patch32";
const MODEL_URL = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1";
const QUERIES = ["cereal box", "lookalike box", "oats box"];

let loader = null;
let detector = null;
let runtime = "";
let cameraOn = false;
let stream = null;
let cameraTimer = 0;
let busy = false;
let lastDraw = null;

const $ = (id) => document.getElementById(id);

export function wireShelf() {
  const chips = $("query-chips");
  for (const query of QUERIES) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn ghost";
    button.textContent = query;
    button.addEventListener("click", () => {
      $("query").value = query;
      if (lastDraw?.image) showSample(lastDraw.image);
    });
    chips.append(button);
  }
  $("load-detector").addEventListener("click", () => startDetector());
  $("own-photo").addEventListener("click", () => $("upload").click());
  $("use-camera").addEventListener("click", () => startCamera());
  $("stop-camera").addEventListener("click", () => stopCamera());
  $("upload").addEventListener("change", (ev) => onUpload(ev.target.files?.[0]));
  $("apply-check").addEventListener("click", () => applyLast());
  $("score-live").addEventListener("click", () => scoreLive());
  $("threshold").addEventListener("change", () => {
    if (lastDraw?.source === "live-detector" && lastDraw.raw) repaintLive(lastDraw.raw, lastDraw.bayId);
  });
  loadSamples().then(renderSamples).catch((err) => {
    $("eval-card").textContent = err.message;
  });
}

export function stopCamera() {
  cameraOn = false;
  clearTimeout(cameraTimer);
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  $("stop-camera").hidden = true;
  $("use-camera").hidden = false;
}

function threshold() {
  const value = Number($("threshold").value);
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.1;
}

function setTag(text, kind) {
  const el = $("detector-tag");
  el.textContent = text;
  el.className = `tag ${kind}`;
}

function setStatus(text) {
  $("detector-status").textContent = text;
}

function setProgress(value) {
  const bar = $("detector-progress");
  if (value == null) {
    bar.hidden = true;
    bar.removeAttribute("value");
    return;
  }
  bar.hidden = false;
  bar.value = value;
}

async function detectorConfig() {
  try {
    const pack = await loadSamples();
    if (pack?.model?.kind === "LIVE") return pack.model;
  } catch {
    /* recorded samples still work */
  }
  return null;
}

async function startDetector() {
  if (detector) {
    setProgress(null);
    setStatus(`Live detector is ready (${runtime}).`);
    return detector;
  }
  const button = $("load-detector");
  button.disabled = true;
  setTag("Loading", "live");
  setProgress(0);
  setStatus("Loading the detector library from a public CDN. No key is used. Sample photos still show recorded boxes.");
  try {
    const config = await detectorConfig();
    detector = await loadDetector((update) => {
      const raw = Number(update?.progress);
      const pct = Number.isFinite(raw) ? Math.round(raw <= 1 ? raw * 100 : raw) : null;
      const file = update?.file || update?.status || "weights";
      if (pct != null) setProgress(pct);
      setStatus(`Loading ${file}${pct == null ? "" : ` ${pct}%`}. Recorded sample boxes still work while this runs.`);
    }, config?.modelId || MODEL);
    setProgress(null);
    setTag(runtime === "graphics processor" ? "Live, graphics" : "Live, portable", "live");
    setStatus(`Live detector ready on the ${runtime}. Weights came from a public CDN.`);
    return detector;
  } catch (err) {
    loader = null;
    detector = null;
    setProgress(null);
    setTag("Recorded fallback", "recorded");
    setStatus(`The live detector failed to load: ${err?.message || "unknown error"}. No live score was invented. Sample photos keep their recorded boxes.`);
    return null;
  } finally {
    button.disabled = false;
  }
}

function loadDetector(onProgress, modelId) {
  if (!loader) {
    loader = actuallyLoad(onProgress, modelId).catch((err) => {
      loader = null;
      throw err;
    });
  }
  return loader;
}

async function actuallyLoad(onProgress, modelId) {
  const mod = await import(/* @vite-ignore */ MODEL_URL);
  mod.env.allowLocalModels = false;
  mod.env.useBrowserCache = true;
  mod.env.backends.onnx.wasm.numThreads = 1;
  let preferGpu = false;
  try { preferGpu = Boolean(await navigator.gpu?.requestAdapter?.()); } catch { preferGpu = false; }
  const attempts = preferGpu
    ? [["webgpu", "q8", "graphics processor"], ["wasm", "q8", "portable runtime"]]
    : [["wasm", "q8", "portable runtime"]];
  let last = null;
  for (const [device, dtype, label] of attempts) {
    try {
      const pipe = await mod.pipeline("zero-shot-object-detection", modelId, {
        device,
        dtype,
        progress_callback: onProgress,
      });
      runtime = label;
      return pipe;
    } catch (err) {
      last = err;
    }
  }
  throw last ?? new Error("detector unavailable");
}

function toCanvas(source) {
  if (source instanceof HTMLCanvasElement) return source;
  const canvas = document.createElement("canvas");
  const width = source.naturalWidth || source.videoWidth || source.width;
  const height = source.naturalHeight || source.videoHeight || source.height;
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d").drawImage(source, 0, 0, width, height);
  return canvas;
}

function tileCanvases(canvas) {
  const regions = [{ canvas, ox: 0, oy: 0 }];
  const w = canvas.width;
  const h = canvas.height;
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 2; col++) {
      const cw = Math.round(w * 0.62);
      const ch = Math.round(h * 0.62);
      const x = Math.min(w - cw, Math.round(col * (w - cw)));
      const y = Math.min(h - ch, Math.round(row * (h - ch)));
      const tile = document.createElement("canvas");
      tile.width = cw;
      tile.height = ch;
      tile.getContext("2d").drawImage(canvas, x, y, cw, ch, 0, 0, cw, ch);
      regions.push({ canvas: tile, ox: x, oy: y });
    }
  }
  return regions;
}

async function useTiles() {
  const config = await detectorConfig();
  return Boolean(config?.tile);
}

async function detect(source, query) {
  const pipe = detector || await startDetector();
  if (!pipe) return [];
  const canvas = toCanvas(source);
  const regions = (await useTiles()) ? tileCanvases(canvas) : [{ canvas, ox: 0, oy: 0 }];
  const all = [];
  for (const region of regions) {
    const output = await pipe(region.canvas, [query], { threshold: 0.02 });
    const list = Array.isArray(output?.[0]) ? output[0] : output;
    for (const det of (Array.isArray(list) ? list : [])) {
      const box = det.box || det;
      all.push({
        score: det.score,
        label: det.label || query,
        box: {
          xmin: (box.xmin ?? 0) + region.ox,
          ymin: (box.ymin ?? 0) + region.oy,
          xmax: (box.xmax ?? 0) + region.ox,
          ymax: (box.ymax ?? 0) + region.oy,
        },
      });
    }
  }
  return all;
}

function renderSamples(pack) {
  const grid = $("sample-grid");
  grid.replaceChildren();
  for (const image of pack.images) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "sample";
    const img = document.createElement("img");
    img.src = `/web/samples/${image.file}`;
    img.alt = `Generated shelf bay ${image.bayId}, ${image.cereal} cereal box${image.cereal === 1 ? "" : "es"}`;
    const caption = document.createElement("span");
    caption.textContent = `${image.bayId} · ${image.cereal} ${image.cereal === 1 ? "box" : "boxes"}`;
    button.append(img, caption);
    button.addEventListener("click", () => {
      $("shelf-canvas").scrollIntoView({ block: "nearest" });
      showSample(image);
    });
    grid.append(button);
  }
  const card = $("eval-card");
  const model = pack.model;
  if (model?.query) $("query").value = model.query;
  if (typeof model?.threshold === "number") $("threshold").value = Number(model.threshold).toFixed(2);
  const drawing = `<p class="muted"><span class="tag sim">SIMULATED</span> Generator rectangles: ${pack.found}/${pack.imagesWithProduct} images where the script placed a cereal box, ${pack.falsePositives} false positives. Seed ${pack.seed}. Sample size ${pack.sampleSize}. This is not the model's accuracy.</p>`;
  if (model?.kind === "LIVE") {
    const frame = model.tile ? "Overlapping tiles." : "Full frame.";
    const seconds = typeof model.latencyAvgMs === "number" ? `${(model.latencyAvgMs / 1000).toFixed(1)} s` : "n/a";
    card.innerHTML = `
      <h2>Recorded detector result <span class="tag recorded">RECORDED</span></h2>
      <p class="muted">A measured detector result on generated shelf images, not store photos. It was computed ahead of time and is replayed here.</p>
      <dl class="figures">
        <div><dt>${model.found}/${model.imagesWithProduct}</dt><dd>images with the product had a box kept</dd></div>
        <div><dt>${model.falsePositives}/${model.imagesWithoutProduct}</dt><dd>images without it still got a box (false positives)</dd></div>
        <div><dt>${seconds}</dt><dd>per image on a desktop CPU, average</dd></div>
      </dl>
      <div class="kv">
        <b>Time per image</b><span>${model.latencyAvgMs ?? "n/a"} ms average after a ${model.warmupMs ?? "n/a"} ms warmup</span>
        <b>Setting</b><span>query “${model.query}”, threshold ${model.threshold}. ${frame}</span>
        <b>Scored on</b><span>seed ${model.seed}, ${model.sampleSize} images. Validation seed ${model.validationSeed ?? "n/a"}, ${model.validationSize ?? "n/a"} images.</span>
      </div>
      <details>
        <summary>How this was measured</summary>
        <p class="muted">${model.rule || ""} ${model.note}</p>
        ${drawing}
      </details>
    `;
    const opening = pack.images.find((image) => image.id === "b3-two") || pack.images[0];
    if (opening) showSample(opening);
  } else {
    card.innerHTML = `
      <h2>Detector result <span class="tag sim">SIMULATED</span></h2>
      <p class="muted">No measured detector result is published. The numbers below are the drawing script only.</p>
      ${drawing}
    `;
  }
}

async function showSample(image) {
  stopCamera();
  const query = $("query").value.trim() || "cereal box";
  const img = await loadImage(`/web/samples/${image.file}`);
  const evidence = evidenceForImage(image, query, taskSku());
  paint(img, evidence.boxes, "RECORDED");
  lastDraw = { image, source: "recorded-fallback", evidence, bayId: image.bayId };
  store.lastEvidence = evidence;
  listBoxes(evidence, "RECORDED");
  setTag("Recorded fallback", "recorded");
  setStatus(`Recorded boxes for “${query}” in bay ${image.bayId}. ${evidence.found ? `${evidence.visibleQty} kept.` : "Nothing kept, so the task stays open."}`);
  if (detector) {
    try {
      const raw = await detect(img, query);
      repaintLive(raw, image.bayId, img);
    } catch (err) {
      setStatus(`Recorded boxes are showing. The live pass failed: ${err?.message || "error"}.`);
    }
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not read that image."));
    img.src = src;
  });
}

function paint(source, boxes, tag) {
  const canvas = $("shelf-canvas");
  const width = source.naturalWidth || source.videoWidth || source.width;
  const height = source.naturalHeight || source.videoHeight || source.height;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(source, 0, 0, width, height);
  ctx.lineWidth = Math.max(2, width / 160);
  ctx.font = `600 ${Math.max(11, Math.round(width / 40))}px "Atkinson Hyperlegible Next Variable", system-ui, sans-serif`;
  ctx.strokeStyle = tag === "LIVE" ? "#3dba74" : "#c9bcff";
  ctx.fillStyle = tag === "LIVE" ? "#3dba74" : "#c9bcff";
  for (const box of boxes) {
    const w = box.xmax - box.xmin;
    const h = box.ymax - box.ymin;
    ctx.strokeRect(box.xmin, box.ymin, w, h);
    const text = box.score == null ? "sample" : `${Math.round(box.score * 100)}%`;
    const y = Math.max(16, box.ymin - 6);
    const tw = ctx.measureText(text).width + 8;
    ctx.fillRect(box.xmin, y - 14, tw, 18);
    ctx.fillStyle = "#0a1016";
    ctx.fillText(text, box.xmin + 4, y);
    ctx.fillStyle = tag === "LIVE" ? "#3dba74" : "#c9bcff";
  }
}

function listBoxes(evidence, tag) {
  const list = $("box-list");
  list.replaceChildren();
  const kind = tag === "LIVE" ? "live" : "recorded";
  const label = tag === "LIVE" ? "Live" : "Recorded";
  const add = (text) => {
    const item = document.createElement("li");
    const mark = document.createElement("span");
    mark.className = `tag ${kind}`;
    mark.textContent = label;
    item.append(mark, document.createTextNode(` ${text}`));
    list.append(item);
  };
  if (!evidence.boxes.length) {
    add("No box kept, so the shelf check will not close.");
    return;
  }
  evidence.boxes.forEach((box, index) => {
    const score = box.score == null ? "from the sample, not a model score" : `${Math.round(box.score * 100)}% confidence`;
    add(`Box ${index + 1} in ${evidence.bayId}, ${score}`);
  });
}

function repaintLive(raw, bayId, source) {
  const query = $("query").value.trim() || "cereal box";
  const evidence = evidenceFromDetections({
    detections: raw,
    query,
    bayId,
    taskSku: taskSku(),
    threshold: threshold(),
    source: "live-detector",
  });
  if (source) paint(source, evidence.boxes, "LIVE");
  else if (lastDraw?.element) paint(lastDraw.element, evidence.boxes, "LIVE");
  lastDraw = { ...lastDraw, source: "live-detector", evidence, raw, bayId, element: source || lastDraw?.element };
  store.lastEvidence = evidence;
  listBoxes(evidence, "LIVE");
  setTag(runtime === "graphics processor" ? "Live, graphics" : "Live, portable", "live");
  const kept = evidence.visibleQty;
  setStatus(kept
    ? `Live detector kept ${kept} box${kept === 1 ? "" : "es"} at or above ${threshold()}.`
    : `Live detector kept nothing at or above ${threshold()}. The task stays open.`);
}

async function onUpload(file) {
  if (!file) return;
  stopCamera();
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    paint(img, [], "LIVE");
    lastDraw = { element: img, bayId: "B3", source: "upload" };
    store.lastEvidence = null;
    setStatus(`Photo “${file.name}” is on screen. Loading the live detector, then drawing only boxes it returns.`);
    const pipe = await startDetector();
    if (!pipe) {
      setStatus("The uploaded photo was not scored. The detector failed to load, and an upload has no recorded boxes.");
      return;
    }
    const published = await detectorConfig();
    const pace = published?.latencyAvgMs ? ` The published desktop run averaged ${published.latencyAvgMs} ms per image.` : "";
    setStatus(`Running the live detector on the uploaded photo.${pace} Nothing is drawn until it returns.`);
    const raw = await detect(img, $("query").value.trim() || "cereal box");
    repaintLive(raw, "B3", img);
  } catch (err) {
    setStatus(`The upload could not be scored: ${err.message}`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    setStatus("This browser has no camera API. Upload a photo or pick a sample.");
    return;
  }
  setStatus("Asking for the camera, then loading the live detector. No boxes are drawn until it returns them.");
  const pipe = await startDetector();
  if (!pipe) {
    setStatus("Camera was not started. The live detector failed to load, so this page will not draw boxes on a live frame.");
    return;
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
  } catch (err) {
    setStatus(`Camera permission was blocked (${err?.name || "not allowed"}). The detector is still loaded. Sample photos and uploads still work.`);
    return;
  }
  cameraOn = true;
  $("stop-camera").hidden = false;
  $("use-camera").hidden = true;
  const video = document.createElement("video");
  video.playsInline = true;
  video.muted = true;
  video.srcObject = stream;
  await video.play();
  lastDraw = { element: video, bayId: "B3", source: "camera" };
  const tick = async () => {
    if (!cameraOn) return;
    paint(video, lastDraw?.evidence?.boxes ?? [], detector ? "LIVE" : "RECORDED");
    if (detector && !busy) {
      busy = true;
      try {
        const raw = await detect(video, $("query").value.trim() || "cereal box");
        if (cameraOn) repaintLive(raw, "B3", video);
      } catch (err) {
        setStatus(`Camera is on. The detector paused: ${err?.message || "error"}.`);
      } finally {
        busy = false;
      }
    } else if (!detector) {
      setStatus("Camera is live, but boxes wait until the detector loads. Nothing is being invented on this frame.");
    }
    cameraTimer = window.setTimeout(tick, 900);
  };
  tick();
}

function applyLast() {
  const evidence = store.lastEvidence;
  const out = $("apply-result");
  if (!evidence) {
    out.textContent = "Pick a sample or run the detector before applying a check.";
    return;
  }
  try {
    const engine = session.engine;
    const status = engine.getState().restockTask.status;
    if (status !== "PLACED" && status !== "PARTIAL") {
      engine.reset();
      reachPlaced(engine);
    }
    const state = engine.shelfCheck({
      bayId: evidence.bayId,
      sku: evidence.sku,
      visibleQty: evidence.visibleQty,
      skuDecoded: evidence.skuDecoded,
      bayDecoded: evidence.bayDecoded,
      source: evidence.source,
    });
    refreshApp();
    const tag = evidence.source === "live-detector" ? "LIVE" : "RECORDED";
    const closed = state.restockTask.status;
    out.textContent = `${tag} shelf evidence. Task is ${closed}. The tote and the lift on this path are SIMULATED. ${state.message || ""}`.trim();
  } catch (err) {
    out.textContent = err.message;
  }
}

async function scoreLive() {
  const out = $("live-score");
  const pack = await loadSamples();
  const pipe = await startDetector();
  if (!pipe) {
    out.textContent = "No live score. The detector did not load, so this page will not invent one.";
    return;
  }
  let found = 0;
  let withProduct = 0;
  let falsePositives = 0;
  let without = 0;
  let scored = 0;
  const published = await detectorConfig();
  const query = published?.query || "cereal box";
  if (published?.query) $("query").value = published.query;
  if (typeof published?.threshold === "number") $("threshold").value = Number(published.threshold).toFixed(2);
  for (const image of pack.images) {
    try {
      const img = await loadImage(`/web/samples/${image.file}`);
      const raw = await detect(img, query);
      const evidence = evidenceFromDetections({
        detections: raw,
        query,
        bayId: image.bayId,
        taskSku: "DEMO-CEREAL",
        threshold: threshold(),
        source: "live-detector",
      });
      scored += 1;
      if (image.cereal > 0) {
        withProduct += 1;
        if (evidence.found) found += 1;
      } else {
        without += 1;
        if (evidence.found) falsePositives += 1;
      }
      out.textContent = `Scoring ${scored} of ${pack.images.length}…`;
    } catch (err) {
      out.textContent = `Stopped after ${scored} images: ${err.message}`;
      return;
    }
  }
  out.textContent = `LIVE this session, ${runtime}. Query “${query}”. Found ${found}/${withProduct} images that contain it. False positives ${falsePositives}/${without}. Sample size ${scored}. Threshold ${threshold()}. ${published?.tile ? "Tiling on." : "Full frame."}`;
}

export function buildShelfRoot() {
  const root = document.createElement("div");
  root.className = "grid ext-view";
  root.innerHTML = `
    <div class="grid cols-2">
      <section class="card">
        <h2>Shelf photo <span class="tag" id="detector-tag">Detector idle</span></h2>
        <div class="photo-frame"><canvas id="shelf-canvas" width="512" height="384" aria-label="Shelf photo with detection boxes"></canvas></div>
        <p id="detector-status" class="muted" role="status">Pick a sample below to see its recorded boxes, or test your own photo.</p>
        <progress id="detector-progress" max="100" value="0" hidden aria-label="Detector download"></progress>
        <ul id="box-list" class="box-list"></ul>
        <div class="row">
          <button type="button" class="btn good" id="own-photo">Test with your own photo</button>
          <button type="button" class="btn" id="apply-check">Use as the shelf check</button>
        </div>
        <p id="apply-result" class="muted" role="status"></p>
      </section>
      <section class="card">
        <h2>Detector <span class="tag live">LIVE once loaded</span></h2>
        <p class="muted">The model runs in this browser and its weights come from a public CDN, so it needs the network. Nothing is drawn until it returns boxes. If it fails, samples keep their recorded boxes.</p>
        <label class="field" for="query">Find</label>
        <input type="text" id="query" value="cereal box" autocomplete="off">
        <div class="chips" id="query-chips"></div>
        <label class="field" for="threshold">Keep a box at or above</label>
        <input type="number" id="threshold" min="0" max="1" step="0.01" value="0.10">
        <div class="row" style="margin-top:16px">
          <button type="button" class="btn ghost" id="load-detector">Load live detector</button>
          <button type="button" class="btn ghost" id="use-camera">Use camera</button>
          <button type="button" class="btn ghost" id="stop-camera" hidden>Stop camera</button>
          <label class="btn ghost file">Upload a photo<input id="upload" type="file" accept="image/*" capture="environment"></label>
        </div>
        <div class="row" style="margin-top:8px"><button type="button" class="btn ghost" id="score-live">Score the samples live</button></div>
        <p id="live-score" class="muted" role="status"></p>
      </section>
    </div>
    <section class="card">
      <h2>Sample photos <span class="tag sim">SIMULATED</span></h2>
      <p class="muted">Generated shelf images, not store photos. Each is labeled with its bay and how many boxes the generator drew.</p>
      <div id="sample-grid" class="sample-grid"></div>
    </section>
    <article id="eval-card" class="card"></article>`;
  return root;
}
