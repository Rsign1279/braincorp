/**
 * Live QR / future hardware input adapter.
 *
 * USB keyboard-wedge and webcam call ingest(payload, source).
 * Simulated chips and the typed QR field use source "sim" (not debounced).
 *
 * A later Web Serial source (SPEC a6d9db9) should plug in the same way:
 * open the port at 115200 baud, wait for the ESP32 `hello` line after
 * opening (opening resets the board), then route every line through
 * SerialProtocol.parseLine / buildCommand and forward any QR payload to
 * ingest(payload, source). This module does not open a serial port.
 */
import { parseQr } from "./qr.mjs";

export const SCAN_SOURCES = ["sim", "usb", "webcam"];
export const UNKNOWN_CODE = "unknown";
export const WEBCAM_UNSUPPORTED = "Webcam scanning not supported in this browser, use the USB scanner";
export const DEBOUNCE_MS = 1500;

export function normalizeScanSource(source) {
  return SCAN_SOURCES.includes(source) ? source : "sim";
}

/** ST:TOTE, ST:SKU, ST:BAY, and ST:LOC (backroom / endcap) are known StockTrace codes. */
export function isKnownScanPayload(raw) {
  const kind = parseQr(raw).kind;
  return kind === "tote" || kind === "sku" || kind === "bay" || kind === "loc";
}

export function createScanDebouncer({ windowMs = DEBOUNCE_MS, now = () => Date.now() } = {}) {
  // SPEC 2fe5eca: keyed by (source, code). sim is never debounced.
  const lastAtByKey = new Map();
  return {
    shouldAccept(payload, { source } = {}) {
      const src = normalizeScanSource(source);
      if (src === "sim") return true;
      const t = now();
      const key = `${src}\t${payload}`;
      const lastAt = lastAtByKey.get(key) ?? Number.NEGATIVE_INFINITY;
      if (t - lastAt < windowMs) return false;
      lastAtByKey.set(key, t);
      return true;
    },
    reset() {
      lastAtByKey.clear();
    },
  };
}

export function createScanInput({ scan, recordUnknown, getState, now, debounce } = {}) {
  const debouncer = debounce ?? createScanDebouncer({ now });
  return {
    ingest(payload, source) {
      const raw = String(payload ?? "").trim();
      const src = normalizeScanSource(source);
      if (!debouncer.shouldAccept(raw, { source: src })) {
        const state = getState?.() ?? {};
        return { ...state, skipped: true, reason: "debounce" };
      }
      if (!isKnownScanPayload(raw)) {
        return recordUnknown(raw, { source: src, message: UNKNOWN_CODE });
      }
      return scan(raw, { source: src });
    },
    reset() {
      debouncer.reset();
    },
  };
}
