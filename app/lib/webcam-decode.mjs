/**
 * Webcam QR decoder selection and frame decode (SPEC f4a7911).
 *
 * Use BarcodeDetector when it is present and supports `qr_code`; otherwise
 * the vendored jsQR decoder (Apache-2.0). Results are meant to be passed
 * to scan-input ingest(payload, "webcam") so debounce / unknown / duplicate
 * rules are unchanged. A USB scanner stays the primary QR input.
 */

export const DECODER_BARCODE_DETECTOR = "BarcodeDetector";
export const DECODER_JSQR = "jsQR";
export const DECODE_MAX_WIDTH = 640;
export const DECODE_INTERVAL_MS = 100; // ~10 decodes/s
export const JSQR_OPTIONS = Object.freeze({ inversionAttempts: "dontInvert" });

export function cameraAvailable(nav = globalThis.navigator) {
  return typeof nav?.mediaDevices?.getUserMedia === "function";
}

export async function barcodeDetectorSupportsQr(BarcodeDetector) {
  if (typeof BarcodeDetector !== "function") return false;
  if (typeof BarcodeDetector.getSupportedFormats === "function") {
    try {
      const formats = await BarcodeDetector.getSupportedFormats();
      return Array.isArray(formats) && formats.includes("qr_code");
    } catch {
      return false;
    }
  }
  try {
    new BarcodeDetector({ formats: ["qr_code"] });
    return true;
  } catch {
    return false;
  }
}

export async function selectWebcamDecoder({
  BarcodeDetector = globalThis.BarcodeDetector,
  jsQR = globalThis.jsQR,
  navigator: nav = globalThis.navigator,
} = {}) {
  const camera = cameraAvailable(nav);
  if (await barcodeDetectorSupportsQr(BarcodeDetector)) {
    return { kind: DECODER_BARCODE_DETECTOR, available: camera, BarcodeDetector, jsQR: typeof jsQR === "function" ? jsQR : null };
  }
  if (typeof jsQR === "function") {
    return { kind: DECODER_JSQR, available: camera, BarcodeDetector: null, jsQR };
  }
  return { kind: null, available: false, BarcodeDetector: null, jsQR: null };
}

export function downscaleSize(width, height, maxWidth = DECODE_MAX_WIDTH) {
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  if (w <= 0 || h <= 0) return { width: 0, height: 0 };
  if (w <= maxWidth) return { width: Math.floor(w), height: Math.floor(h) };
  return { width: Math.floor(maxWidth), height: Math.max(1, Math.floor((h * maxWidth) / w)) };
}

export function drawVideoToImageData(video, { maxWidth = DECODE_MAX_WIDTH, canvas, context } = {}) {
  const srcW = video.videoWidth || video.width || 0;
  const srcH = video.videoHeight || video.height || 0;
  const { width, height } = downscaleSize(srcW, srcH, maxWidth);
  if (!width || !height) return null;
  const c = canvas ?? (typeof document !== "undefined" ? document.createElement("canvas") : null);
  if (!c) return null;
  if (c.width !== width) c.width = width;
  if (c.height !== height) c.height = height;
  const ctx = context ?? c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}

export function decodeJsQRFromImageData(jsQR, imageData, options = JSQR_OPTIONS) {
  if (typeof jsQR !== "function" || !imageData?.data) return "";
  const result = jsQR(imageData.data, imageData.width, imageData.height, options);
  return String(result?.data ?? "").trim();
}

export async function detectBarcodeFromVideo(detector, video) {
  if (!detector || typeof detector.detect !== "function") return "";
  const codes = await detector.detect(video);
  for (const c of codes ?? []) {
    const raw = String(c.rawValue ?? "").trim();
    if (raw) return raw;
  }
  return "";
}

/** Feed a decoded payload through scan-input ingest with source "webcam". */
export function ingestWebcamPayload(ingest, payload) {
  const raw = String(payload ?? "").trim();
  if (!raw || typeof ingest !== "function") return null;
  return ingest(raw, "webcam");
}

/**
 * Schedule decode ticks at most once per intervalMs.
 * Prefers requestVideoFrameCallback, then rAF, then setTimeout.
 * stop() cancels a pending callback so decoding ends when the camera is off.
 */
export function createFrameScheduler({
  intervalMs = DECODE_INTERVAL_MS,
  video = null,
  requestVideoFrameCallback,
  requestAnimationFrame: raf,
  cancelAnimationFrame: caf,
  setTimeoutFn,
  clearTimeoutFn,
  now = () => Date.now(),
} = {}) {
  const setTo = setTimeoutFn ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTo = clearTimeoutFn ?? ((id) => clearTimeout(id));
  const rvfc = requestVideoFrameCallback
    ?? (video && typeof video.requestVideoFrameCallback === "function" ? video.requestVideoFrameCallback.bind(video) : null);
  const cancelRvfc = video && typeof video.cancelVideoFrameCallback === "function"
    ? video.cancelVideoFrameCallback.bind(video)
    : null;
  const rafFn = raf ?? (typeof globalThis.requestAnimationFrame === "function" ? globalThis.requestAnimationFrame.bind(globalThis) : null);
  const cafFn = caf ?? (typeof globalThis.cancelAnimationFrame === "function" ? globalThis.cancelAnimationFrame.bind(globalThis) : null);

  let stopped = true;
  let last = 0;
  let timeoutId = null;
  let rafId = null;
  let rvfcId = null;

  function clearPending() {
    if (timeoutId != null) clearTo(timeoutId);
    timeoutId = null;
    if (rafId != null && cafFn) cafFn(rafId);
    rafId = null;
    if (rvfcId != null && cancelRvfc) cancelRvfc(rvfcId);
    rvfcId = null;
  }

  function stop() {
    stopped = true;
    clearPending();
  }

  function start(onFrame) {
    stop();
    stopped = false;
    last = -intervalMs;
    const tick = async (ts) => {
      if (stopped) return;
      const t = typeof ts === "number" ? ts : now();
      if (t - last >= intervalMs) {
        last = t;
        await onFrame();
      }
      if (!stopped) schedule();
    };
    function schedule() {
      if (stopped) return;
      if (typeof rvfc === "function") rvfcId = rvfc(tick);
      else if (typeof rafFn === "function") rafId = rafFn(tick);
      else timeoutId = setTo(() => tick(now()), intervalMs);
    }
    schedule();
    return { stop };
  }

  return { start, stop };
}
