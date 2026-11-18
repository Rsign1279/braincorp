import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { createClock } from "../app/lib/clock.mjs";
import { createEngine } from "../app/lib/engine.mjs";
import { createScanInput, UNKNOWN_CODE } from "../app/lib/scan-input.mjs";
import {
  selectWebcamDecoder,
  barcodeDetectorSupportsQr,
  cameraAvailable,
  downscaleSize,
  decodeJsQRFromImageData,
  ingestWebcamPayload,
  createFrameScheduler,
  DECODER_BARCODE_DETECTOR,
  DECODER_JSQR,
  DECODE_MAX_WIDTH,
  JSQR_OPTIONS,
} from "../app/lib/webcam-decode.mjs";

const baseRules = JSON.parse(readFileSync(new URL("../config/rules.json", import.meta.url), "utf8"));
const fixtureMeta = JSON.parse(readFileSync(new URL("./fixtures/qr-st-bay-b3.json", import.meta.url), "utf8"));
const fixtureRgba = readFileSync(new URL("./fixtures/qr-st-bay-b3.rgba", import.meta.url));

function loadVendoredJsQR() {
  const path = fileURLToPath(new URL("../app/vendor/jsQR.js", import.meta.url));
  const module = { exports: {} };
  vm.runInNewContext(readFileSync(path, "utf8"), { module, exports: module.exports }, { filename: path });
  if (typeof module.exports !== "function") throw new Error("vendored jsQR.js did not export a function");
  return module.exports;
}

const jsQR = loadVendoredJsQR();
const navWithCamera = { mediaDevices: { getUserMedia: async () => ({}) } };
const navNoCamera = {};

function engine() {
  const clock = createClock();
  clock.freeze(1_700_000_000_000);
  return createEngine({ clock, rules: { ...baseRules } });
}

function lastScan(e) {
  return e.getState().events.filter((ev) => ev.type === "scan").at(-1);
}

function scanInput(e) {
  return createScanInput({
    now: () => e.now(),
    scan: (payload, meta) => e.scan(payload, meta),
    recordUnknown: (payload, meta) => e.recordRejectedInput(payload, meta),
    getState: () => e.getState(),
  });
}

test("BarcodeDetector is chosen when present and it supports qr_code", async () => {
  class FakeBD {
    static async getSupportedFormats() { return ["qr_code", "code_128"]; }
  }
  const sel = await selectWebcamDecoder({ BarcodeDetector: FakeBD, jsQR, navigator: navWithCamera });
  assert.equal(sel.kind, DECODER_BARCODE_DETECTOR);
  assert.equal(sel.available, true);
});

test("missing BarcodeDetector falls back to jsQR", async () => {
  const sel = await selectWebcamDecoder({ BarcodeDetector: undefined, jsQR, navigator: navWithCamera });
  assert.equal(sel.kind, DECODER_JSQR);
  assert.equal(sel.jsQR, jsQR);
  assert.equal(sel.available, true);
});

test("BarcodeDetector without qr_code falls back to jsQR", async () => {
  class NoQr {
    static async getSupportedFormats() { return ["aztec"]; }
  }
  const sel = await selectWebcamDecoder({ BarcodeDetector: NoQr, jsQR, navigator: navWithCamera });
  assert.equal(sel.kind, DECODER_JSQR);
  assert.equal(await barcodeDetectorSupportsQr(NoQr), false);
  assert.equal(await barcodeDetectorSupportsQr(undefined), false);
});

test("no decoder is available when BarcodeDetector and jsQR are both missing", async () => {
  const sel = await selectWebcamDecoder({ BarcodeDetector: undefined, jsQR: undefined, navigator: navWithCamera });
  assert.equal(sel.kind, null);
  assert.equal(cameraAvailable(navNoCamera), false);
  assert.equal(cameraAvailable(navWithCamera), true);
});

test("jsQR decodes a generated StockTrace QR fixture without new npm deps", () => {
  assert.equal(fixtureMeta.payload, "ST:BAY:B3");
  assert.equal(fixtureRgba.length, fixtureMeta.width * fixtureMeta.height * 4);
  const imageData = { data: new Uint8ClampedArray(fixtureRgba), width: fixtureMeta.width, height: fixtureMeta.height };
  const raw = decodeJsQRFromImageData(jsQR, imageData, JSQR_OPTIONS);
  assert.equal(raw, "ST:BAY:B3");
});

test("jsQR results go through ingest with source webcam", () => {
  const e = engine();
  e.claim();
  e.scan("ST:TOTE:T01");
  e.scan("ST:SKU:DEMO-CEREAL");
  e.placeTote("S1", "T01");
  const imageData = { data: new Uint8ClampedArray(fixtureRgba), width: fixtureMeta.width, height: fixtureMeta.height };
  const raw = decodeJsQRFromImageData(jsQR, imageData);
  assert.equal(raw, "ST:BAY:B3");
  const result = ingestWebcamPayload(scanInput(e).ingest, raw);
  assert.equal(result.restockTask.status, "AT_BAY");
  const ev = lastScan(e);
  assert.equal(ev.accepted, true);
  assert.equal(ev.source, "webcam");
  assert.equal(ev.payload, "ST:BAY:B3");
});

test("jsQR unknown payloads still go through ingest as source webcam", () => {
  const e = engine();
  e.claim();
  const fake = { data: "NOT-A-CODE" };
  const raw = String(fake.data);
  ingestWebcamPayload(scanInput(e).ingest, raw);
  const ev = lastScan(e);
  assert.equal(ev.accepted, false);
  assert.equal(ev.message, UNKNOWN_CODE);
  assert.equal(ev.source, "webcam");
  assert.equal(e.getState().restockTask.status, "CLAIMED");
});

test("downscale caps width at 640 and keeps aspect ratio; smaller frames are unchanged", () => {
  assert.deepEqual(downscaleSize(1280, 720, DECODE_MAX_WIDTH), { width: 640, height: 360 });
  assert.deepEqual(downscaleSize(640, 480, DECODE_MAX_WIDTH), { width: 640, height: 480 });
  assert.deepEqual(downscaleSize(320, 240, DECODE_MAX_WIDTH), { width: 320, height: 240 });
});

test("frame scheduler throttles, prefers requestVideoFrameCallback, and stops when asked", async () => {
  const calls = [];
  const scheduled = [];
  const scheduler = createFrameScheduler({
    intervalMs: 100,
    now: () => 0,
    requestVideoFrameCallback: (cb) => {
      scheduled.push(cb);
      return scheduled.length;
    },
    requestAnimationFrame: () => {
      throw new Error("rAF must not run when requestVideoFrameCallback exists");
    },
    setTimeoutFn: () => {
      throw new Error("setTimeout must not run when requestVideoFrameCallback exists");
    },
  });
  scheduler.start(() => { calls.push("decode"); });
  assert.equal(scheduled.length, 1);
  await scheduled[0](0);
  assert.deepEqual(calls, ["decode"]);
  assert.equal(scheduled.length, 2);
  await scheduled[1](50);
  assert.deepEqual(calls, ["decode"], "50 ms is inside the 100 ms throttle");
  await scheduled[2](100);
  assert.deepEqual(calls, ["decode", "decode"]);
  scheduler.stop();
  const afterStop = scheduled.length;
  await scheduled[afterStop - 1](250);
  assert.equal(scheduled.length, afterStop, "stop() must not schedule another frame");
  assert.deepEqual(calls, ["decode", "decode"]);
});
