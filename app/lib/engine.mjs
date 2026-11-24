import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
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

const root = join(dirname(fileURLToPath(import.meta.url)), "../", "../");

function loadJson(rel) {
  return JSON.parse(readFileSync(join(root, rel), "utf8"));
}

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
        "SIMULATED — aisle, SKUs, totes, observations, and BrainOS/Walmart data are simulated. Not live store data.",
        "PROPOSED — robot re-check after restock is a concept, not a result.",
        "RECORDED / research evaluation, not part of the product — LocateAnything, if shown.",
      ],
    };
    events.length = 0;
    runMeta = { tareBefore: null, tareAfter: null, tareOk: "NA", runValid: true, startAt: t0, endAt: null };
    hardwareLost = false;
    endOfRunZeroRequired = false;
    endOfRunZeroPassed = false;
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
    hardwareLost = false;
    if (hardware.lost || hardware.mode === "HARDWARE LOST") hardware.goSim?.();
    syncLedsFromHardware();
    usedLiveHardware = hardware.live === true || hardware.mode === "LIVE";
    setMessage("");
    log({ type: "task_cancelled", accepted: true, message: "task_cancelled", state: left });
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

  function scan(payload, meta = {}) {
    return withInputSource(meta.source ?? "sim", () => scanInner(payload, meta));
  }

  function scanInner(payload, meta = {}) {
    const parsed = parseQr(payload);
    const task = restock();
    const prev = task.status;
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
    if (runMeta.runValid === true || runMeta.runValid === false) return;
    if (hello && zeroCheck?.accepted === true) {
      endOfRunZeroPassed = true;
      runMeta.runValid = true;
      log({ type: "tare", rule: "SCALE", accepted: true, message: "end-of-run tare check passed", source: "serial" });
    } else if (hello && zeroCheck) {
      endOfRunZeroPassed = false;
      runMeta.runValid = false;
    }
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
    if (hardwareLost || endOfRunZeroRequired) {
      hardware.command?.("zero_report");
      const decision = evaluateResumeAfterReconnect(resumeArgs({ hello: true, zeroCheck: null }));
      if (decision.endOfRunZero) {
        hardwareLost = false;
        setMessage("");
      } else {
        setMessage(hardwareLostMessage(decision), true);
      }
    }
    return getState();
  }

  function disconnectSerial({ reason } = {}) {
    if (usedLiveHardware && runInProgress()) {
      hardware.goLost?.();
      hardwareLost = true;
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
    hardware.goSim?.();
    hardwareLost = false;
    usedLiveHardware = false;
    log({ type: "serial", message: "cart disconnected", accepted: true, source: "serial", payload: reason ?? "" });
    return getState();
  }

  function resumeZeroCheck({ grams, slot = "S1" } = {}) {
    const hello = hardware.live === true || hardware.mode === "LIVE";
    const tareG = state.cradle[slot]?.tareG ?? 0;
    const zeroCheck = grams == null ? null : evaluateScaleHealth(Number(grams), tareG, rules);
    if (zeroCheck) {
      log({
        type: "tare",
        rule: "SCALE",
        accepted: zeroCheck.accepted,
        message: zeroCheck.accepted ? "zero check ok" : (zeroCheck.message || MESSAGES.recalibrate),
        payload: String(grams),
        source: "serial",
      });
    }
    const decision = evaluateResumeAfterReconnect(resumeArgs({ hello, zeroCheck }));
    if (decision.endOfRunZero) {
      applyEndOfRunZero(zeroCheck, { hello });
      if (hello) hardwareLost = false;
      if (decision.runValid) setMessage("");
      else setMessage(hardwareLostMessage(decision), true);
      return getState();
    }
    if (decision.resume) {
      hardwareLost = false;
      setMessage("");
      log({ type: "serial", message: "resumed", accepted: true, source: "serial", rule: "SCALE" });
    } else {
      setMessage(hardwareLostMessage(decision), true);
    }
    return getState();
  }

  function ingestSerialEvents(evs) {
    const list = Array.isArray(evs) ? evs : evs ? [evs] : [];
    const hello = hardware.live === true || hardware.mode === "LIVE";
    const reading = list.find((ev) => (ev.t === "weight" || ev.t === "zero_report") && ev.g != null);
    if (hello && reading && (hardwareLost || (endOfRunZeroRequired && !endOfRunZeroPassed))) {
      const slot = reading.bay === 1 ? "S1" : reading.bay === 2 ? "S2" : "S1";
      resumeZeroCheck({ grams: reading.g, slot });
      if (taskIsHeld() || (endOfRunZeroRequired && !taskIsHeld())) return getState();
    }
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
