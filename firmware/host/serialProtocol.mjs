/**
 * StockTrace USB-serial protocol: parse, validate, and build
 * newline-delimited JSON for the cradle firmware, plus a laptop-side
 * simulator of the same evidence rules (SPEC v0.1). No dependencies.
 *
 * Bay 1 = cradle slot S1 (left), bay 2 = cradle slot S2 (right).
 * Firmware does not scan QR codes. Laptop-side IDs (SPEC.md) are
 * plain text such as ST:BAY:A2, ST:TOTE:01, ST:SKU:CEREAL-A.
 */

export class SerialProtocol {
  static BAUD = 115200;
  static FW_VERSION = "0.1.0";
  static SLOTS = Object.freeze(["S1", "S2", "A1", "A2", "A3", "B1", "B2", "B3"]);
  static CRADLE_SLOTS = Object.freeze(["S1", "S2"]);
  static SHELF_SLOTS = Object.freeze(["A1", "A2", "A3", "B1", "B2", "B3"]);
  static BAYS = Object.freeze([1, 2]);
  static COMMANDS = Object.freeze(["led", "leds_off", "tare", "calibrate", "zero_report", "hello"]);
  static EVENT_TYPES = Object.freeze([
    "hello",
    "weight",
    "load",
    "unload",
    "wrong_slot",
    "zero_report",
    "ack",
    "error",
  ]);

  /** Unload / wrong-slot: weight has dropped by at least this fraction of tote mass (SPEC R5). */
  static UNLOAD_DROP_FRAC = 0.6;
  /** Number of samples in the stability window (~1 s at 10 SPS). */
  static STABLE_SAMPLES = 10;
  /** Window is stable when max − min <= this many grams (SPEC: "within ±20 g"). */
  static STABLE_BAND_G = 20;
  /** Unloaded reading must be within this many grams of zero (SPEC scale health). */
  static ZERO_LIMIT_G = 15;
  /**
   * Minimum stable grams to count as a tote load.
   * Not specified in SPEC; firmware default, well above the 15 g zero band.
   */
  static MIN_LOAD_G = 50;
  /** Largest calibrate known_g the firmware accepts (grams). Cells are 5 kg / 10 kg. */
  static MAX_KNOWN_G = 100000;

  static slotForBay(bay) {
    if (bay === 1) return "S1";
    if (bay === 2) return "S2";
    return null;
  }

  static bayForSlot(slot) {
    if (slot === "S1") return 1;
    if (slot === "S2") return 2;
    return null;
  }

  static isBay(value) {
    return Number.isInteger(value) && (value === 1 || value === 2);
  }

  static isSlot(value) {
    return typeof value === "string" && SerialProtocol.SLOTS.includes(value);
  }

  static isCradleSlot(value) {
    return typeof value === "string" && SerialProtocol.CRADLE_SLOTS.includes(value);
  }

  static isFiniteNumber(value) {
    return typeof value === "number" && Number.isFinite(value);
  }

  /**
   * Parse one newline-delimited serial line into a JSON object.
   * Does not validate event or command shape.
   * @param {unknown} line
   * @returns {{ok: true, value: object} | {ok: false, error: string}}
   */
  static parseLine(line) {
    if (typeof line !== "string") {
      return { ok: false, error: "line must be a string" };
    }
    const text = line.replace(/\r\n$/, "\n").replace(/\n$/, "").trim();
    if (text === "") {
      return { ok: false, error: "empty line" };
    }
    let value;
    try {
      value = JSON.parse(text);
    } catch {
      return { ok: false, error: "invalid JSON" };
    }
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return { ok: false, error: "JSON must be an object" };
    }
    return { ok: true, value };
  }

  /**
   * Validate a device-to-laptop event object.
   * Extra fields are allowed. Required fields are type-checked.
   * @param {unknown} obj
   * @returns {{ok: true} | {ok: false, error: string}}
   */
  static validateEvent(obj) {
    if (obj === null || typeof obj !== "object" || Array.isArray(obj)) {
      return { ok: false, error: "event must be an object" };
    }
    const t = obj.t;
    if (typeof t !== "string" || t === "") {
      return { ok: false, error: "missing t" };
    }
    switch (t) {
      case "hello":
        if (typeof obj.fw !== "string" || obj.fw === "") {
          return { ok: false, error: "hello requires fw string" };
        }
        return { ok: true };
      case "weight":
        return SerialProtocol.#validateBayGrams(obj, { requireStable: true });
      case "load":
      case "unload":
      case "wrong_slot":
        return SerialProtocol.#validateBayGrams(obj);
      case "zero_report":
        return SerialProtocol.#validateZeroReport(obj);
      case "ack":
        if (typeof obj.cmd !== "string" || obj.cmd === "") {
          return { ok: false, error: "ack requires cmd string" };
        }
        return { ok: true };
      case "error":
        if (typeof obj.msg !== "string" || obj.msg === "") {
          return { ok: false, error: "error requires msg string" };
        }
        return { ok: true };
      default:
        return { ok: false, error: `unknown event t: ${t}` };
    }
  }

  /**
   * Validate a laptop-to-device command object.
   * @param {unknown} obj
   * @returns {{ok: true} | {ok: false, error: string}}
   */
  static validateCommand(obj, { shelfLeds = false } = {}) {
    if (obj === null || typeof obj !== "object" || Array.isArray(obj)) {
      return { ok: false, error: "command must be an object" };
    }
    const cmd = obj.cmd;
    if (typeof cmd !== "string" || cmd === "") {
      return { ok: false, error: "missing cmd" };
    }
    switch (cmd) {
      case "led": {
        if (!SerialProtocol.isSlot(obj.slot)) {
          return { ok: false, error: "led requires slot S1, S2, or A1–B3" };
        }
        if (!shelfLeds && SerialProtocol.SHELF_SLOTS.includes(obj.slot)) {
          return { ok: false, error: "shelf LEDs disabled (SPEC v0.1: not in MVP)" };
        }
        if (typeof obj.on !== "boolean") {
          return { ok: false, error: "led requires on boolean" };
        }
        return { ok: true };
      }
      case "leds_off":
      case "zero_report":
      case "hello":
        return { ok: true };
      case "tare":
        if (!SerialProtocol.isBay(obj.bay)) {
          return { ok: false, error: "tare requires bay 1 or 2" };
        }
        return { ok: true };
      case "calibrate":
        if (!SerialProtocol.isBay(obj.bay)) {
          return { ok: false, error: "calibrate requires bay 1 or 2" };
        }
        if (!SerialProtocol.isFiniteNumber(obj.known_g) || obj.known_g <= 0) {
          return { ok: false, error: "calibrate requires known_g > 0" };
        }
        if (obj.known_g > SerialProtocol.MAX_KNOWN_G) {
          return { ok: false, error: `calibrate requires known_g <= ${SerialProtocol.MAX_KNOWN_G}` };
        }
        return { ok: true };
      default:
        return { ok: false, error: `unknown cmd: ${cmd}` };
    }
  }

  /**
   * Build a command line, including the trailing newline.
   * @param {string} cmd
   * @param {object} [fields]
   * @returns {string}
   */
  static buildCommand(cmd, fields = {}, { shelfLeds = false } = {}) {
    if (typeof cmd !== "string" || cmd === "") {
      throw new Error("cmd is required");
    }
    if (fields === null || typeof fields !== "object" || Array.isArray(fields)) {
      throw new Error("fields must be an object");
    }
    const value = SerialProtocol.#normalizeCommand(cmd, fields);
    const check = SerialProtocol.validateCommand(value, { shelfLeds });
    if (!check.ok) {
      throw new Error(check.error);
    }
    return `${JSON.stringify(value)}\n`;
  }

  /**
   * A window is stable when it has enough samples and max − min <= band.
   * @param {number[]} samples
   * @param {number} [bandG]
   * @param {number} [count]
   */
  static isStableWindow(samples, bandG = SerialProtocol.STABLE_BAND_G, count = SerialProtocol.STABLE_SAMPLES) {
    if (!Array.isArray(samples) || samples.length < count) return false;
    const window = samples.slice(-count);
    if (!window.every((g) => SerialProtocol.isFiniteNumber(g))) return false;
    const min = Math.min(...window);
    const max = Math.max(...window);
    return max - min <= bandG;
  }

  static mean(samples) {
    if (!Array.isArray(samples) || samples.length === 0) return NaN;
    return samples.reduce((a, b) => a + b, 0) / samples.length;
  }

  static #validateBayGrams(obj, { requireStable = false } = {}) {
    if (!SerialProtocol.isBay(obj.bay)) {
      return { ok: false, error: "bay must be 1 or 2" };
    }
    if (!SerialProtocol.isFiniteNumber(obj.g)) {
      return { ok: false, error: "g must be a finite number" };
    }
    if (requireStable && typeof obj.stable !== "boolean") {
      return { ok: false, error: "stable must be a boolean" };
    }
    return { ok: true };
  }

  static #validateZeroReport(obj) {
    const base = SerialProtocol.#validateBayGrams(obj);
    if (!base.ok) return base;
    if (!SerialProtocol.isFiniteNumber(obj.limit_g) || obj.limit_g < 0) {
      return { ok: false, error: "limit_g must be a non-negative finite number" };
    }
    if (typeof obj.ok !== "boolean") {
      return { ok: false, error: "ok must be a boolean" };
    }
    return { ok: true };
  }

  static #normalizeCommand(cmd, fields) {
    if (cmd === "led") {
      return { cmd: "led", slot: fields.slot, on: fields.on };
    }
    if (cmd === "leds_off") {
      return { cmd: "leds_off" };
    }
    if (cmd === "tare") {
      return { cmd: "tare", bay: fields.bay };
    }
    if (cmd === "calibrate") {
      return { cmd: "calibrate", bay: fields.bay, known_g: fields.known_g };
    }
    if (cmd === "zero_report") {
      return { cmd: "zero_report" };
    }
    if (cmd === "hello") {
      return { cmd: "hello" };
    }
    return { cmd, ...fields };
  }
}

/**
 * Laptop-side cradle simulator: same load / unload / wrong-slot / zero
 * rules as the firmware, for the laptop-only demo (no serial port).
 */
export class CradleSimulator {
  constructor(opts = {}) {
    this.shelfLeds = opts.shelfLeds ?? false;
    this.minLoadG = opts.minLoadG ?? SerialProtocol.MIN_LOAD_G;
    this.unloadDropFrac = opts.unloadDropFrac ?? SerialProtocol.UNLOAD_DROP_FRAC;
    this.stableSamples = opts.stableSamples ?? SerialProtocol.STABLE_SAMPLES;
    this.stableBandG = opts.stableBandG ?? SerialProtocol.STABLE_BAND_G;
    this.zeroLimitG = opts.zeroLimitG ?? SerialProtocol.ZERO_LIMIT_G;
    this.leds = Object.fromEntries(SerialProtocol.SLOTS.map((s) => [s, false]));
    this.bays = {
      1: CradleSimulator.#freshBay(),
      2: CradleSimulator.#freshBay(),
    };
  }

  isCradleLit(bay) {
    const slot = SerialProtocol.slotForBay(bay);
    return slot !== null && this.leds[slot] === true;
  }

  /**
   * Feed one physical (pre-tare, pre-scale) sample for a bay.
   * @returns {object[]} events
   */
  feedWeight(bay, physicalG) {
    if (!SerialProtocol.isBay(bay)) {
      return [{ t: "error", msg: "bay must be 1 or 2" }];
    }
    if (!SerialProtocol.isFiniteNumber(physicalG)) {
      return [{ t: "error", msg: "g must be a finite number" }];
    }
    const state = this.bays[bay];
    state.physicalG = physicalG;
    const grams = this.#reported(state);
    state.samples.push(grams);
    if (state.samples.length > this.stableSamples) {
      state.samples.shift();
    }
    const stable = SerialProtocol.isStableWindow(state.samples, this.stableBandG, this.stableSamples);
    const mean = SerialProtocol.mean(state.samples);
    const events = [
      { t: "weight", bay, g: roundTenths(grams), stable },
    ];
    if (stable) {
      const transition = this.#detect(bay, state, mean);
      if (transition) events.push(transition);
    }
    return events;
  }

  /**
   * Apply a command object or a serial line.
   * @returns {object[]} events
   */
  handleCommand(cmdOrLine) {
    let obj = cmdOrLine;
    if (typeof cmdOrLine === "string") {
      const parsed = SerialProtocol.parseLine(cmdOrLine);
      if (!parsed.ok) {
        return [{ t: "error", msg: parsed.error }];
      }
      obj = parsed.value;
    }
    const check = SerialProtocol.validateCommand(obj, { shelfLeds: this.shelfLeds });
    if (!check.ok) {
      return [{ t: "error", msg: check.error }];
    }
    switch (obj.cmd) {
      case "led":
        this.#setLed(obj.slot, obj.on);
        return [{ t: "ack", cmd: "led", slot: obj.slot, on: obj.on }];
      case "leds_off":
        for (const slot of SerialProtocol.SLOTS) this.leds[slot] = false;
        return [{ t: "ack", cmd: "leds_off" }];
      case "tare":
        this.bays[obj.bay].offset = this.bays[obj.bay].physicalG;
        this.bays[obj.bay].samples = [];
        // Firmware parity: a tare forgets the loaded tote (otherwise the new
        // zero looks like a 100 % drop and fires a false unload / wrong_slot).
        this.bays[obj.bay].loaded = false;
        this.bays[obj.bay].toteMassG = 0;
        return [
          {
            t: "ack",
            cmd: "tare",
            bay: obj.bay,
            g: roundTenths(this.#reported(this.bays[obj.bay])),
          },
        ];
      case "calibrate": {
        const state = this.bays[obj.bay];
        const delta = state.physicalG - state.offset;
        if (delta === 0) {
          return [{ t: "error", msg: "calibrate failed: zero reading" }];
        }
        state.scale = obj.known_g / delta;
        state.calibrated = true;
        // Firmware parity: tote_g was in the old units.
        state.samples = [];
        state.loaded = false;
        state.toteMassG = 0;
        return [
          {
            t: "ack",
            cmd: "calibrate",
            bay: obj.bay,
            known_g: obj.known_g,
            g: roundTenths(this.#reported(state)),
          },
        ];
      }
      case "zero_report":
        return SerialProtocol.BAYS.map((bay) => this.#zeroReport(bay));
      case "hello":
        return [{ t: "hello", fw: SerialProtocol.FW_VERSION, calibrated: [this.bays[1].calibrated, this.bays[2].calibrated] }];
      default:
        return [{ t: "error", msg: `unknown cmd: ${obj.cmd}` }];
    }
  }

  static #freshBay() {
    return {
      samples: [],
      physicalG: 0,
      offset: 0,
      scale: 1,
      calibrated: false,
      loaded: false,
      toteMassG: 0,
    };
  }

  #reported(state) {
    return (state.physicalG - state.offset) * state.scale;
  }

  #zeroReport(bay) {
    const g = this.#reported(this.bays[bay]);
    const ok = Math.abs(g) <= this.zeroLimitG;
    return { t: "zero_report", bay, g: roundTenths(g), limit_g: this.zeroLimitG, ok };
  }

  #setLed(slot, on) {
    if (!on) {
      this.leds[slot] = false;
      return;
    }
    const group = SerialProtocol.isCradleSlot(slot)
      ? SerialProtocol.CRADLE_SLOTS
      : SerialProtocol.SHELF_SLOTS;
    for (const name of group) {
      this.leds[name] = name === slot;
    }
  }

  #detect(bay, state, mean) {
    if (!state.loaded) {
      if (mean >= this.minLoadG) {
        state.loaded = true;
        state.toteMassG = mean;
        return { t: "load", bay, g: roundTenths(mean) };
      }
      return null;
    }
    const dropped = state.toteMassG - mean;
    if (dropped >= this.unloadDropFrac * state.toteMassG) {
      const event = {
        t: this.isCradleLit(bay) ? "unload" : "wrong_slot",
        bay,
        g: roundTenths(mean),
        tote_g: roundTenths(state.toteMassG),
      };
      state.loaded = false;
      state.toteMassG = 0;
      return event;
    }
    return null;
  }
}

function roundTenths(g) {
  return Math.round(g * 10) / 10;
}
