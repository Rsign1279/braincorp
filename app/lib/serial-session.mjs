/**
 * Pure Web Serial session logic: line parsing, hello gating, command policy.
 *
 * Every inbound line goes through SerialProtocol.parseLine; every outbound
 * command through buildCommand. Shelf LED commands are never sent.
 *
 * Opening the port resets the ESP32; wait for `hello` (timeout ~5 s) before
 * sending any command.
 */
import { SerialProtocol } from "../../firmware/host/serialProtocol.mjs";
import { createLineFramer } from "./serial-framing.mjs";

export const SERIAL_BAUD = 115200;
export const HELLO_TIMEOUT_MS = 5000;
export const SERIAL_UNSUPPORTED =
  "Web Serial is not available in this browser. Use a desktop browser that implements it. Cart hardware stays SIMULATED.";
export const HELLO_TIMEOUT_MESSAGE =
  "No hello from the cart within 5 s. Check the USB data cable and that the cart controller is powered, then try Connect again. Hardware stays SIMULATED.";
export const SERIAL_DISCONNECTED = "Cart disconnected. Hardware is SIMULATED again.";

export function isShelfLedCommand(cmd, fields = {}) {
  return cmd === "led" && SerialProtocol.SHELF_SLOTS.includes(fields.slot);
}

export function mapInboundLine(line, protocol = SerialProtocol) {
  const parsed = protocol.parseLine(line);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const ev = parsed.value;
  if (typeof ev.t !== "string") return { ok: false, error: "not an event" };
  const valid = protocol.validateEvent(ev);
  if (!valid.ok) return { ok: false, error: valid.error };
  return { ok: true, event: ev };
}

export function buildOutboundCommand(cmd, fields = {}, protocol = SerialProtocol) {
  if (isShelfLedCommand(cmd, fields)) {
    return { ok: false, error: "shelf LED commands are never sent", line: null };
  }
  try {
    const line = protocol.buildCommand(cmd, fields);
    return { ok: true, line };
  } catch (err) {
    return { ok: false, error: String(err.message ?? err), line: null };
  }
}

export function createSerialSession(opts = {}) {
  const protocol = opts.protocol ?? SerialProtocol;
  const now = opts.now ?? (() => Date.now());
  const helloTimeoutMs = opts.helloTimeoutMs ?? HELLO_TIMEOUT_MS;
  const framer = opts.framer ?? createLineFramer();

  let status = "disconnected";
  let fw = null;
  let deadline = 0;
  let lastError = null;

  function snapshot() {
    return {
      status,
      live: status === "live",
      simulated: status !== "live",
      fw,
      error: lastError,
      deadline,
    };
  }

  function startWaiting() {
    framer.reset();
    status = "waiting-hello";
    fw = null;
    lastError = null;
    deadline = now() + helloTimeoutMs;
    return snapshot();
  }

  function tick() {
    if (status === "waiting-hello" && now() >= deadline) {
      status = "timed-out";
      lastError = HELLO_TIMEOUT_MESSAGE;
      fw = null;
    }
    return snapshot();
  }

  function handleLine(line) {
    const mapped = mapInboundLine(line, protocol);
    if (!mapped.ok) return { ...mapped, ...snapshot() };
    const ev = mapped.event;
    if (ev.t === "hello") {
      status = "live";
      fw = ev.fw;
      lastError = null;
      return { ok: true, event: ev, hello: true, ...snapshot() };
    }
    return { ok: true, event: ev, hello: false, ...snapshot() };
  }

  function pushChunk(chunk) {
    const lines = framer.push(chunk);
    return lines.map((line) => handleLine(line));
  }

  function enqueueCommand(cmd, fields = {}) {
    if (status !== "live") {
      return { ...snapshot(), ok: false, error: lastError || "waiting for hello", line: null };
    }
    const built = buildOutboundCommand(cmd, fields, protocol);
    return { ...snapshot(), ...built };
  }

  function disconnect(reason = SERIAL_DISCONNECTED) {
    status = "disconnected";
    fw = null;
    deadline = 0;
    lastError = reason;
    framer.reset();
    return snapshot();
  }

  return {
    startWaiting,
    tick,
    handleLine,
    pushChunk,
    enqueueCommand,
    disconnect,
    getState: snapshot,
    framer,
  };
}

export { createLineFramer };
