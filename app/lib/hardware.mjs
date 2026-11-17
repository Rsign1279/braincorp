/**
 * Hardware abstraction for the two-bay tote cradle.
 *
 * Laptop-only mode uses Pulse's CradleSimulator (firmware/host/serialProtocol.mjs)
 * as the source of weight, load, unload, wrong_slot, and LED events — the same
 * framing the ESP32 will send later over USB serial (PROTOCOL.md).
 *
 * QR is laptop-side only (SPEC). A USB scanner types like a keyboard: the
 * stocker screen's focused text field + Enter is the wedge adapter.
 *
 * Web Serial (SPEC a6d9db9): the browser opens the ESP32 at 115200 after a
 * user click, waits for hello, and posts parsed events to the engine. When no
 * port is connected, SwitchableCradle stays on CradleSimulator.
 */
import { SerialProtocol, CradleSimulator } from "../../firmware/host/serialProtocol.mjs";
import { buildOutboundCommand, isShelfLedCommand } from "./serial-session.mjs";

export { SerialProtocol, CradleSimulator };

export class HardwareBus {
  constructor() {
    this.listeners = new Map();
  }
  on(event, fn) {
    const list = this.listeners.get(event) ?? [];
    list.push(fn);
    this.listeners.set(event, list);
    return () => {
      this.listeners.set(event, (this.listeners.get(event) ?? []).filter((f) => f !== fn));
    };
  }
  emit(event, payload) {
    for (const fn of this.listeners.get(event) ?? []) fn(payload);
  }
}

/** No-hardware cradle: Pulse's CradleSimulator behind the protocol API. */
export class SimulatedCradle extends HardwareBus {
  constructor(opts = {}) {
    super();
    this.kind = "cradle-simulator";
    this.label = "SIMULATED";
    this.protocol = SerialProtocol;
    this.reset(opts);
  }

  reset(opts = {}) {
    this.sim = opts.simulator ?? new CradleSimulator(opts);
  }

  getLeds() {
    return { ...this.sim.leds };
  }

  getBay(slotOrBay) {
    const bay = typeof slotOrBay === "number" ? slotOrBay : SerialProtocol.bayForSlot(slotOrBay);
    return bay == null ? null : this.sim.bays[bay];
  }

  command(cmd, fields = {}) {
    const line = SerialProtocol.buildCommand(cmd, fields);
    const events = this.sim.handleCommand(line);
    for (const ev of events) this.emit("cradle", ev);
    return events;
  }

  setLed(slot, on) {
    return this.command("led", { slot, on: Boolean(on) });
  }

  ledsOff() {
    return this.command("leds_off");
  }

  tare(bay) {
    return this.command("tare", { bay });
  }

  zeroReport() {
    return this.command("zero_report");
  }

  /**
   * Feed one gram reading for a cradle slot (S1/S2) or bay (1/2).
   * Returns protocol events (weight, and maybe load / unload / wrong_slot).
   */
  feedWeight(slotOrBay, grams) {
    const bay = typeof slotOrBay === "number" ? slotOrBay : SerialProtocol.bayForSlot(slotOrBay);
    const events = this.sim.feedWeight(bay, grams);
    for (const ev of events) this.emit("cradle", ev);
    return events;
  }

  /**
   * Feed `count` identical samples so the simulator's 10-sample / ±20 g
   * window goes stable. Use this for laptop-only place and lift.
   */
  feedStable(slotOrBay, grams, count = SerialProtocol.STABLE_SAMPLES) {
    const out = [];
    for (let i = 0; i < count; i++) out.push(...this.feedWeight(slotOrBay, grams));
    return out;
  }
}

/** @deprecated alias kept so older call sites still construct a simulator. */
export const Simulator = SimulatedCradle;


/**
 * Starts on CradleSimulator. After the browser reports an ESP32 hello,
 * goLive() queues buildCommand lines for the page to write, accepts
 * feedWeight no-ops (simulated place/lift must not drive R5), and
 * tracks S1/S2 LEDs and grams from serial events.
 */
export class SwitchableCradle extends HardwareBus {
  constructor(opts = {}) {
    super();
    this.kind = "switchable-cradle";
    this.protocol = SerialProtocol;
    this._opts = opts;
    this.outbound = [];
    this.fw = null;
    this.leds = { S1: false, S2: false };
    this.grams = { S1: 0, S2: 0 };
    this.lost = false;
    this.goSim();
  }

  get mode() {
    if (this.lost) return "HARDWARE LOST";
    if (this.live) return "LIVE";
    return "SIMULATED";
  }

  get label() {
    return this.mode;
  }

  goLive({ fw } = {}) {
    this.live = true;
    this.lost = false;
    this.fw = fw ?? null;
    this.sim = null;
    this.leds = { S1: false, S2: false };
    this.grams = { S1: 0, S2: 0 };
    this.outbound = [];
  }

  goLost() {
    this.live = false;
    this.lost = true;
    this.sim = null;
    this.outbound = [];
  }

  goSim() {
    this.live = false;
    this.lost = false;
    this.fw = null;
    this.sim = new CradleSimulator(this._opts);
    this.leds = { S1: false, S2: false };
    this.grams = { S1: 0, S2: 0 };
    this.outbound = [];
  }

  reset(opts = {}) {
    if (this.lost) {
      this.goSim();
      return;
    }
    if (this.live) {
      this.leds = { S1: false, S2: false };
      this.grams = { S1: 0, S2: 0 };
      this.outbound = [];
      return;
    }
    if (opts && typeof opts === "object") Object.assign(this._opts, opts);
    this.sim = opts.simulator ?? new CradleSimulator({ ...this._opts, ...opts });
  }

  getLeds() {
    if (this.live || this.lost) return { ...this.leds };
    return { ...this.sim.leds };
  }

  getBay(slotOrBay) {
    if (this.live || this.lost) {
      const slot = typeof slotOrBay === "number" ? (slotOrBay === 1 ? "S1" : slotOrBay === 2 ? "S2" : null) : slotOrBay;
      return { samples: [this.grams[slot] ?? 0] };
    }
    const bay = typeof slotOrBay === "number" ? slotOrBay : SerialProtocol.bayForSlot(slotOrBay);
    return bay == null ? null : this.sim.bays[bay];
  }

  command(cmd, fields = {}) {
    if (this.live || this.lost) {
      // Even while the cable is gone, keep the local cart LED cache in
      // sync with commanded state so the engine/UI can match the log.
      // Outbound is only queued when live — there is no port to write.
      if (cmd === "led" && !isShelfLedCommand(cmd, fields)) {
        this.leds[fields.slot] = Boolean(fields.on);
      }
      if (cmd === "leds_off") {
        this.leds.S1 = false;
        this.leds.S2 = false;
      }
      if (this.lost) return [];
      const built = buildOutboundCommand(cmd, fields);
      if (built.ok && built.line) this.outbound.push(built.line);
      return [];
    }
    const line = SerialProtocol.buildCommand(cmd, fields);
    const events = this.sim.handleCommand(line);
    for (const ev of events) this.emit("cradle", ev);
    return events;
  }

  setLed(slot, on) {
    return this.command("led", { slot, on: Boolean(on) });
  }

  ledsOff() {
    return this.command("leds_off");
  }

  tare(bay) {
    return this.command("tare", { bay });
  }

  zeroReport() {
    return this.command("zero_report");
  }

  feedWeight(slotOrBay, grams) {
    if (this.live || this.lost) return [];
    const bay = typeof slotOrBay === "number" ? slotOrBay : SerialProtocol.bayForSlot(slotOrBay);
    const events = this.sim.feedWeight(bay, grams);
    for (const ev of events) this.emit("cradle", ev);
    return events;
  }

  feedStable(slotOrBay, grams, count = SerialProtocol.STABLE_SAMPLES) {
    if (this.live || this.lost) return [];
    const out = [];
    for (let i = 0; i < count; i++) out.push(...this.feedWeight(slotOrBay, grams));
    return out;
  }

  noteWeight(slot, grams) {
    if (slot === "S1" || slot === "S2") this.grams[slot] = grams;
  }

  takeOutbound() {
    const q = this.outbound;
    this.outbound = [];
    return q;
  }
}

export class UsbSerialAdapter extends HardwareBus {
  constructor() {
    super();
    this.kind = "usb-serial-stub";
    this.label = "STUB";
    this.status = "not connected";
    this.protocol = SerialProtocol;
    this.note =
      "Stub. Later: open the ESP32 USB CDC port at 115200 8N1 (no Wi-Fi). Parse PROTOCOL.md JSON lines (weight, load, unload, wrong_slot, zero_report) and write led / leds_off / tare / calibrate / zero_report with SerialProtocol.buildCommand.";
  }
  async open(_path) {
    throw new Error("USB serial adapter is a stub in the laptop-only demo");
  }
}

export class KeyboardWedgeAdapter extends HardwareBus {
  constructor() {
    super();
    this.kind = "keyboard-wedge";
    this.label = "REAL-WHEN-SCANNER-PRESENT";
    this.note =
      "USB scanners type a payload and press Enter. The stocker screen's QR field is the adapter: focus it and press Enter.";
  }
  submit(payload) {
    this.emit("qr", { payload, source: "keyboard-wedge" });
  }
}
