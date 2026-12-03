/**
 * Browser Web Serial client for the cart ESP32.
 * Imports Pulse's SerialProtocol as-is from firmware/ (not edited).
 * Pure session logic lives in serial-session.mjs; this file talks to navigator.serial.
 */
import { SerialProtocol } from "../../firmware/host/serialProtocol.mjs";
import {
  createSerialSession,
  SERIAL_BAUD,
  HELLO_TIMEOUT_MESSAGE,
  SERIAL_DISCONNECTED,
  SERIAL_UNSUPPORTED,
} from "./serial-session.mjs";

export {
  SERIAL_BAUD,
  HELLO_TIMEOUT_MESSAGE,
  SERIAL_DISCONNECTED,
  SERIAL_UNSUPPORTED,
};

export function webSerialAvailable() {
  return typeof navigator !== "undefined" && Boolean(navigator.serial?.requestPort);
}

export function createCartSerialClient(hooks = {}) {
  const session = createSerialSession({ protocol: SerialProtocol, now: hooks.now });
  let port = null;
  let reader = null;
  let timer = null;
  let onPortDisconnect = null;
  let stopping = false;

  function notify() {
    hooks.onStatus?.(session.getState());
  }

  async function writeLines(lines) {
    if (!port?.writable || session.getState().status !== "live") return;
    const list = (lines ?? []).filter(Boolean);
    if (!list.length) return;
    const writer = port.writable.getWriter();
    try {
      const enc = new TextEncoder();
      for (const line of list) {
        const text = line.endsWith("\n") ? line : `${line}\n`;
        await writer.write(enc.encode(text));
      }
    } finally {
      writer.releaseLock();
    }
  }

  async function stopPort() {
    const closingPort = port;
    const closingReader = reader;
    if (onPortDisconnect) closingPort?.removeEventListener?.("disconnect", onPortDisconnect);
    onPortDisconnect = null;
    reader = null;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    try {
      await closingReader?.cancel();
    } catch {
      /* already closed */
    }
    try {
      closingReader?.releaseLock();
    } catch {
      /* already released */
    }
    try {
      await closingPort?.close();
    } catch {
      /* already closed */
    }
    if (port === closingPort) port = null;
  }

  async function disconnect(reason = SERIAL_DISCONNECTED) {
    const disconnectingPort = port;
    const prior = session.getState().status;
    if (prior === "disconnected" && !port) return session.getState();
    stopping = true;
    session.disconnect(reason);
    notify();
    await stopPort();
    if (prior === "live") await hooks.onDisconnect?.(reason);
    if (!port || port === disconnectingPort) stopping = false;
    return session.getState();
  }

  async function readLoop(connectedPort) {
    const decoder = new TextDecoder();
    try {
      const connectedReader = connectedPort.readable.getReader();
      reader = connectedReader;
      for (;;) {
        const { value, done } = await connectedReader.read();
        if (done || port !== connectedPort || stopping) break;
        const results = session.pushChunk(decoder.decode(value, { stream: true }));
        for (const r of results) {
          if (port !== connectedPort || stopping) break;
          if (!r.ok) continue;
          if (r.hello) await hooks.onHello?.(r);
          else if (r.event) await hooks.onEvent?.(r.event);
        }
      }
    } catch {
      /* read aborted or device unplugged */
    }
    if (port === connectedPort && !stopping && session.getState().status !== "disconnected" && session.getState().status !== "timed-out") {
      await disconnect(SERIAL_DISCONNECTED);
    }
  }

  async function connect() {
    if (!webSerialAvailable()) {
      const st = { status: "unsupported", live: false, simulated: true, error: SERIAL_UNSUPPORTED, fw: null };
      hooks.onStatus?.(st);
      return { ok: false, error: SERIAL_UNSUPPORTED };
    }
    const next = await navigator.serial.requestPort();
    await next.open({ baudRate: SerialProtocol.BAUD ?? SERIAL_BAUD });
    port = next;
    stopping = false;
    session.startWaiting();
    notify();
    timer = setInterval(() => {
      const st = session.tick();
      if (st.status === "timed-out") {
        notify();
        disconnect(HELLO_TIMEOUT_MESSAGE);
      }
    }, 200);
    onPortDisconnect = () => {
      if (port === next && !stopping) disconnect(SERIAL_DISCONNECTED);
    };
    next.addEventListener?.("disconnect", onPortDisconnect);
    readLoop(next);
    return { ok: true, waiting: true };
  }

  return {
    connect,
    disconnect,
    writeLines,
    session,
    available: webSerialAvailable(),
  };
}
