import { createClock } from "./clock.mjs";
import { MESSAGES, parseQr } from "./qr.mjs";
import {
  evaluateBayScan,
  evaluateCaseScan,
  evaluateLocationTrust,
  evaluateRemoval,
  evaluateScaleHealth,
  evaluateShelfCheck,
  evaluateToteScan,
  latestSkuSighting,
} from "./rules.mjs";
import { SimulatedCradle, SerialProtocol } from "./hardware.mjs";
import { emptyTrialRow, formatEventCsv, formatTrialCsv } from "./csv.mjs";
import {
  evaluateResumeAfterReconnect,
  hardwareLostMessage,
  HARDWARE_LOST,
  VALIDITY_PENDING,
  SIM_WEIGHT_REJECTED,
  MODE_SWITCH_MID_RUN,
} from "./serial-resume.mjs";

function loadJson(rel) {
  const builtin = globalThis.process?.getBuiltinModule;
  if (typeof builtin !== "function") {
    throw new Error("Pass seed and rules into createEngine. This page does not read files.");
  }
  const fs = builtin.call(globalThis.process, "node:fs");
  const path = builtin.call(globalThis.process, "node:path");
  const url = builtin.call(globalThis.process, "node:url");
  const root = path.join(path.dirname(url.fileURLToPath(import.meta.url)), "../", "../");
  return JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));
}

// Sentinel stress fixes (B2–B7, C1) user-facing / log wording.
export const TARE_BOTH_REQUIRED = "HARDWARE LOST — reconnect, then an empty-slot tare check on S1 and S2 (±15 g)";
export const NO_CART_TO_DISCONNECT = "No cart connected; SIMULATED run unchanged";
export const SERIAL_IGNORED_NO_CART = "Serial events ignored: no cart connected (SIMULATED)";
export const SERIAL_IGNORED_LOST = "Serial events ignored: cart disconnected (HARDWARE LOST)";
const UNKNOWN_CODE = "unknown";
export const MALFORMED_SERIAL_EVENT = "Malformed serial event ignored";

const STATUSES = ["OPEN", "CLAIMED", "LOADED", "AT_BAY", "PLACED", "PARTIAL", "VERIFIED"];

function deepClone(v) {
  return JSON.parse(JSON.stringify(v));
}

function chicagoParts(ms) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}:${parts.second}`,
  };
}

export function createEngine(options = {}) {
  const rules = options.rules ?? loadJson("config/rules.json");
  const seedTemplate = options.seed ?? loadJson("data/seed/seed.json");
  const clock = options.clock ?? createClock();
  const hardware = options.hardware ?? new SimulatedCradle();
  let usedLiveHardware = false;
  let hardwareLost = false;
  let endOfRunZeroRequired = false;
  let endOfRunZeroPassed = false;
  // Sentinel stress B2: the reconnect tare check reads EVERY slot the cart
  // reports (S1 and S2). zeroSlots holds the latest hello-backed reading per
  // slot since the last connect / disconnect / cancel. Any slot out of ±15 g
  // fails the check. zeroWindowOpen keeps late zero_report lines (the cart
  // answers per bay, possibly one line per POST) counting after an early pass.
  let zeroSlots = {};
  let zeroWindowOpen = false;
  // SPEC §1 (e9971df, Sentinel C1): cancel during HARDWARE LOST keeps the
  // mode; the task cannot go past CLAIMED until reconnect + hello + a passing
  // empty-slot tare on BOTH S1 and S2.
  let zeroBothRequired = false;
  let liveTaskCancelled = false;

  let state;
  const events = [];
  const trials = [];
  let runMeta = { tareBefore: null, tareAfter: null, tareOk: "NA", runValid: true, startAt: null, endAt: null };

  function now() {
    return clock.now();
  }

  let inputSource = "sim";

  function log(entry) {
    const rec = {
      at: now(),
      type: entry.type,
      taskId: entry.taskId ?? restock()?.id ?? "",
      state: entry.state ?? restock()?.status ?? "",
      rule: entry.rule ?? "",
      accepted: entry.accepted ?? "",
      message: entry.message ?? "",
      payload: entry.payload ?? "",
      source: entry.source ?? (entry.type === "scan" ? inputSource : ""),
    };
    events.push(rec);
    return rec;
  }

  function restock() {
    return state.restockTasks[0];
  }

  function setTaskStatus(next) {
    const task = restock();
    const prev = task.status;
    if (prev === next) return prev;
    task.status = next;
    zeroWindowOpen = false;
    options.onTaskStateChange?.(next, prev);
    return next;
  }

  function pick() {
    return state.pickTasks[0];
  }

  function fixture(bayId) {
    return state.fixtures.find((f) => f.bayId === bayId) ?? null;
  }

  function tote(id) {
    return state.totes.find((t) => t.toteId === id) ?? null;
  }

  function observationsForBay(bayId) {
    return state.observations
      .filter((o) => o.bayId === bayId)
      .slice()
      .sort((a, b) => a.capturedAt - b.capturedAt);
  }

  function bayView(bayId) {
    const fx = fixture(bayId);
    const obs = observationsForBay(bayId).at(-1) ?? null;
    const ev = obs ? evaluateLocationTrust(obs, fx, now(), rules) : { stale: false, trusted: false, empty: true };
    const task = restock();
    const pending = task && task.status !== "VERIFIED" && task.targetBay === bayId;
    return {
      bayId,
      fixture: fx,
      observation: obs,
      freshness: ev,
      stale: ev.stale === true,
      trusted: ev.trusted === true,
      lastSku: obs?.sku ?? null,
      lastQty: obs?.visibleQty ?? null,
      lastSeenAt: obs?.capturedAt ?? null,
      pendingTask: pending ? task.id : null,
      shelfLed: rules.shelfGuide === true && state.shelfLeds[bayId] === true,
      screenGuide: state.screenGuide === bayId,
    };
  }

  function reset() {
    if (state) endRun();
    const prevStatus = state?.restockTasks?.[0]?.status;
    const t0 = now();
    const raw = deepClone(seedTemplate);
    raw.observations = raw.observations.map((o) => ({
      ...o,
      capturedAt: t0 + (o.capturedAtOffsetMs ?? 0),
      simulated: true,
    }));
    raw.pickTasks = raw.pickTasks.map((p) => ({
      ...p,
      deadline: t0 + (p.deadlineOffsetMs ?? 0),
      outcomeAt: null,
    }));
    raw.restockTasks = raw.restockTasks.map((r) => ({
      ...r,
      status: "OPEN",
      slot: null,
      scannedTote: null,
      scannedCase: null,
      removalAt: null,
      lastMessage: "",
      lastRejection: null,
      events: [],
    }));
    state = {
      ...raw,
      shelfLeds: Object.fromEntries(
        raw.fixtures.filter((f) => f.kind === "shelf").map((f) => [f.bayId, false]),
      ),
      screenGuide: null,
      cradle: deepClone(raw.cradle),
      message: "",
      honesty: [
        "SIMULATED — aisle, SKUs, totes, and observations are a seeded fixture. Not live store data.",
        "PROPOSED — a later robot re-check is a concept. No cart has been built or flashed.",
        "RECORDED — a precomputed shelf fallback, when shown, is not a live detector result.",
      ],
    };
    events.length = 0;
    runMeta = { tareBefore: null, tareAfter: null, tareOk: "NA", runValid: true, startAt: t0, endAt: null };
    hardwareLost = false;
    endOfRunZeroRequired = false;
    endOfRunZeroPassed = false;
    zeroSlots = {};
    zeroWindowOpen = false;
    zeroBothRequired = false;
    liveTaskCancelled = false;
    if (typeof hardware.reset === "function") hardware.reset();
    usedLiveHardware = hardware.live === true || hardware.mode === "LIVE";
    setLedsAllOff();
    if (prevStatus !== "OPEN") options.onTaskStateChange?.("OPEN", prevStatus);
    log({ type: "reset", message: "clean seed", state: "OPEN" });
    return getState();
  }

  function syncLedsFromHardware() {
    // Cart LEDs come from Pulse's CradleSimulator / USB serial.
    // Shelf guides are on-screen only unless the firmware is built with SHELF_LEDS_ENABLED
    // (PROTOCOL.md: shelf led commands error unless { shelfLeds: true }).
    const leds = hardware.getLeds ? hardware.getLeds() : {};
    if (state.cradle.S1) state.cradle.S1.led = leds.S1 === true;
    if (state.cradle.S2) state.cradle.S2.led = leds.S2 === true;
    for (const slot of ["S1", "S2"]) {
      const bay = hardware.getBay?.(slot);
      if (bay?.samples?.length) state.cradle[slot].grams = bay.samples.at(-1);
    }
  }

  function protocolLedLine(slot, on, { shelf = false } = {}) {
    return SerialProtocol.buildCommand("led", { slot, on: Boolean(on) }, { shelfLeds: shelf }).trim();
  }

  function protocolLedsOffLine() {
    return SerialProtocol.buildCommand("leds_off", {}).trim();
  }

  function setLedsAllOff(opts = {}) {
    // SPEC 862386b: every LED change, including leds_off and a guide-mode
    // shelf light turning off, is written to the event log. Default mode
    // still never emits an A1–B3 `led` command.
    // alwaysLog: used for a post-hello resync, which is a real outbound
    // command even when the engine already shows the cart dark.
    // shelf:false keeps the resync from touching shelf guide / A1–B3.
    const alwaysLog = opts.alwaysLog === true;
    const touchShelf = opts.shelf !== false;
    const cartWasOn = Boolean(state.cradle.S1?.led || state.cradle.S2?.led);
    const shelfWasOn = rules.shelfGuide === true && Object.values(state.shelfLeds).some(Boolean);
    if (touchShelf) turnOffShelfGuide();
    if (hardware.ledsOff) hardware.ledsOff();
    else {
      if (state.cradle.S1) state.cradle.S1.led = false;
      if (state.cradle.S2) state.cradle.S2.led = false;
    }
    syncLedsFromHardware();
    if (alwaysLog || cartWasOn || (touchShelf && shelfWasOn)) {
      log({
        type: "led",
        payload: protocolLedsOffLine(),
        message: "leds_off",
        accepted: true,
      });
    }
  }

  /* SPEC c4b521a: shelf-bay lights stay OFF for the MVP (shelfGuide false).
     Optional on-screen-only cue uses state.screenGuide, never shelfLeds, never a
     shelf led log line, and never advances the task.
     SPEC be67f23 guide lifecycle: on from LOADED through AT_BAY; clears at
     PLACED, on cancel, and on ANY rejection (wrong tote, SKU, bay, or slot);
     a duplicate scan is not a rejection and does not clear the guide;
     reappears on the next accepted step still in LOADED or AT_BAY.
     If Rahul enables store-shelf lights (shelfGuide true), the same lifecycle
     drives shelfLeds plus PROTOCOL.md led lines. A lit shelf is never evidence.
     SPEC 862386b: every LED change, including leds_off and a shelf light
     turning off, is written to the event log. */
  function turnOnShelfGuide(bay) {
    const task = restock();
    const target = bay ?? task.targetBay;
    if (!Object.prototype.hasOwnProperty.call(state.shelfLeds, target)) return;
    if (rules.shelfGuide !== true) {
      state.screenGuide = target;
      return;
    }
    if (state.shelfLeds[target] === true) return;
    for (const id of Object.keys(state.shelfLeds)) state.shelfLeds[id] = id === target;
    log({
      type: "led",
      payload: protocolLedLine(target, true, { shelf: true }),
      message: `shelf guide ${target} on (guide only, not evidence)`,
      accepted: true,
      state: task.status,
    });
  }

  function turnOffShelfGuide() {
    state.screenGuide = null;
    if (rules.shelfGuide !== true) return;
    const lit = Object.keys(state.shelfLeds).filter((id) => state.shelfLeds[id]);
    for (const id of Object.keys(state.shelfLeds)) state.shelfLeds[id] = false;
    if (lit.length) {
      log({
        type: "led",
        payload: protocolLedLine(lit[0], false, { shelf: true }),
        message: `shelf guide ${lit[0]} off (guide only, not evidence)`,
        accepted: true,
      });
    }
  }

  function setCartLed(slot, on) {
    if (!slot) return;
    hardware.setLed?.(slot, Boolean(on));
    syncLedsFromHardware();
    log({
      type: "led",
      payload: protocolLedLine(slot, on),
      message: on ? `${slot} LED on` : `${slot} LED off`,
      accepted: true,
    });
  }

  function rejectScan(message, extra = {}) {
    setMessage(message, true);
    turnOffShelfGuide();
    if (extra.log !== false) {
      log({
        type: extra.type ?? "scan",
        rule: extra.rule ?? "",
        accepted: false,
        message,
        payload: extra.payload ?? "",
        state: extra.state ?? restock()?.status,
        source: extra.source,
      });
    }
  }

  // SPEC be67f23: a repeat of already-recorded evidence is accepted:false
  // with reason "duplicate". It changes nothing and does not clear the guide.
  function logDuplicate(rule, payload, state) {
    setMessage("duplicate");
    log({ type: "scan", rule, accepted: false, message: "duplicate", payload, state });
  }

  function cancelTask() {
    const task = restock();
    const left = task.status;
    const allowed = ["CLAIMED", "LOADED", "AT_BAY"];
    if (!allowed.includes(left)) {
      const message = (left === "PLACED" || left === "PARTIAL" || left === "VERIFIED")
        ? `Cancel is not allowed at ${left}; finish the shelf check`
        : `Cancel is not allowed at ${left}`;
      setMessage(message, true);
      log({ type: "task_cancelled", accepted: false, message, state: left });
      return getState();
    }
    const slot = task.slot;
    setTaskStatus("OPEN");
    task.slot = null;
    task.scannedTote = null;
    task.scannedCase = null;
    task.pendingCheck = null;
    const t = tote(task.toteId);
    if (t) {
      t.slot = null;
      t.status = "staged";
    }
    if (slot && state.cradle[slot]?.occupancy === task.toteId) state.cradle[slot].occupancy = null;
    turnOffShelfGuide();
    setLedsAllOff();
    const wasLost = hardwareLost;
    if (wasLost) {
      // SPEC §1 (e9971df, Sentinel C1): cancel returns the task to OPEN but does
      // NOT change the mode. The run stays LIVE (HARDWARE LOST until reconnect),
      // simulated weights stay rejected, and the task cannot go past CLAIMED
      // until reconnect + hello + a passing empty-slot tare on BOTH S1 and S2.
      // Readings taken before cancel (tote maybe still on a slot) do not count.
      liveTaskCancelled = true;
      zeroBothRequired = true;
      zeroSlots = {};
      usedLiveHardware = true;
      if (hardwareIsLive()) {
        zeroWindowOpen = true;
        hardware.command?.("zero_report");
      }
    } else {
      usedLiveHardware = usedLiveHardware || hardwareIsLive();
    }
    syncLedsFromHardware();
    log({ type: "task_cancelled", accepted: true, message: "task_cancelled", state: left });
    if (wasLost) setMessage(TARE_BOTH_REQUIRED, true);
    else setMessage("");
    return getState();
  }

  function getState() {
    const task = restock();
    const pickTask = pick();
    const shelfObs = state.observations.filter((o) => (fixture(o.bayId)?.kind ?? "shelf") === "shelf");
    const sight = latestSkuSighting(shelfObs, task.sku, state.fixtures, now(), rules);
    const bays = ["A1", "A2", "A3", "B1", "B2", "B3"].map(bayView);
    const a2 = bays.find((b) => b.bayId === "A2");
    const b3 = bays.find((b) => b.bayId === "B3");
    return {
      simulated: hardwareView().mode === "SIMULATED",
      mode: "laptop-only",
      hardware: hardwareView(),
      rules,
      mapRev: state.mapRev,
      endcapMoved: state.endcapMoved,
      endcapFrom: state.endcapFrom,
      endcapTo: state.endcapTo,
      honesty: state.honesty,
      message: state.message,
      fixtures: state.fixtures,
      skus: state.skus,
      totes: state.totes,
      observations: state.observations,
      restockTask: task,
      pickTask,
      cradle: state.cradle,
      shelfLeds: { ...state.shelfLeds },
      shelfGuide: rules.shelfGuide === true,
      screenGuide: state.screenGuide ?? null,
      cartLeds: { S1: state.cradle.S1.led, S2: state.cradle.S2.led },
      bays,
      locate: {
        sku: task.sku,
        current: sight.trusted,
        currentBay: sight.trusted?.bayId ?? (b3?.trusted ? "B3" : null),
        staleEndcapFrom: a2?.stale ? "A2" : null,
        a2Stale: a2?.stale === true,
        b3Current: b3?.trusted === true && b3?.lastSku === task.sku,
        sighting: sight,
      },
      toteCustody: {
        T01: {
          holder: task.status === "OPEN" ? "staged" : "stocker",
          sku: tote("T01")?.contentsSku,
          slot: state.cradle.S1.occupancy === "T01" ? "S1" : (tote("T01")?.slot ?? null),
          status: tote("T01")?.status,
        },
        T02: {
          holder: "staged",
          sku: tote("T02")?.contentsSku,
          slot: tote("T02")?.slot,
          status: tote("T02")?.status,
        },
      },
      events: events.slice(),
      runMeta,
      validTargets: state.fixtures.filter((f) => f.validTarget).map((f) => f.bayId),
    };
  }

  function setMessage(msg, rejection = false) {
    state.message = msg ?? "";
    const task = restock();
    task.lastMessage = state.message;
    if (rejection) task.lastRejection = state.message;
    else if (!msg) task.lastRejection = null;
  }

  function claim(taskId) {
    const task = restock();
    if (taskId && task.id !== taskId) {
      setMessage("Unknown task", true);
      return getState();
    }
    if (task.status !== "OPEN") {
      setMessage(`Task already ${task.status}`);
      return getState();
    }
    setTaskStatus("CLAIMED");
    setMessage("");
    log({ type: "claim", state: "CLAIMED", accepted: true, taskId: task.id });
    return getState();
  }

  function tryEnterLoaded() {
    const task = restock();
    if (task.status !== "CLAIMED") return;
    if (!task.scannedTote || !task.scannedCase) return;
    const slotWithTote = ["S1", "S2"].find((s) => state.cradle[s].occupancy === task.toteId);
    const slotWithMass = ["S1", "S2"].find((s) => state.cradle[s].grams > 0 && state.cradle[s].occupancy === task.toteId);
    const slot = slotWithTote || slotWithMass;
    if (!slot) return;
    task.slot = slot;
    setTaskStatus("LOADED");
    const t = tote(task.toteId);
    if (t) {
      t.slot = slot;
      t.status = "loaded";
    }
    setMessage("");
    log({ type: "loaded", state: "LOADED", rule: "R2+R3", accepted: true, payload: slot, message: `LOADED on ${slot}` });
    turnOnShelfGuide(task.targetBay);
  }

  function withInputSource(source, fn) {
    const prevSource = inputSource;
    inputSource = source === "usb" || source === "webcam" || source === "sim" ? source : "sim";
    try {
      return fn();
    } finally {
      inputSource = prevSource;
    }
  }

  function recordRejectedInput(payload, { source = "sim", message = "unknown" } = {}) {
    // SPEC 2fe5eca R5-2: unknown codes are not rejections for the guide.
    return withInputSource(source, () => {
      setMessage(message);
      log({ type: "scan", accepted: false, message, payload, state: restock()?.status });
      return getState();
    });
  }

  /** True for codes whose id exists in the seed (foreign codes are handled separately). */
  function isSeededCode(parsed) {
    if (parsed.kind === "tote") return state.totes.some((t) => t.toteId === parsed.toteId);
    if (parsed.kind === "sku") return state.skus.some((k) => k.sku === parsed.sku);
    if (parsed.kind === "bay") return state.fixtures.some((f) => f.bayId === parsed.bayId);
    if (parsed.kind === "loc") return state.fixtures.some((f) => f.bayId === parsed.locId || f.payload === parsed.raw);
    return true;
  }

  function scan(payload, meta = {}) {
    return withInputSource(meta.source ?? "sim", () => scanInner(payload, meta));
  }

  function scanInner(payload, meta = {}) {
    const parsed = parseQr(payload);
    const task = restock();
    const prev = task.status;
    if (!isSeededCode(parsed)) {
      // Sentinel stress B3 (SPEC §5): an ST: code that is not in the seed data
      // (e.g. ST:TOTE:T99, ST:BAY:Z9) is `unknown`: accepted:false, changes
      // nothing, and like `duplicate` does NOT clear the guide.
      setMessage(UNKNOWN_CODE);
      log({ type: "scan", accepted: false, message: UNKNOWN_CODE, payload, state: prev });
      return getState();
    }
    if (taskIsHeld()) {
      setMessage(HARDWARE_LOST, true);
      log({ type: "scan", accepted: false, message: HARDWARE_LOST, payload, state: prev });
      return getState();
    }

    if (parsed.kind === "foreign") {
      rejectScan(MESSAGES.foreign, { payload, state: prev });
      return getState();
    }

    if (parsed.kind === "tote") {
      const ev = evaluateToteScan(parsed, task);
      if (task.status === "OPEN") {
        rejectScan("Claim the task first", { rule: "R2", payload, state: prev });
        return getState();
      }
      if (ev.accepted && task.scannedTote === parsed.toteId) {
        logDuplicate("R2", payload, prev);
        return getState();
      }
      if (task.status !== "CLAIMED") {
        const message = ev.accepted ? `Ignored: tote scan is not valid at ${prev}` : ev.message;
        rejectScan(message, { rule: "R2", payload, state: prev });
        return getState();
      }
      if (!ev.accepted) {
        rejectScan(ev.message, { rule: "R2", payload, state: prev });
        return getState();
      }
      task.scannedTote = parsed.toteId;
      setMessage("");
      tryEnterLoaded();
      log({ type: "scan", rule: "R2", accepted: true, message: task.status !== prev ? "" : "tote recorded", payload, state: task.status });
      return getState();
    }

    if (parsed.kind === "sku") {
      if (task.status === "OPEN") {
        rejectScan("Claim the task first", { rule: "R3", payload, state: prev });
        return getState();
      }
      if (task.status === "CLAIMED") {
        const ev = evaluateCaseScan(parsed, task);
        if (!ev.accepted) {
          rejectScan(ev.message, { rule: "R3", payload, state: prev });
          return getState();
        }
        if (task.scannedCase === parsed.sku) {
          logDuplicate("R3", payload, prev);
          return getState();
        }
        task.scannedCase = parsed.sku;
        setMessage("");
        tryEnterLoaded();
        log({ type: "scan", rule: "R3", accepted: true, message: task.status !== prev ? "" : "case recorded", payload, state: task.status });
        return getState();
      }
      if (task.status === "PLACED" || task.status === "PARTIAL") {
        // SPEC b4f4d7c F4 / be67f23: a wrong SKU during the shelf check is a
        // rejection and is never stored as pending evidence.
        if (parsed.sku !== task.sku) {
          rejectScan("Wrong SKU", { rule: "R7", payload, state: prev });
          return getState();
        }
        if (task.pendingCheck?.sku === parsed.sku) {
          logDuplicate("R7", payload, prev);
          return getState();
        }
        task.pendingCheck = task.pendingCheck ?? {};
        task.pendingCheck.sku = parsed.sku;
        task.pendingCheck.skuDecoded = true;
        setMessage("");
        log({ type: "scan", rule: "R7", accepted: true, payload, state: prev, message: "item QR in check" });
        return getState();
      }
      if (task.scannedCase === parsed.sku) {
        logDuplicate("R3", payload, prev);
        return getState();
      }
      const ev = evaluateCaseScan(parsed, task);
      rejectScan(ev.accepted ? `Ignored: case scan is not valid at ${prev}` : ev.message, { rule: "R3", payload, state: prev });
      return getState();
    }

    if (parsed.kind === "loc") {
      const ev = evaluateBayScan(parsed, task, state.fixtures);
      rejectScan(ev.message, { rule: "R4", payload, state: prev });
      return getState();
    }

    if (parsed.kind === "bay") {
      if (task.status === "LOADED") {
        const ev = evaluateBayScan(parsed, task, state.fixtures);
        if (!ev.accepted) {
          rejectScan(ev.message, { rule: "R4", payload, state: prev });
          return getState();
        }
        setTaskStatus("AT_BAY");
        setCartLed(task.slot, true);
        turnOnShelfGuide(task.targetBay);
        setMessage("");
        log({
          type: "scan",
          rule: "R4",
          accepted: true,
          payload,
          state: "AT_BAY",
          message: `${task.slot} LED on`,
        });
        return getState();
      }
      if (task.status === "PLACED" || task.status === "PARTIAL") {
        // SPEC b4f4d7c F4 / be67f23: a wrong bay during the shelf check is a
        // rejection and is never stored as pending evidence.
        if (parsed.bayId !== task.targetBay) {
          rejectScan("Wrong bay", { rule: "R7", payload, state: prev });
          return getState();
        }
        if (task.pendingCheck?.bayId === parsed.bayId) {
          logDuplicate("R7", payload, prev);
          return getState();
        }
        task.pendingCheck = task.pendingCheck ?? {};
        task.pendingCheck.bayId = parsed.bayId;
        task.pendingCheck.bayDecoded = true;
        setMessage("");
        log({ type: "scan", rule: "R7", accepted: true, payload, state: prev, message: "bay QR in check" });
        return getState();
      }
      const ev = evaluateBayScan(parsed, task, state.fixtures);
      if (ev.accepted && (task.status === "AT_BAY" || task.status === "VERIFIED")) {
        logDuplicate("R4", payload, prev);
        return getState();
      }
      rejectScan(ev.accepted ? `Ignored: bay scan is not valid at ${prev}` : ev.message, { rule: "R4", payload, state: prev });
      return getState();
    }

    return getState();
  }

  function eventSource(opts = {}) {
    if (opts.source) return opts.source;
    if (hardware.live === true || hardware.mode === "LIVE") return "serial";
    return "sim";
  }

  function slotForEvent(ev, hintSlot) {
    return ev.bay === 1 ? "S1" : ev.bay === 2 ? "S2" : hintSlot;
  }

  function applyCradleEvents(evs, hintSlot, opts = {}) {
    const source = eventSource(opts);
    const task = restock();
    if (taskIsHeld()) return getState();
    if (usedLiveHardware && source === "sim") {
      if ((evs ?? []).some((ev) => ev.t === "unload" || ev.t === "load" || ev.t === "weight")) {
        return rejectSimWeight(hintSlot);
      }
    }
    syncLedsFromHardware();
    for (const ev of evs) {
      if (ev.t === "weight") {
        const slot = slotForEvent(ev, hintSlot);
        if (slot && state.cradle[slot]) state.cradle[slot].grams = ev.g;
        hardware.noteWeight?.(slot, ev.g);
        if (ev.stable === true && source === "serial") {
          log({ type: "weight", message: `stable ${ev.g} g on ${slot}`, payload: String(ev.g), accepted: true, source });
        }
      } else if (ev.t === "load") {
        const slot = slotForEvent(ev, hintSlot);
        if (slot && state.cradle[slot] && !state.cradle[slot].occupancy && task.toteId) {
          state.cradle[slot].occupancy = task.toteId;
          const t = tote(task.toteId);
          if (t) {
            t.slot = slot;
            t.status = "loaded";
          }
        }
        if (ev.g != null && slot && state.cradle[slot]) state.cradle[slot].grams = ev.g;
        log({ type: "load", message: `cradle load on ${slot}`, payload: String(ev.g), accepted: true, source });
        tryEnterLoaded();
      } else if (ev.t === "unload") {
        if (task.status === "AT_BAY") {
          const slot = slotForEvent(ev, hintSlot);
          // Pressure test F4 (defense in depth): the firmware already enforces R5,
          // but the app re-checks it so a firmware or wiring fault can't close a step.
          if (slot && task.slot && slot !== task.slot) {
            rejectScan(MESSAGES.wrongSlot, { type: "load", rule: "R5", payload: slot, state: task.status, source });
            continue;
          }
          const toteG = Number(ev.tote_g), leftG = Number(ev.g);
          if (ev.tote_g != null && ev.g != null && Number.isFinite(toteG) && toteG > 0 && Number.isFinite(leftG)
              && (toteG - leftG) < rules.r5MinDropFraction * toteG) {
            const message = `Weight drop below ${Math.round(rules.r5MinDropFraction * 100)}%`;
            setMessage(message, true);
            log({ type: "removed", rule: "R5", accepted: false, state: task.status, payload: `${leftG}/${toteG} g`, message, source });
            continue;
          }
          setTaskStatus("PLACED");
          task.removalAt = now();
          setLedsAllOff();
          const t = tote(task.toteId);
          if (t) t.status = "placed";
          if (slot && state.cradle[slot]?.occupancy === task.toteId) state.cradle[slot].occupancy = null;
          setMessage("");
          log({ type: "removed", rule: "R5", accepted: true, state: "PLACED", payload: slot, message: "PLACED, LED off", source });
        }
      } else if (ev.t === "wrong_slot") {
        rejectScan(MESSAGES.wrongSlot, { type: "load", rule: "R5", payload: hintSlot ?? String(ev.bay), state: task.status, source });
      }
    }
    syncLedsFromHardware();
    return getState();
  }

  function runInProgress() {
    const status = restock()?.status;
    return Boolean(status && status !== "OPEN");
  }

  function resumeArgs(extra = {}) {
    return {
      status: restock()?.status,
      occupancy: {
        S1: state.cradle.S1?.occupancy ?? null,
        S2: state.cradle.S2?.occupancy ?? null,
      },
      ...extra,
    };
  }

  function taskIsHeld() {
    if (!hardwareLost) return false;
    return evaluateResumeAfterReconnect(resumeArgs()).hold !== false;
  }

  function applyEndOfRunZero(zeroCheck, { hello } = {}) {
    if (!endOfRunZeroRequired) return;
    if (!hello || !zeroCheck) return;
    if (zeroCheck.accepted === true) {
      if (runMeta.runValid !== VALIDITY_PENDING) return;
      endOfRunZeroPassed = true;
      runMeta.runValid = true;
      log({ type: "tare", rule: "SCALE", accepted: true, message: "end-of-run tare check passed", source: "serial" });
      return;
    }
    // Sentinel stress B2: any slot out of ±15 g fails the end-of-run check,
    // even when another slot already passed (SPEC §4 scale health).
    const was = runMeta.runValid;
    endOfRunZeroPassed = false;
    runMeta.runValid = false;
    if (was !== false) {
      log({ type: "tare", rule: "SCALE", accepted: false, message: "end-of-run tare check failed", source: "serial", state: restock()?.status });
    }
  }

  function hardwareIsLive() {
    return hardware.live === true || hardware.mode === "LIVE";
  }

  /** Combined tare result over the slots read since the last connect / cancel. */
  function aggregateZero() {
    const read = ["S1", "S2"].filter((s) => zeroSlots[s] != null);
    if (!read.length) return null;
    const bad = read.filter((s) => zeroSlots[s].accepted !== true);
    if (bad.length) return { accepted: false, message: MESSAGES.recalibrate, slots: bad };
    if (zeroBothRequired && read.length < 2) return null;
    return { accepted: true, slots: read };
  }

  function endRun() {
    if (endOfRunZeroRequired && runMeta.runValid === VALIDITY_PENDING) {
      runMeta.runValid = false;
      log({ type: "tare", rule: "SCALE", accepted: false, message: "end-of-run tare check did not pass", source: "serial", state: restock()?.status });
    }
    if (runMeta.endAt == null) runMeta.endAt = now();
    return getState();
  }

  function hardwareView() {
    const mode = hardwareLost
      ? "HARDWARE LOST"
      : (hardware.mode === "LIVE" || hardware.live === true ? "LIVE" : "SIMULATED");
    return {
      mode,
      live: mode === "LIVE",
      lost: mode === "HARDWARE LOST",
      fw: hardware.fw ?? null,
      label: mode,
      usedLive: usedLiveHardware,
      runValid: runMeta.runValid,
      cancelOnly: hardwareLost && evaluateResumeAfterReconnect(resumeArgs()).cancelOnly === true,
      held: taskIsHeld(),
      endOfRunZeroRequired,
      endOfRunZeroPassed,
    };
  }

  function intendedCartLeds() {
    return {
      S1: state.cradle.S1?.led === true,
      S2: state.cradle.S2?.led === true,
    };
  }

  // PROTOCOL.md has no LED query / state report. The board drives all
  // LEDs LOW in setup() before hello (opening the port resets it), so
  // after hello we re-send the app's authoritative cart LED command
  // via buildCommand (led / leds_off). Shelf LEDs are never sent.
  function resyncCartLedsAfterHello(intended) {
    const s1 = intended?.S1 === true;
    const s2 = intended?.S2 === true;
    // Route through setCartLed / setLedsAllOff so each re-send is logged
    // once (N4). Do not also call hardware.setLed here (that would double-send).
    if (s1 && !s2) setCartLed("S1", true);
    else if (s2 && !s1) setCartLed("S2", true);
    else setLedsAllOff({ alwaysLog: true, shelf: false });
  }

  function connectSerial({ fw } = {}) {
    if (runInProgress() && !usedLiveHardware && !hardwareLost) {
      setMessage(MODE_SWITCH_MID_RUN, true);
      log({ type: "serial", accepted: false, message: MODE_SWITCH_MID_RUN, state: restock()?.status, source: "serial" });
      return getState();
    }
    const intended = intendedCartLeds();
    hardware.goLive?.({ fw });
    usedLiveHardware = true;
    resyncCartLedsAfterHello(intended);
    log({ type: "serial", message: fw ? `cart connected (fw ${fw})` : "cart connected", accepted: true, source: "serial" });
    const endOfRunDecided = endOfRunZeroRequired && !hardwareLost && runMeta.runValid !== VALIDITY_PENDING;
    if (endOfRunDecided) zeroWindowOpen = false; // a new connection is a new check; the decision stays final
    if ((hardwareLost || endOfRunZeroRequired) && !endOfRunDecided) {
      zeroSlots = {};
      zeroWindowOpen = true;
      hardware.command?.("zero_report");
      const decision = evaluateResumeAfterReconnect(resumeArgs({ hello: true, zeroCheck: null }));
      if (decision.endOfRunZero) {
        hardwareLost = false;
        setMessage("");
      } else if (zeroBothRequired && !decision.cancelOnly) {
        setMessage(TARE_BOTH_REQUIRED, true);
      } else {
        setMessage(hardwareLostMessage(decision), true);
      }
    }
    return getState();
  }

  function disconnectSerial({ reason } = {}) {
    if (usedLiveHardware && (runInProgress() || liveTaskCancelled)) {
      hardware.goLost?.();
      hardwareLost = true;
      zeroSlots = {};
      zeroWindowOpen = false;
      const decision = evaluateResumeAfterReconnect(resumeArgs({ hello: false }));
      if (decision.endOfRunZero) {
        endOfRunZeroRequired = true;
        endOfRunZeroPassed = false;
        if (runMeta.runValid !== false) runMeta.runValid = VALIDITY_PENDING;
        setMessage(hardwareLostMessage(decision), true);
        log({ type: "serial", message: hardwareLostMessage(decision), accepted: VALIDITY_PENDING, source: "serial", payload: reason ?? "", state: restock()?.status });
        log({ type: "tare", rule: "SCALE", accepted: VALIDITY_PENDING, message: VALIDITY_PENDING, source: "serial", state: restock()?.status });
      } else {
        if (decision.invalidateOnDisconnect !== false) runMeta.runValid = false;
        setMessage(hardwareLostMessage(decision), true);
        log({ type: "serial", message: hardwareLostMessage(decision), accepted: false, source: "serial", payload: reason ?? "", state: restock()?.status });
      }
      return getState();
    }
    if (!hardwareIsLive() && !hardwareLost) {
      // Sentinel stress B6: no cart is connected, so there is nothing to
      // disconnect. Leave the SIMULATED run (simulator, LEDs, loaded tote)
      // untouched and log the refusal (SPEC §1: SIMULATED is chosen per run).
      log({ type: "serial", message: NO_CART_TO_DISCONNECT, accepted: false, source: "serial", payload: reason ?? "", state: restock()?.status });
      return getState();
    }
    hardware.goSim?.();
    hardwareLost = false;
    usedLiveHardware = false;
    zeroSlots = {};
    zeroWindowOpen = false;
    log({ type: "serial", message: "cart disconnected", accepted: true, source: "serial", payload: reason ?? "" });
    return getState();
  }

  function resumeZeroCheck({ grams, slot = "S1" } = {}) {
    if (slot !== "S1" && slot !== "S2") {
      const message = "Unknown slot";
      setMessage(message, true);
      log({ type: "tare", rule: "SCALE", accepted: false, message, payload: String(slot), source: "serial" });
      return getState();
    }
    const hello = hardwareIsLive();
    const tareG = state.cradle[slot]?.tareG ?? 0;
    const g = grams == null || grams === "" ? NaN : Number(grams);
    const reading = Number.isFinite(g) ? evaluateScaleHealth(g, tareG, rules) : null;
    if (reading) {
      // Sentinel stress B2: every slot reading is logged, with its slot.
      log({
        type: "tare",
        rule: "SCALE",
        accepted: reading.accepted,
        message: reading.accepted ? `zero check ok ${slot}` : (reading.message || MESSAGES.recalibrate),
        payload: `${slot} ${g} g`,
        source: "serial",
      });
    }
    const active = hardwareLost || endOfRunZeroRequired || zeroWindowOpen;
    if (!active) return getState();
    if (endOfRunZeroRequired && !hardwareLost && runMeta.runValid !== VALIDITY_PENDING
        && (!zeroWindowOpen || zeroSlots[slot] != null)) {
      // Scout ruling (c56370a): the end-of-run decision is final. The only
      // reading that still counts is the other slot's line of the SAME check
      // (one zero_report answer covers S1 and S2), never a later re-check.
      return getState();
    }
    if (reading && hello) zeroSlots[slot] = reading;
    const zeroCheck = hello ? aggregateZero() : null;
    const status = restock()?.status;
    // After a cancel during HARDWARE LOST the task is OPEN; the reconnect
    // check is the same as for CLAIMED (no tote on a slot).
    const decision = evaluateResumeAfterReconnect(resumeArgs({
      hello,
      zeroCheck,
      status: status === "OPEN" ? "CLAIMED" : status,
    }));
    if (zeroSlots.S1 != null && zeroSlots.S2 != null) zeroWindowOpen = false;
    if (decision.endOfRunZero) {
      applyEndOfRunZero(zeroCheck, { hello });
      if (hello) hardwareLost = false;
      if (decision.runValid) setMessage("");
      else setMessage(hardwareLostMessage(decision), true);
      return getState();
    }
    if (decision.resume) {
      if (hardwareLost) {
        hardwareLost = false;
        zeroBothRequired = false;
        log({ type: "serial", message: "resumed", accepted: true, source: "serial", rule: "SCALE" });
      }
      setMessage("");
      return getState();
    }
    if (!hardwareLost && hello && zeroCheck?.accepted === false) {
      // A late slot (e.g. S2's zero_report line after S1 passed) failed: hold
      // the task again until a passing tare on every slot.
      hardwareLost = true;
      log({ type: "serial", message: `${HARDWARE_LOST} — tare check failed on ${zeroCheck.slots.join(", ")}`, accepted: false, source: "serial", rule: "SCALE" });
    }
    if (zeroBothRequired && !decision.cancelOnly && hello && zeroCheck == null) setMessage(TARE_BOTH_REQUIRED, true);
    else setMessage(hardwareLostMessage(decision), true);
    return getState();
  }

  function isSerialEvent(ev) {
    return ev != null && typeof ev === "object" && !Array.isArray(ev) && typeof ev.t === "string" && ev.t.length > 0;
  }

  function describeEvent(ev) {
    try {
      const s = JSON.stringify(ev);
      return s === undefined ? String(ev) : s.slice(0, 120);
    } catch {
      return String(ev).slice(0, 120);
    }
  }

  function ingestSerialEvents(evs) {
    const raw = Array.isArray(evs) ? evs : evs != null ? [evs] : [];
    const list = [];
    for (const ev of raw) {
      if (isSerialEvent(ev)) list.push(ev);
      else {
        // Sentinel stress B4: a malformed event is a logged rejection, never a crash.
        log({ type: "serial", accepted: false, message: MALFORMED_SERIAL_EVENT, payload: describeEvent(ev), source: "serial", state: restock()?.status });
      }
    }
    if (!list.length) return getState();
    const hello = hardwareIsLive();
    if (!hello) {
      // Sentinel stress B7: with no cart connected (SIMULATED) or the cable
      // pulled (HARDWARE LOST) a serial event cannot be real. Log and ignore.
      log({
        type: "serial",
        accepted: false,
        message: hardwareLost ? SERIAL_IGNORED_LOST : SERIAL_IGNORED_NO_CART,
        payload: list.map((ev) => ev.t).join(","),
        source: "serial",
        state: restock()?.status,
      });
      return getState();
    }
    const pendingAtStart = hardwareLost || (endOfRunZeroRequired && !endOfRunZeroPassed);
    const readings = list.filter((ev) => (ev.t === "weight" || ev.t === "zero_report") && ev.g != null
      && (ev.bay == null || ev.bay === 1 || ev.bay === 2));
    let checked = false;
    for (const ev of readings) {
      // Sentinel stress B2: check every slot in the batch, not just the first.
      // After an early pass, late zero_report lines still count.
      if (!pendingAtStart && !(zeroWindowOpen && ev.t === "zero_report")) continue;
      resumeZeroCheck({ grams: ev.g, slot: ev.bay === 2 ? "S2" : "S1" });
      checked = true;
    }
    if (checked) return getState();
    if (taskIsHeld()) return getState();
    return applyCradleEvents(list, undefined, { source: "serial" });
  }

  function takeSerialOutbound() {
    return hardware.takeOutbound?.() ?? [];
  }

  function rejectSimWeight(slot) {
    setMessage(SIM_WEIGHT_REJECTED, true);
    log({ type: "load", rule: "R5", accepted: false, message: SIM_WEIGHT_REJECTED, payload: slot ?? "", source: "sim", state: restock()?.status });
    return getState();
  }

  function placeTote(slot, toteId) {
    if (usedLiveHardware || hardwareLost) return rejectSimWeight(slot);
    const t = tote(toteId);
    if (!t) {
      setMessage("Unknown tote", true);
      return getState();
    }
    const cell = state.cradle[slot];
    if (!cell) {
      setMessage("Unknown slot", true);
      return getState();
    }
    cell.occupancy = toteId;
    t.slot = slot;
    t.status = "loaded";
    const evs = hardware.feedStable ? hardware.feedStable(slot, t.calibratedMassG) : [];
    cell.grams = t.calibratedMassG;
    log({ type: "load", message: `place ${toteId} on ${slot}`, payload: String(t.calibratedMassG), accepted: true });
    applyCradleEvents(evs, slot);
    tryEnterLoaded();
    return getState();
  }

  function applyLoadSamples(slot, samples) {
    if (usedLiveHardware || hardwareLost) return rejectSimWeight(slot);
    const evs = [];
    for (const s of samples) evs.push(...(hardware.feedWeight?.(slot, s.grams) ?? []));
    return applyCradleEvents(evs, slot);
  }

  /**
   * Laptop-only lift: feed a stable window into Pulse's CradleSimulator
   * (same load / unload / wrong_slot rules as the ESP32 firmware).
   * dropFraction 1 = full lift; 0.60 = exactly the R5 threshold.
   */
  function simulateRemoval(slot, opts = {}) {
    if (usedLiveHardware || hardwareLost) {
      setMessage(SIM_WEIGHT_REJECTED, true);
      log({ type: "removed", rule: "R5", accepted: false, message: SIM_WEIGHT_REJECTED, payload: slot ?? "", source: "sim", state: restock()?.status });
      return getState();
    }
    const dropFraction = opts.dropFraction ?? 1;
    const sampleCount = opts.sampleCount ?? 10;
    const intervalMs = opts.intervalMs ?? 100;
    const task = restock();
    const occ = state.cradle[slot]?.occupancy;
    const t = tote(occ ?? task.toteId);
    const cal = opts.startG ?? t?.calibratedMassG ?? state.cradle[slot]?.grams ?? 0;
    const target = cal - dropFraction * cal;
    const evs = [];
    for (let i = 0; i < sampleCount; i++) {
      if (clock.isFrozen() && i > 0) clock.advance(intervalMs);
      evs.push(...(hardware.feedWeight?.(slot, target) ?? []));
    }
    return applyCradleEvents(evs, slot);
  }

  function shelfCheck(input) {
    if (taskIsHeld()) {
      setMessage(HARDWARE_LOST, true);
      log({ type: "shelf-check", accepted: false, message: HARDWARE_LOST, state: restock()?.status });
      return getState();
    }
    const task = restock();
    const pending = task.pendingCheck ?? {};
    const check = {
      bayId: input.bayId ?? pending.bayId,
      sku: input.sku ?? pending.sku,
      visibleQty: input.visibleQty,
      capturedAt: input.capturedAt ?? (clock.isFrozen()
        ? clock.advance(1000)
        : Math.max(now(), (task.removalAt ?? 0) + 1)),
      skuDecoded: input.skuDecoded ?? pending.skuDecoded ?? input.sku != null,
      bayDecoded: input.bayDecoded ?? pending.bayDecoded ?? input.bayId != null,
      source: input.source ?? "handheld",
      readable: input.readable,
    };
    const ev = evaluateShelfCheck({ check, removalAt: task.removalAt, task, rules });
    if (task.status !== "PLACED" && task.status !== "PARTIAL") {
      // Pressure test F1 (SPEC §5): only PLACED/PARTIAL accept a shelf check, and
      // VERIFIED is final. A rejection keeps its own wording (e.g. "Wrong SKU");
      // anything else is ignored. The state never changes here.
      const message = (!ev.close && !ev.partial && ev.message) ? ev.message : `Ignored: shelf check is not valid at ${task.status}`;
      setMessage(message, true);
      log({ type: "shelf-check", rule: "R6+R7+R8", accepted: false, message, state: task.status, payload: `qty=${check.visibleQty}` });
      return getState();
    }
    if (ev.close) {
      setTaskStatus("VERIFIED");
      task.pendingCheck = null;
      const obs = {
        id: `obs-check-${now()}`,
        bayId: check.bayId,
        mapRev: state.mapRev,
        sku: check.sku,
        visibleQty: check.visibleQty,
        capturedAt: check.capturedAt,
        source: check.source,
        readable: true,
        simulated: true,
      };
      state.observations.push(obs);
      setMessage("");
      log({ type: "shelf-check", rule: "R6+R7+R8", accepted: true, state: "VERIFIED", message: "VERIFIED", payload: `qty=${check.visibleQty}` });
      runMeta.endAt = now();
      return getState();
    }
    if (ev.partial) {
      setTaskStatus("PARTIAL");
      task.pendingCheck = null;
      const obs = {
        id: `obs-check-${now()}`,
        bayId: check.bayId,
        mapRev: state.mapRev,
        sku: check.sku,
        visibleQty: check.visibleQty,
        capturedAt: check.capturedAt,
        source: check.source,
        readable: true,
        simulated: true,
      };
      state.observations.push(obs);
      setMessage("PARTIAL");
      log({ type: "shelf-check", rule: "R8", accepted: false, state: "PARTIAL", message: "PARTIAL", payload: `qty=${check.visibleQty}` });
      return getState();
    }
    setMessage(ev.message, true);
    log({
      type: "shelf-check",
      rule: ev.r6 && !ev.r6.accepted ? "R6" : ev.r7 && !ev.r7.accepted ? "R7" : "R8",
      accepted: false,
      state: task.status,
      message: ev.message,
      payload: `qty=${check.visibleQty ?? ""}`,
    });
    return getState();
  }

  function recordTare(phase, grams, slot = "S1") {
    if (typeof slot !== "string" || !Object.prototype.hasOwnProperty.call(state.cradle, slot)) {
      // Fuzz F2: an unknown slot is a logged rejection, not a crash.
      const message = "Unknown slot";
      setMessage(message, true);
      log({ type: "tare", rule: "SCALE", accepted: false, message, payload: String(slot) });
      return { rule: "SCALE", accepted: false, message };
    }
    const tareG = state.cradle[slot].tareG ?? 0;
    const ev = evaluateScaleHealth(grams, tareG, rules);
    if (phase === "before") runMeta.tareBefore = grams;
    if (phase === "after") runMeta.tareAfter = grams;
    if (!ev.accepted) {
      runMeta.tareOk = "N";
      runMeta.runValid = false;
      setMessage(MESSAGES.recalibrate, true);
      log({ type: "tare", rule: "SCALE", accepted: false, message: MESSAGES.recalibrate, payload: String(grams) });
    } else {
      if (runMeta.tareOk !== "N") runMeta.tareOk = "Y";
      log({ type: "tare", rule: "SCALE", accepted: true, message: `${phase} tare ok`, payload: String(grams) });
    }
    return ev;
  }

  function recordPick(outcome) {
    const p = pick();
    p.status = outcome;
    p.outcomeAt = now();
    log({ type: "pick", message: outcome, state: outcome, accepted: true });
    return getState();
  }

  function litCartSlot() {
    if (state.cradle.S1.led) return "S1";
    if (state.cradle.S2.led) return "S2";
    return null;
  }

  function appendTrial(row) {
    endRun();
    trials.push(emptyTrialRow(row));
  }

  function exportTrialsCsv() {
    return formatTrialCsv(trials);
  }

  function exportEventsCsv() {
    return formatEventCsv(events);
  }

  function getTrials() {
    return trials.slice();
  }

  function clearTrials() {
    trials.length = 0;
  }

  reset();
  return {
    clock,
    rules,
    hardware,
    reset,
    getState,
    claim,
    scan,
    recordRejectedInput,
    placeTote,
    applyLoadSamples,
    simulateRemoval,
    shelfCheck,
    recordTare,
    recordPick,
    cancelTask,
    connectSerial,
    disconnectSerial,
    ingestSerialEvents,
    resumeZeroCheck,
    endRun,
    takeSerialOutbound,
    hardwareView,
    litCartSlot,
    log,
    events,
    now,
    appendTrial,
    exportTrialsCsv,
    exportEventsCsv,
    getTrials,
    clearTrials,
    runMeta,
    chicagoParts,
    getRunMeta: () => runMeta,
  };
}

export function buildTrialRow(engine, overrides = {}) {
  engine.endRun?.();
  const s = engine.getState();
  const meta = engine.getRunMeta();
  const start = meta.startAt ?? engine.now();
  const end = meta.endAt ?? engine.now();
  const startP = engine.chicagoParts(start);
  const endP = engine.chicagoParts(end);
  const t01 = s.totes.find((t) => t.toteId === "T01");
  const t02 = s.totes.find((t) => t.toteId === "T02");
  const task = s.restockTask;
  const lastCheck = [...s.observations].reverse().find((o) => String(o.id).startsWith("obs-check-"));
  const actual = task.status;
  const expected = overrides.expected_state ?? "";
  const falseClose =
    actual === "VERIFIED" && expected && expected !== "VERIFIED" ? "Y" : actual === "VERIFIED" && overrides.shouldNotClose ? "Y" : "N";
  let pass = overrides.pass_fail;
  if (!pass) {
    if (expected && expected !== "n/a" && expected !== "unchanged") {
      pass = actual === expected ? "PASS" : "FAIL";
    } else {
      pass = overrides.pass ?? "";
    }
  }
  if (meta.runValid === false && overrides.invalidMeansFail !== false) {
    // SCALE-OVER-15 is a pass if we correctly flagged the run invalid.
  }
  return emptyTrialRow({
    run_set: overrides.run_set ?? "adhoc",
    run_no: overrides.run_no ?? engine.getTrials().length + 1,
    date: startP.date,
    mode: overrides.mode ?? "laptop-only",
    card_id: overrides.card_id ?? "",
    commit: overrides.commit ?? "",
    picker: overrides.picker ?? "",
    stocker: overrides.stocker ?? "",
    observer: overrides.observer ?? "",
    props_checklist_ok: overrides.props_checklist_ok ?? "",
    props_reset: overrides.props_reset ?? "Y",
    endcap_at_B3: s.endcapMoved && s.endcapTo === "B3" ? "Y" : "N",
    t01_weight_g: t01?.calibratedMassG ?? "",
    t02_weight_g: t02?.calibratedMassG ?? "",
    map_rev: s.mapRev,
    tare_before_g: meta.tareBefore ?? "",
    tare_after_g: meta.tareAfter ?? "",
    tare_ok: meta.tareBefore == null && meta.tareAfter == null ? "NA" : meta.tareOk,
    start_time: startP.time,
    end_time: endP.time,
    picker_s: overrides.picker_s ?? "",
    stocker_s: overrides.stocker_s ?? (meta.endAt != null ? Math.round((end - start) / 1000) : ""),
    expected_state: expected,
    actual_state: actual,
    expected_result: overrides.expected_result ?? "",
    actual_result: overrides.actual_result ?? task.lastMessage ?? actual,
    visible_qty: lastCheck?.visibleQty ?? "",
    observer_sku: overrides.observer_sku ?? lastCheck?.sku ?? "",
    observer_qty: overrides.observer_qty ?? lastCheck?.visibleQty ?? "",
    observer_match: overrides.observer_match ?? "",
    false_close: overrides.false_close ?? falseClose,
    repeat_trip: overrides.repeat_trip ?? "",
    pick_rescued: overrides.pick_rescued ?? "",
    pass_fail: pass,
    defects: overrides.defects ?? "",
    notes: overrides.notes ?? "",
  });
}
