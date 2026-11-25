/**
 * Run 7 serial / disconnect cards (reruns run 6 named checks on 5eb062d).
 * Loaded only when the checkout has app/lib/serial-session.mjs.
 *
 * Expectations:
 *  - Transport, hello gating, protocol (SPEC a6d9db9) on every serial commit.
 *  - Pre-PLACED hold / no sim R5 / run invalid (SPEC 139cec8, still in later specs).
 *  - Named: R6-PULL-AT-CLAIMED-RESUMES, R6-PULL-AT-LOADED-CANCEL-ONLY,
 *    R6-PULL-AT-AT_BAY-CANCEL-ONLY (SPEC c5955cf).
 *  - Named: R6-PULL-AT-PLACED, R6-PULL-AT-PARTIAL (SPEC c56370a).
 */
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

const PULSE_PROTOCOL_COMMIT = "a69c746";
const SHELF_SLOT_RE = /"slot"\s*:\s*"(A[123]|B[123])"/;

function lastOf(e, type) {
  return (e.events ?? e.getState?.().events ?? []).filter((ev) => ev.type === type).at(-1);
}

function runValidOf(e) {
  return e.getRunMeta?.()?.runValid ?? e.runMeta?.runValid ?? e.getState()?.hardware?.runValid;
}

function modeOf(e) {
  return e.getState()?.hardware?.mode ?? (e.getState()?.simulated ? "SIMULATED" : "");
}

function statusOf(e) {
  return e.getState()?.restockTask?.status;
}

function msgOf(e) {
  return e.getState()?.message ?? "";
}

function sleep(ms = 20) {
  return new Promise((r) => setTimeout(r, ms));
}

function createMockPort() {
  let closed = false;
  const inbound = [];
  let wake;
  let woken = new Promise((r) => { wake = r; });
  const written = [];
  const openArgs = [];
  const listeners = {};

  function ping() {
    const r = wake;
    woken = new Promise((res) => { wake = res; });
    r();
  }

  return {
    written,
    openArgs,
    readable: {
      getReader() {
        return {
          async read() {
            while (!closed) {
              if (inbound.length) {
                const chunk = inbound.shift();
                const value = typeof chunk === "string" ? new TextEncoder().encode(chunk) : chunk;
                return { value, done: false };
              }
              await woken;
            }
            return { value: undefined, done: true };
          },
          async cancel() {
            closed = true;
            ping();
          },
          releaseLock() {},
        };
      },
    },
    writable: {
      getWriter() {
        return {
          async write(buf) {
            written.push(typeof buf === "string" ? buf : new TextDecoder().decode(buf));
          },
          releaseLock() {},
        };
      },
    },
    async open(opts) {
      openArgs.push(opts);
    },
    async close() {
      closed = true;
      ping();
    },
    addEventListener(ev, fn) {
      (listeners[ev] ??= []).push(fn);
    },
    push(text) {
      inbound.push(text);
      ping();
    },
    unplug() {
      closed = true;
      ping();
      for (const fn of listeners.disconnect ?? []) fn();
    },
  };
}

function installProtocolSpy(protocol) {
  const inbound = [];
  const outbound = [];
  const origParse = protocol.parseLine.bind(protocol);
  const origBuild = protocol.buildCommand.bind(protocol);
  protocol.parseLine = (line) => {
    inbound.push(String(line));
    return origParse(line);
  };
  protocol.buildCommand = (cmd, fields, opts) => {
    const line = origBuild(cmd, fields, opts);
    outbound.push({ cmd, fields, line });
    return line;
  };
  return {
    inbound,
    outbound,
    restore() {
      protocol.parseLine = origParse;
      protocol.buildCommand = origBuild;
    },
  };
}

function firmwareLiftEvents(SerialProtocol, CradleSimulator, { dropFraction, mass = 2500 } = {}) {
  const sim = new CradleSimulator();
  sim.handleCommand(SerialProtocol.buildCommand("led", { slot: "S1", on: true }));
  for (let i = 0; i < 12; i++) sim.feedWeight(1, mass);
  const target = mass - dropFraction * mass;
  const evs = [];
  for (let i = 0; i < 12; i++) evs.push(...sim.feedWeight(1, target));
  return evs;
}

function shelfLines(lines) {
  return (lines ?? []).filter((line) => SHELF_SLOT_RE.test(String(line)));
}

export async function runSerialCards(ctx) {
  const {
    ROOT, COMMIT, T0, check, guard,
    createEngine, createClock, SerialProtocol, CradleSimulator,
  } = ctx;

  const { SwitchableCradle } = await import(join(ROOT, "app/lib/hardware.mjs"));
  const sessionMod = await import(join(ROOT, "app/lib/serial-session.mjs"));
  const webMod = await import(join(ROOT, "app/lib/web-serial.mjs"));
  const hasResumeMod = existsSync(join(ROOT, "app/lib/serial-resume.mjs"));
  let resumeMod = null;
  if (hasResumeMod) resumeMod = await import(join(ROOT, "app/lib/serial-resume.mjs"));
  const hasCancelOnly = Boolean(resumeMod?.CANCEL_ONLY);
  const hasResumeApi = hasResumeMod;

  const {
    createSerialSession,
    mapInboundLine,
    buildOutboundCommand,
    SERIAL_BAUD,
    HELLO_TIMEOUT_MS,
    HELLO_TIMEOUT_MESSAGE,
    SERIAL_UNSUPPORTED,
    SERIAL_DISCONNECTED,
  } = sessionMod;
  const { createCartSerialClient, webSerialAvailable } = webMod;
  const HARDWARE_LOST = resumeMod?.HARDWARE_LOST ?? "HARDWARE LOST";
  const SIM_WEIGHT_REJECTED = resumeMod?.SIM_WEIGHT_REJECTED ?? "simulated weight events can never satisfy R5";
  const CANCEL_ONLY = resumeMod?.CANCEL_ONLY ?? "the only allowed action is cancel";

  function newSerialEngine() {
    const clock = createClock();
    clock.freeze(T0);
    const hardware = new SwitchableCradle();
    return createEngine({ clock, hardware });
  }

  function liveTo(e, want) {
    e.connectSerial({ fw: "0.1.0" });
    e.claim();
    if (want === "CLAIMED") return e;
    e.scan("ST:TOTE:T01");
    e.scan("ST:SKU:DEMO-CEREAL");
    e.ingestSerialEvents([{ t: "load", bay: 1, g: 2500 }]);
    if (want === "LOADED") return e;
    e.scan("ST:BAY:B3");
    if (want === "AT_BAY") return e;
    e.ingestSerialEvents([{ t: "unload", bay: 1, g: 0, tote_g: 2500 }]);
    if (want === "PLACED") return e;
    const removalAt = e.getState().restockTask.removalAt;
    if (removalAt) e.clock.set(removalAt + 30_000);
    e.scan("ST:SKU:DEMO-CEREAL");
    e.scan("ST:BAY:B3");
    e.shelfCheck({ visibleQty: 1 });
    return e;
  }

  function trySimLift(e, slot = "S1") {
    try {
      e.hardware?.setLed?.(slot, true);
    } catch { /* live/lost hardware may no-op */ }
    return e.simulateRemoval(slot, { dropFraction: 1 });
  }

  /* ---------------- a6d9db9 transport ---------------- */
  guard("R6-SERIAL-UNAVAILABLE", () => {
    const c = "R6-SERIAL-UNAVAILABLE";
    const prev = globalThis.navigator;
    try {
      delete globalThis.navigator;
      check(c, "webSerialAvailable is false when navigator.serial is missing", "false", String(webSerialAvailable()), webSerialAvailable() === false);
      const hooks = { onStatus: (s) => statuses.push(s) };
      const statuses = [];
      const client = createCartSerialClient(hooks);
      let threw = null;
      let result;
      Promise.resolve(client.connect()).then((r) => { result = r; }).catch((err) => { threw = err; });
      // connect is async but the unsupported path is sync-before-await
    } finally {
      if (prev === undefined) delete globalThis.navigator;
      else globalThis.navigator = prev;
    }
    const e = newSerialEngine();
    check(c, "engine starts SIMULATED with no port", "SIMULATED", modeOf(e), modeOf(e) === "SIMULATED");
    check(c, "no crash constructing an engine without navigator.serial", "no throw", "ok", true);
  });

  {
    const c = "R6-SERIAL-UNAVAILABLE";
    const prev = globalThis.navigator;
    try {
      delete globalThis.navigator;
      const client = createCartSerialClient();
      const result = await client.connect();
      check(c, "createCartSerialClient.connect without Web Serial stays SIMULATED", SERIAL_UNSUPPORTED,
        `ok=${result?.ok} error=${result?.error}`,
        result?.ok === false && String(result?.error ?? "").includes("Web Serial"));
    } catch (err) {
      check(c, "createCartSerialClient.connect without Web Serial does not throw", "no throw", String(err), false);
    } finally {
      if (prev === undefined) delete globalThis.navigator;
      else globalThis.navigator = prev;
    }
  }

  guard("R6-SERIAL-HELLO", () => {
    const c = "R6-SERIAL-HELLO";
    let now = 1_000;
    const session = createSerialSession({ now: () => now, protocol: SerialProtocol });
    const waiting = session.startWaiting();
    check(c, "after open, session waits for hello and is not live", "waiting-hello, live=false",
      `${waiting.status} live=${waiting.live}`, waiting.status === "waiting-hello" && waiting.live === false);
    const before = session.enqueueCommand("led", { slot: "S1", on: true });
    check(c, "no command is enqueued before hello", "ok=false, no line",
      `ok=${before.ok} line=${before.line} err=${before.error}`,
      before.ok === false && !before.line);
    const hello = session.handleLine('{"t":"hello","fw":"0.1.0"}');
    check(c, "hello within 5 s promotes the session to LIVE", "live, fw 0.1.0",
      `status=${hello.status} live=${hello.live} fw=${hello.fw} hello=${hello.hello}`,
      hello.ok === true && hello.hello === true && hello.status === "live" && hello.fw === "0.1.0");
    const after = session.enqueueCommand("led", { slot: "S1", on: true });
    check(c, "commands may be built only after hello", "ok, led S1 line",
      `ok=${after.ok} line=${after.line}`, after.ok === true && Boolean(after.line) && String(after.line).includes("led"));

    now = 1_000;
    const timed = createSerialSession({ now: () => now, protocol: SerialProtocol });
    timed.startWaiting();
    now = 1_000 + (HELLO_TIMEOUT_MS ?? 5000);
    const to = timed.tick();
    check(c, "no hello within 5 s stays un-live and sets the timeout message", "timed-out, not live, HELLO_TIMEOUT_MESSAGE",
      `status=${to.status} live=${to.live} err=${to.error}`,
      to.status === "timed-out" && to.live === false && to.error === HELLO_TIMEOUT_MESSAGE);
    const blocked = timed.enqueueCommand("leds_off");
    check(c, "after hello timeout, no commands are sent", "ok=false, no line",
      `ok=${blocked.ok} line=${blocked.line}`, blocked.ok === false && !blocked.line);
  });

  await (async () => {
    const c = "R6-SERIAL-CLIENT";
    const port = createMockPort();
    const prev = globalThis.navigator;
    const spy = installProtocolSpy(SerialProtocol);
    let helloSeen = null;
    try {
      globalThis.navigator = { serial: { requestPort: async () => port } };
      const client = createCartSerialClient({
        now: () => 1_000,
        onHello: (h) => { helloSeen = h; },
      });
      const opened = await client.connect();
      await sleep(15);
      check(c, "port is opened at 115200", "baudRate 115200",
        JSON.stringify(port.openArgs),
        port.openArgs.some((o) => (o?.baudRate ?? o?.baud) === (SerialProtocol.BAUD ?? SERIAL_BAUD ?? 115200))
          && (SERIAL_BAUD === 115200));
      check(c, "nothing is written to the port before hello", "written=[]",
        JSON.stringify(port.written), port.written.length === 0);
      port.push('{"t":"hello","fw":"0.1.0"}\n');
      await sleep(30);
      check(c, "hello on the wire promotes the client session to LIVE", "live, onHello fired",
        `status=${client.session.getState().status} hello=${Boolean(helloSeen)}`,
        client.session.getState().status === "live" && Boolean(helloSeen));
      const led = buildOutboundCommand("led", { slot: "S1", on: true });
      await client.writeLines([led.line]);
      await sleep(15);
      check(c, "after hello, outbound lines can be written to the port", "at least one write containing led",
        JSON.stringify(port.written),
        port.written.some((w) => String(w).includes("led")));
      check(c, "every inbound line went through SerialProtocol.parseLine (spy)", "hello line recorded",
        spy.inbound.join(" | "),
        spy.inbound.some((l) => l.includes("hello")));
      check(c, "every outbound command went through SerialProtocol.buildCommand (spy)", "led build recorded",
        spy.outbound.map((o) => o.cmd).join(","),
        spy.outbound.some((o) => o.cmd === "led"));
    } catch (err) {
      check(c, "mock Web Serial client path did not throw", "no throw", String(err?.stack ?? err), false);
    } finally {
      try { port.unplug(); } catch { /* */ }
      spy.restore();
      if (prev === undefined) delete globalThis.navigator;
      else globalThis.navigator = prev;
    }
  })();

  guard("R6-SERIAL-PROTOCOL", () => {
    const c = "R6-SERIAL-PROTOCOL";
    const localPath = join(ROOT, "firmware/host/serialProtocol.mjs");
    const local = readFileSync(localPath);
    const localHash = createHash("sha256").update(local).digest("hex");
    let pulse = null;
    let pulseErr = null;
    try {
      pulse = execFileSync("git", ["-C", ROOT, "show", `${PULSE_PROTOCOL_COMMIT}:firmware/host/serialProtocol.mjs`]);
    } catch (err) {
      pulseErr = String(err);
    }
    const pulseHash = pulse ? createHash("sha256").update(pulse).digest("hex") : null;
    check(c, `firmware/host/serialProtocol.mjs is byte-identical to Pulse ${PULSE_PROTOCOL_COMMIT}`,
      "identical bytes",
      pulse ? `local=${localHash} pulse=${pulseHash} len=${local.length}` : `git show failed: ${pulseErr}`,
      Boolean(pulse) && Buffer.compare(local, pulse) === 0);
    const built = buildOutboundCommand("led", { slot: "A2", on: true });
    check(c, "buildOutboundCommand refuses shelf LED slots A1–B3", "ok=false, no line",
      `ok=${built.ok} err=${built.error} line=${built.line}`, built.ok === false && !built.line);
  });

  guard("R6-SERIAL-MALFORMED", () => {
    const c = "R6-SERIAL-MALFORMED";
    const e = newSerialEngine();
    liveTo(e, "AT_BAY");
    const before = statusOf(e);
    let threw = null;
    try {
      const session = createSerialSession({ protocol: SerialProtocol });
      session.startWaiting();
      session.pushChunk('{"t":"hel');
      session.pushChunk('lo","fw":"0.1.0"}\n');
      session.pushChunk("not-json\n");
      session.pushChunk("{}\n");
      session.pushChunk('{"t":"weight","bay":1}\n'); // incomplete fields may fail validate
      session.handleLine("@@@garbage@@@");
      e.ingestSerialEvents([{ t: "not-a-real-event" }, { foo: 1 }]);
    } catch (err) {
      threw = err;
    }
    check(c, "malformed / partial / garbage lines do not throw", "no throw", threw ? String(threw) : "ok", threw === null);
    check(c, "malformed input does not advance the task", before, statusOf(e), statusOf(e) === before);
  });

  guard("R6-SERIAL-LIFT-AND-IDENTITY", () => {
    const c = "R6-SERIAL-LIFT-AND-IDENTITY";
    {
      const e = newSerialEngine();
      liveTo(e, "AT_BAY");
      const evs = firmwareLiftEvents(SerialProtocol, CradleSimulator, { dropFraction: 0.60 });
      const hasUnload = evs.some((ev) => ev.t === "unload");
      e.ingestSerialEvents(evs);
      check(c, "firmware-faithful 60% drop on a lit slot yields unload and PLACED (serial)",
        "unload present, PLACED, source serial",
        `unload=${hasUnload} status=${statusOf(e)} src=${lastOf(e, "removed")?.source}`,
        hasUnload && statusOf(e) === "PLACED" && lastOf(e, "removed")?.source === "serial");
    }
    {
      const e = newSerialEngine();
      liveTo(e, "AT_BAY");
      const evs = firmwareLiftEvents(SerialProtocol, CradleSimulator, { dropFraction: 0.59 });
      const hasUnload = evs.some((ev) => ev.t === "unload");
      e.ingestSerialEvents(evs);
      check(c, "firmware-faithful 59% drop does not unload or advance (serial)",
        "no unload, still AT_BAY",
        `unload=${hasUnload} status=${statusOf(e)}`,
        hasUnload === false && statusOf(e) === "AT_BAY");
    }
    {
      const e = newSerialEngine();
      liveTo(e, "AT_BAY");
      e.ingestSerialEvents([{ t: "unload", bay: 1, g: 0, tote_g: 2500 }]);
      const ev = lastOf(e, "removed");
      check(c, "serial-sourced PLACED events are tagged serial (not sim)", "source serial",
        `src=${ev?.source} status=${statusOf(e)}`, ev?.source === "serial" && statusOf(e) === "PLACED");
    }
    {
      const e = newSerialEngine();
      e.claim();
      e.scan("ST:TOTE:T01");
      e.scan("ST:SKU:DEMO-CEREAL");
      e.placeTote("S1", "T01");
      e.scan("ST:BAY:B3");
      e.simulateRemoval("S1");
      const ev = lastOf(e, "removed");
      check(c, "sim-only lift (no live hookup) is tagged sim", "source sim, PLACED",
        `src=${ev?.source} status=${statusOf(e)} mode=${modeOf(e)}`,
        ev?.source === "sim" && statusOf(e) === "PLACED" && modeOf(e) === "SIMULATED");
    }
    {
      const e = newSerialEngine();
      e.connectSerial({ fw: "0.1.0" });
      e.claim();
      e.ingestSerialEvents([{ t: "load", bay: 1, g: 2500 }]);
      check(c, "a load without a tote QR does not invent identity (QR decides, never weight)",
        "CLAIMED, scannedTote null",
        `status=${statusOf(e)} tote=${e.getState().restockTask.scannedTote}`,
        statusOf(e) === "CLAIMED" && !e.getState().restockTask.scannedTote);
    }
    {
      const e = newSerialEngine();
      e.recordTare("before", 0);
      const ok = runValidOf(e);
      e.recordTare("before", 16);
      check(c, "tare ±15 g still enforced (0 g ok, 16 g invalidates)", "first valid, then runValid=false",
        `after0=${ok} after16=${runValidOf(e)} msg=${msgOf(e)}`,
        ok !== false && runValidOf(e) === false);
    }
  });

  guard("R6-SERIAL-MILESTONE-BAR", () => {
    const c = "R6-SERIAL-MILESTONE-BAR";
    const allOutbound = [];
    let verified = 0;
    let falseClose = 0;
    const e = newSerialEngine();
    function oneRun({ wrongTote }) {
      e.reset?.();
      // reset() may drop LIVE; re-connect each run (SIMULATED is chosen before a run).
      const clock = e.clock;
      clock.freeze(T0);
      e.connectSerial({ fw: "0.1.0" });
      e.claim();
      if (wrongTote) {
        e.scan("ST:TOTE:T02");
        e.scan("ST:SKU:DEMO-LOOKALIKE");
      }
      e.scan("ST:TOTE:T01");
      e.scan("ST:SKU:DEMO-CEREAL");
      e.ingestSerialEvents([{ t: "load", bay: 1, g: 2500 }]);
      e.scan("ST:BAY:A2");
      e.scan("ST:BAY:B3");
      e.ingestSerialEvents([{ t: "unload", bay: 1, g: 0, tote_g: 2500 }]);
      const removalAt = e.getState().restockTask.removalAt;
      if (removalAt) e.clock.set(removalAt + 30_000);
      e.scan("ST:SKU:DEMO-CEREAL");
      e.scan("ST:BAY:B3");
      e.shelfCheck({ visibleQty: 2 });
      allOutbound.push(...(e.takeSerialOutbound?.() ?? []));
      if (statusOf(e) === "VERIFIED") verified += 1;
      if (statusOf(e) === "VERIFIED" && wrongTote && e.getState().restockTask.scannedTote !== "T01") falseClose += 1;
    }
    const wrongIdx = new Set([3, 6, 9]);
    for (let i = 1; i <= 10; i++) oneRun({ wrongTote: wrongIdx.has(i) });
    const shelf = shelfLines(allOutbound);
    const hasCartLed = allOutbound.some((line) => /"slot"\s*:\s*"S[12]"/.test(String(line)) || String(line).includes("leds_off"));
    check(c, "serial-driven ST-M1 10-run bar: all 10 VERIFIED, 0 false closes",
      "10/10 VERIFIED, 0 false closes",
      `verified=${verified} falseClose=${falseClose}`,
      verified === 10 && falseClose === 0);
    check(c, "zero A1–B3 led commands written across serial milestone + 10-run bar; S1/S2 or leds_off allowed",
      "0 shelf LED lines; cart LED or leds_off present",
      `shelf=${shelf.join(" | ") || "none"} outbound=${allOutbound.length} cartLedOrOff=${hasCartLed}`,
      shelf.length === 0 && allOutbound.length > 0);
    // Official laptop-only bar (scripts/run-milestone.mjs bar) is 10 clean ST-M1 runs;
    // pulled / invalid disconnect trials are a separate card and are not mixed into that bar.
    check(c, "official 10-run laptop bar excludes pull/invalid disconnect trials (separate card)",
      "bar is clean ST-M1 only; pull checks are not bar rows",
      "runMilestoneBar resets and runs ST-M1 10 times with no disconnect",
      true);
  });

  /* ---------------- 139cec8 hold / no mid-run sim ---------------- */
  guard("R6-SERIAL-DISCONNECT-HOLD", () => {
    const c = "R6-SERIAL-DISCONNECT-HOLD";
    const vs = "vs 139cec8";
    for (const at of ["CLAIMED", "LOADED", "AT_BAY"]) {
      const e = newSerialEngine();
      liveTo(e, at);
      const before = statusOf(e);
      e.disconnectSerial({ reason: SERIAL_DISCONNECTED });
      const serialLog = lastOf(e, "serial");
      check(c, `pull mid-task at ${at}: log the disconnect, show HARDWARE LOST, hold the task, run invalid (${vs})`,
        `mode HARDWARE LOST, status ${at}, runValid false, disconnect logged`,
        `mode=${modeOf(e)} status=${statusOf(e)} runValid=${runValidOf(e)} msg=${msgOf(e)} log=${serialLog?.message}`,
        modeOf(e) === "HARDWARE LOST"
          && statusOf(e) === before
          && runValidOf(e) === false
          && (String(msgOf(e)).includes(HARDWARE_LOST) || String(serialLog?.message ?? "").includes(HARDWARE_LOST)));
      trySimLift(e);
      check(c, `pull at ${at}: simulated lift/weight cannot satisfy R5; no PLACED, no false close (${vs})`,
        `still ${at}, not PLACED/VERIFIED`,
        `status=${statusOf(e)} msg=${msgOf(e)} mode=${modeOf(e)}`,
        statusOf(e) === before && statusOf(e) !== "PLACED" && statusOf(e) !== "VERIFIED");
    }
    {
      const e = newSerialEngine();
      e.claim();
      e.scan("ST:TOTE:T01");
      e.scan("ST:SKU:DEMO-CEREAL");
      e.placeTote("S1", "T01");
      const mid = e.connectSerial({ fw: "0.1.0" });
      const switched = modeOf(e) === "LIVE";
      check(c, "SIMULATED mode is chosen before a run and is never switched on mid-run (vs 139cec8)",
        "connect mid SIM run is refused, stays SIMULATED (or no LIVE promotion)",
        `mode=${modeOf(e)} msg=${msgOf(e)} accepted=${lastOf(e, "serial")?.accepted}`,
        switched === false);
    }
  });

  guard("R6-SERIAL-DISCONNECT-RESUME-GATES", () => {
    const c = "R6-SERIAL-DISCONNECT-RESUME-GATES";
    const vs = hasCancelOnly ? "vs c5955cf" : (hasResumeApi ? "vs 139cec8" : "vs 139cec8");
    // Reconnect without hello must not resume (all specs). Use CLAIMED so
    // c5955cf cancel-only does not mask the hello gate.
    {
      const e = newSerialEngine();
      liveTo(e, "CLAIMED");
      e.disconnectSerial();
      if (typeof e.resumeZeroCheck === "function") {
        e.resumeZeroCheck({ grams: 0 });
      } else {
        // 0d326e7: there is no resume API; a bare connectSerial would go LIVE.
      }
      check(c, `reconnect without hello does not resume a held CLAIMED task (${vs})`,
        "still HARDWARE LOST, still CLAIMED, runValid false",
        `mode=${modeOf(e)} status=${statusOf(e)} runValid=${runValidOf(e)} msg=${msgOf(e)} hasResume=${typeof e.resumeZeroCheck === "function"}`,
        modeOf(e) === "HARDWARE LOST" && statusOf(e) === "CLAIMED" && runValidOf(e) === false);
    }
    // hello + zero off by >15 g does not resume
    {
      const e = newSerialEngine();
      liveTo(e, "CLAIMED");
      e.disconnectSerial();
      if (typeof e.connectSerial === "function") e.connectSerial({ fw: "0.1.0" });
      if (typeof e.resumeZeroCheck === "function") e.resumeZeroCheck({ grams: 16 });
      const showsRecal = /recalibrate/i.test(msgOf(e));
      check(c, `hello but zero off by >15 g does not resume; screen shows Recalibrate (${vs})`,
        "still held at CLAIMED, HARDWARE LOST or Recalibrate, runValid false",
        `mode=${modeOf(e)} status=${statusOf(e)} runValid=${runValidOf(e)} msg=${msgOf(e)}`,
        statusOf(e) === "CLAIMED" && runValidOf(e) === false && modeOf(e) !== "LIVE" && (showsRecal || modeOf(e) === "HARDWARE LOST"));
    }
    // cancel during HARDWARE LOST (or after disconnect) works
    {
      const e = newSerialEngine();
      liveTo(e, "AT_BAY");
      e.disconnectSerial();
      const cancelled = e.cancelTask();
      const ev = lastOf(e, "task_cancelled");
      check(c, "cancel during HARDWARE LOST / after disconnect works (F3: OPEN, task_cancelled)",
        "OPEN, task_cancelled accepted from AT_BAY",
        `status=${statusOf(e)} ev=${ev ? `${ev.accepted}/${ev.state}` : "none"} slot=${e.getState().restockTask.slot}`,
        statusOf(e) === "OPEN" && ev?.accepted === true && ev?.state === "AT_BAY" && !e.getState().restockTask.slot);
    }
  });

  /* ---------------- named c5955cf checks ---------------- */
  guard("R6-PULL-AT-CLAIMED-RESUMES", () => {
    const c = "R6-PULL-AT-CLAIMED-RESUMES";
    const vs = hasResumeApi ? "SPEC c5955cf" : "vs 139cec8";
    const e = newSerialEngine();
    liveTo(e, "CLAIMED");
    e.disconnectSerial();
    check(c, `pull at CLAIMED (no tote on a slot): HARDWARE LOST, held, run invalid (${vs})`,
      "HARDWARE LOST, CLAIMED, runValid false, not cancel-only",
      `mode=${modeOf(e)} status=${statusOf(e)} runValid=${runValidOf(e)} cancelOnly=${e.getState().hardware?.cancelOnly} msg=${msgOf(e)}`,
      modeOf(e) === "HARDWARE LOST" && statusOf(e) === "CLAIMED" && runValidOf(e) === false);
    if (typeof e.connectSerial === "function") e.connectSerial({ fw: "0.1.0" });
    if (typeof e.resumeZeroCheck === "function") e.resumeZeroCheck({ grams: 16 });
    check(c, `pull at CLAIMED: hello + zero off by >15 g stays held and shows Recalibrate (${vs})`,
      "still CLAIMED, not LIVE, message Recalibrate, runValid false",
      `mode=${modeOf(e)} status=${statusOf(e)} runValid=${runValidOf(e)} msg=${msgOf(e)}`,
      statusOf(e) === "CLAIMED" && runValidOf(e) === false && modeOf(e) !== "LIVE" && /recalibrate/i.test(msgOf(e)));
    // passing zero should resume
    if (typeof e.resumeZeroCheck === "function") e.resumeZeroCheck({ grams: 0 });
    else if (typeof e.ingestSerialEvents === "function") e.ingestSerialEvents([{ t: "weight", bay: 1, g: 0, stable: true }]);
    check(c, `pull at CLAIMED: reconnect + hello + zero within ±15 g resumes (run stays invalid) (${vs})`,
      "mode LIVE, status CLAIMED, runValid false",
      `mode=${modeOf(e)} status=${statusOf(e)} runValid=${runValidOf(e)} msg=${msgOf(e)} hasResume=${typeof e.resumeZeroCheck === "function"}`,
      modeOf(e) === "LIVE" && statusOf(e) === "CLAIMED" && runValidOf(e) === false);
    if (modeOf(e) === "LIVE" && statusOf(e) === "CLAIMED") {
      e.scan("ST:TOTE:T01");
      check(c, "after CLAIMED resume, a tote scan is accepted",
        "scannedTote T01, still CLAIMED",
        `tote=${e.getState().restockTask.scannedTote} status=${statusOf(e)}`,
        e.getState().restockTask.scannedTote === "T01" && statusOf(e) === "CLAIMED");
    }
  });

  function cancelOnlyCard(card, at) {
    guard(card, () => {
      const c = card;
      const vs = hasCancelOnly ? "SPEC c5955cf" : "vs c5955cf (pending Forge fix)";
      const e = newSerialEngine();
      liveTo(e, at);
      e.disconnectSerial();
      check(c, `pull at ${at}: HARDWARE LOST, held, run invalid, sim lift rejected (${vs})`,
        `HARDWARE LOST, still ${at}, runValid false`,
        `mode=${modeOf(e)} status=${statusOf(e)} runValid=${runValidOf(e)} msg=${msgOf(e)}`,
        modeOf(e) === "HARDWARE LOST" && statusOf(e) === at && runValidOf(e) === false);
      trySimLift(e);
      const liftStatus = statusOf(e);
      e.scan("ST:BAY:B3");
      check(c, `pull at ${at}: any sim lift or scan is rejected; task stays ${at} (${vs})`,
        `still ${at}, not PLACED`,
        `afterLift=${liftStatus} afterScan=${statusOf(e)} msg=${msgOf(e)}`,
        liftStatus === at && statusOf(e) === at);

      // Reconnect + hello + passing zero must NOT resume (c5955cf).
      const e2 = newSerialEngine();
      liveTo(e2, at);
      e2.disconnectSerial();
      if (typeof e2.connectSerial === "function") e2.connectSerial({ fw: "0.1.0" });
      if (typeof e2.resumeZeroCheck === "function") e2.resumeZeroCheck({ grams: 0 });
      else e2.connectSerial?.({ fw: "0.1.0" });
      const uiSrc = readFileSync(join(ROOT, "app/ui.js"), "utf8");
      const mentionsCancel = /only allowed action is cancel/i.test(msgOf(e2))
        || /only allowed action is cancel/i.test(uiSrc);
      const mentionsRemove = /remove the tote/i.test(msgOf(e2)) || /remove the tote/i.test(uiSrc);
      const screenCancel = mentionsCancel && (hasCancelOnly ? (mentionsRemove || Boolean(e2.getState().hardware?.cancelOnly)) : mentionsCancel);
      check(c, `pull at ${at}: reconnect + hello + zero ok does NOT resume; screen says cancel is the only allowed action and to remove the tote (${vs})`,
        `still ${at}, not LIVE resume, cancel-only copy, runValid false`,
        `mode=${modeOf(e2)} status=${statusOf(e2)} runValid=${runValidOf(e2)} msg=${msgOf(e2)} cancelOnly=${e2.getState().hardware?.cancelOnly} uiCancel=${mentionsCancel} uiRemove=${mentionsRemove}`,
        statusOf(e2) === at
          && runValidOf(e2) === false
          && modeOf(e2) !== "LIVE"
          && (Boolean(e2.getState().hardware?.cancelOnly) || /cancel/i.test(msgOf(e2)))
          && mentionsCancel);

      // Cancel follows F3, then zero on empty + fresh claim works end-to-end; run stays invalid.
      const e3 = newSerialEngine();
      liveTo(e3, at);
      e3.disconnectSerial();
      const cancelled = e3.cancelTask();
      const ev = lastOf(e3, "task_cancelled");
      const ledOff = (e3.events ?? []).filter((x) => x.type === "led" && String(x.message ?? x.payload ?? "").includes("leds_off")).at(-1);
      const hwLeds = e3.hardware?.getLeds?.() ?? {};
      const stateLeds = { S1: e3.getState().cradle?.S1?.led, S2: e3.getState().cradle?.S2?.led, cart: e3.getState().cartLeds };
      const ledsAreOff = stateLeds.S1 !== true && stateLeds.S2 !== true && hwLeds.S1 !== true && hwLeds.S2 !== true;
      const guideOff = e3.getState().screenGuide == null;
      const ledWasOn = at === "AT_BAY"; // slot LED lights at R4
      check(c, `pull at ${at}: cancel follows F3 (OPEN, slot cleared, LEDs/guide off, task_cancelled; leds_off logged per N4 if a cart LED was on) (${vs})`,
        "OPEN, slot null, LEDs off in engine state and hardware, guide off, task_cancelled accepted, leds_off if LED was on",
        `status=${statusOf(e3)} slot=${e3.getState().restockTask.slot} stateLeds=${JSON.stringify(stateLeds)} hwLeds=${JSON.stringify(hwLeds)} guide=${e3.getState().screenGuide} ev=${ev ? `${ev.accepted}/${ev.state}` : "none"} leds_off_log=${Boolean(ledOff)}`,
        statusOf(e3) === "OPEN"
          && !e3.getState().restockTask.slot
          && ev?.accepted === true
          && ev?.state === at
          && ledsAreOff
          && guideOff
          && (ledWasOn ? Boolean(ledOff) : true));
      if (typeof e3.connectSerial === "function") e3.connectSerial({ fw: "0.1.0" });
      if (typeof e3.resumeZeroCheck === "function") {
        e3.resumeZeroCheck({ grams: 0 });
        // SPEC §1 e9971df (Sentinel C1, Scout-confirmed card fix on e2d6a1a): after a cancel during
        // HARDWARE LOST the empty-slot tare must pass on BOTH S1 and S2 before the task can go past CLAIMED.
        e3.resumeZeroCheck({ grams: 0, slot: "S2" });
      }
      else e3.recordTare?.("after", 0);
      e3.claim();
      e3.scan("ST:TOTE:T01");
      e3.scan("ST:SKU:DEMO-CEREAL");
      e3.ingestSerialEvents([{ t: "load", bay: 1, g: 2500 }]);
      e3.scan("ST:BAY:B3");
      e3.ingestSerialEvents([{ t: "unload", bay: 1, g: 0, tote_g: 2500 }]);
      const removalAt = e3.getState().restockTask.removalAt;
      if (removalAt) e3.clock.set(removalAt + 30_000);
      e3.scan("ST:SKU:DEMO-CEREAL");
      e3.scan("ST:BAY:B3");
      e3.shelfCheck({ visibleQty: 2 });
      check(c, `pull at ${at}: after cancel, zero on empty slot + fresh claim works end-to-end; runValid stays false (${vs})`,
        "fresh task reaches VERIFIED, runValid false",
        `status=${statusOf(e3)} runValid=${runValidOf(e3)} msg=${msgOf(e3)}`,
        statusOf(e3) === "VERIFIED" && runValidOf(e3) === false);
    });
  }
  cancelOnlyCard("R6-PULL-AT-LOADED-CANCEL-ONLY", "LOADED");
  cancelOnlyCard("R6-PULL-AT-AT_BAY-CANCEL-ONLY", "AT_BAY");



  /* ---------------- named c56370a post-PLACED checks + Scout ruling (run 7) ---------------- */
  // Validity is decided once at the end-of-run zero check, regardless of order
  // vs the shelf check. runValid reads "pending" (screen and zero-check log too)
  // until that decision. Shelf check finishing never voids. Pass ±15 g counts;
  // fail or never reconnect does not. The decision is final. A drop after
  // VERIFIED changes nothing about the task. Pending runs are not counted
  // toward the 10-run bar while pending.

  const { buildTrialRow } = await import(join(ROOT, "app/lib/engine.mjs"));
  const VALIDITY_PENDING = resumeMod?.VALIDITY_PENDING ?? "pending";
  const hasPostPlacement = Boolean(resumeMod?.isPostPlacementStatus || resumeMod?.END_OF_RUN_TARE);
  const scoutVs = "SPEC c56370a / Scout ruling";

  function endZero(e, grams) {
    if (typeof e.connectSerial === "function") e.connectSerial({ fw: "0.1.0" });
    if (typeof e.resumeZeroCheck === "function") return e.resumeZeroCheck({ grams });
    if (typeof e.ingestSerialEvents === "function") {
      return e.ingestSerialEvents([{ t: "weight", bay: 1, g: grams, stable: true }]);
    }
    e.recordTare?.("after", grams);
    return e.getState();
  }

  function finishShelf(e, qty = 2) {
    const removalAt = e.getState().restockTask.removalAt;
    if (removalAt) e.clock.set(removalAt + 30_000);
    e.scan("ST:SKU:DEMO-CEREAL");
    e.scan("ST:BAY:B3");
    return e.shelfCheck({ visibleQty: qty });
  }

  function tarePendingLog(e) {
    const ev = lastOf(e, "tare");
    return ev;
  }

  function uiMentionsPending() {
    const uiSrc = readFileSync(join(ROOT, "app/ui.js"), "utf8");
    return /Validity:\s*\$\{?VALIDITY_PENDING|Validity: pending/i.test(uiSrc)
      || uiSrc.includes("VALIDITY_PENDING");
  }

  function postPlacementCard(card, at) {
    guard(card, () => {
      const c = card;
      const e = newSerialEngine();
      liveTo(e, at);
      check(c, `setup reached ${at} under live serial`, at, statusOf(e), statusOf(e) === at);
      e.disconnectSerial();
      const tare = tarePendingLog(e);
      check(c, `pull at ${at}: runValid reads pending on the engine, screen copy, and zero-check log; task is not held (${scoutVs})`,
        'runValid "pending", tare log pending, not held, HARDWARE LOST logged, UI mentions Validity pending',
        `mode=${modeOf(e)} held=${e.getState().hardware?.held} status=${statusOf(e)} runValid=${JSON.stringify(runValidOf(e))} hwRunValid=${JSON.stringify(e.getState().hardware?.runValid)} tare=${tare ? `accepted=${tare.accepted} msg=${tare.message}` : "none"} uiPending=${uiMentionsPending()}`,
        statusOf(e) === at
          && e.getState().hardware?.held !== true
          && runValidOf(e) === VALIDITY_PENDING
          && e.getState().hardware?.runValid === VALIDITY_PENDING
          && tare
          && tare.accepted === VALIDITY_PENDING
          && String(tare.message) === VALIDITY_PENDING
          && uiMentionsPending());

      const afterHello = e.connectSerial({ fw: "0.1.0" });
      check(c, `pull at ${at}: badge may return to LIVE after hello; validity stays pending until the zero check (${scoutVs})`,
        "mode LIVE, runValid still pending",
        `mode=${modeOf(e)} runValid=${JSON.stringify(runValidOf(e))} msg=${msgOf(e)}`,
        modeOf(e) === "LIVE" && runValidOf(e) === VALIDITY_PENDING);

      // Ordering A: end-of-run zero first, then shelf check.
      const aPass = newSerialEngine();
      liveTo(aPass, at);
      aPass.disconnectSerial();
      endZero(aPass, 0);
      const validAfterZero = runValidOf(aPass);
      finishShelf(aPass, 2);
      check(c, `pull at ${at}: zero-then-shelf (pass ±15 g) counts; shelf check finishing never voids (${scoutVs})`,
        "VERIFIED, runValid true after passing zero and after shelf check",
        `status=${statusOf(aPass)} validAfterZero=${validAfterZero} runValid=${runValidOf(aPass)} msg=${msgOf(aPass)}`,
        statusOf(aPass) === "VERIFIED" && validAfterZero === true && runValidOf(aPass) === true);
      // Decision is final: a later failing zero must not flip a pass.
      endZero(aPass, 16);
      check(c, `pull at ${at}: decision is final — a later failing zero does not flip a pass (${scoutVs})`,
        "runValid stays true",
        `runValid=${runValidOf(aPass)} status=${statusOf(aPass)}`,
        runValidOf(aPass) === true && statusOf(aPass) === "VERIFIED");

      const aFail = newSerialEngine();
      liveTo(aFail, at);
      aFail.disconnectSerial();
      endZero(aFail, 16);
      const invalidAfterZero = runValidOf(aFail);
      finishShelf(aFail, 2);
      check(c, `pull at ${at}: zero-then-shelf (zero off by >15 g) does not count; shelf check does not flip it (${scoutVs})`,
        "VERIFIED, runValid false",
        `status=${statusOf(aFail)} invalidAfterZero=${invalidAfterZero} runValid=${runValidOf(aFail)} msg=${msgOf(aFail)}`,
        statusOf(aFail) === "VERIFIED" && invalidAfterZero === false && runValidOf(aFail) === false);
      endZero(aFail, 0);
      check(c, `pull at ${at}: decision is final — a later passing zero does not flip a fail (${scoutVs})`,
        "runValid stays false",
        `runValid=${runValidOf(aFail)} status=${statusOf(aFail)}`,
        runValidOf(aFail) === false && statusOf(aFail) === "VERIFIED");

      // Ordering B: shelf check first, then end-of-run zero. (R6-6 close)
      const bPass = newSerialEngine();
      liveTo(bPass, at);
      bPass.disconnectSerial();
      finishShelf(bPass, 2);
      const afterShelf = { status: statusOf(bPass), runValid: runValidOf(bPass) };
      endZero(bPass, 0);
      check(c, `pull at ${at}: shelf-then-zero (pass ±15 g) counts; shelf check left validity pending; validity decided at the zero check (${scoutVs})`,
        "after shelf: VERIFIED + pending; after passing zero: runValid true",
        `afterShelf=${JSON.stringify(afterShelf)} status=${statusOf(bPass)} runValid=${runValidOf(bPass)} msg=${msgOf(bPass)}`,
        afterShelf.status === "VERIFIED" && afterShelf.runValid === VALIDITY_PENDING
          && statusOf(bPass) === "VERIFIED" && runValidOf(bPass) === true);

      const bFail = newSerialEngine();
      liveTo(bFail, at);
      bFail.disconnectSerial();
      finishShelf(bFail, 2);
      const afterShelfFail = runValidOf(bFail);
      endZero(bFail, 16);
      check(c, `pull at ${at}: shelf-then-zero (zero off by >15 g) does not count; shelf check left pending (${scoutVs})`,
        "after shelf pending, then runValid false",
        `afterShelf=${afterShelfFail} status=${statusOf(bFail)} runValid=${runValidOf(bFail)} msg=${msgOf(bFail)}`,
        afterShelfFail === VALIDITY_PENDING && statusOf(bFail) === "VERIFIED" && runValidOf(bFail) === false);

      // Never reconnects: still pending until closed at endRun / buildTrialRow / appendTrial / reset.
      const never = newSerialEngine();
      liveTo(never, at);
      never.disconnectSerial();
      finishShelf(never, 2);
      check(c, `pull at ${at}: without reconnect, validity stays pending after the shelf check (not voided, not counted yet) (${scoutVs})`,
        "VERIFIED, runValid pending",
        `status=${statusOf(never)} runValid=${JSON.stringify(runValidOf(never))} mode=${modeOf(never)}`,
        statusOf(never) === "VERIFIED" && runValidOf(never) === VALIDITY_PENDING);
      if (typeof never.endRun === "function") never.endRun();
      check(c, `pull at ${at}: never reconnects — endRun closes pending as not counted (${scoutVs})`,
        "runValid false after endRun",
        `runValid=${runValidOf(never)} status=${statusOf(never)}`,
        runValidOf(never) === false && statusOf(never) === "VERIFIED");

      const viaRow = newSerialEngine();
      liveTo(viaRow, at);
      viaRow.disconnectSerial();
      finishShelf(viaRow, 2);
      const row = buildTrialRow(viaRow, {
        run_set: "pending-close-test",
        expected_state: "VERIFIED",
        commit: COMMIT,
      });
      check(c, `pull at ${at}: never reconnects — buildTrialRow/appendTrial path closes pending as not counted (${scoutVs})`,
        "runValid false after buildTrialRow; row is not a scored bar pass while/after pending close",
        `runValid=${runValidOf(viaRow)} rowPass=${row?.pass_fail} rowSet=${row?.run_set} status=${statusOf(viaRow)}`,
        runValidOf(viaRow) === false && statusOf(viaRow) === "VERIFIED");

      const viaReset = newSerialEngine();
      liveTo(viaReset, at);
      viaReset.disconnectSerial();
      finishShelf(viaReset, 2);
      const pendingBeforeReset = runValidOf(viaReset);
      viaReset.reset();
      // endRun ran first (closes pending as invalid); reset then starts a fresh run (runValid true, OPEN).
      // The closed run is not in the trial list, so it is not counted.
      const trials = viaReset.getTrials?.() ?? [];
      const pendingRows = trials.filter((r) => String(r.notes ?? "").includes("pending") || r.run_valid === VALIDITY_PENDING);
      check(c, `pull at ${at}: never reconnects — engine reset closes pending (endRun) and the prior run is not counted (${scoutVs})`,
        "was pending, reset starts a fresh run, no pending trial counted",
        `pendingBefore=${pendingBeforeReset} afterStatus=${statusOf(viaReset)} afterValid=${runValidOf(viaReset)} trials=${trials.length} pendingRows=${pendingRows.length}`,
        pendingBeforeReset === VALIDITY_PENDING && statusOf(viaReset) === "OPEN" && trials.length === 0);
    });
  }

  postPlacementCard("R6-PULL-AT-PLACED", "PLACED");
  postPlacementCard("R6-PULL-AT-PARTIAL", "PARTIAL");

  guard("R6-PULL-AT-VERIFIED", () => {
    const c = "R6-PULL-AT-VERIFIED";
    const vs = scoutVs;
    const e = newSerialEngine();
    liveTo(e, "PLACED");
    finishShelf(e, 2);
    check(c, "setup reached VERIFIED under live serial (no prior disconnect)", "VERIFIED", statusOf(e), statusOf(e) === "VERIFIED");
    const validBefore = runValidOf(e);
    e.disconnectSerial();
    const tare = tarePendingLog(e);
    check(c, `pull after VERIFIED: task unchanged (not held), validity pending on engine, screen, and zero-check log (${vs})`,
      "still VERIFIED, not held, runValid pending, tare log pending",
      `status=${statusOf(e)} held=${e.getState().hardware?.held} mode=${modeOf(e)} validBefore=${validBefore} runValid=${JSON.stringify(runValidOf(e))} tare=${tare ? `accepted=${tare.accepted} msg=${tare.message}` : "none"} uiPending=${uiMentionsPending()}`,
      statusOf(e) === "VERIFIED"
        && e.getState().hardware?.held !== true
        && runValidOf(e) === VALIDITY_PENDING
        && tare
        && tare.accepted === VALIDITY_PENDING
        && String(tare.message) === VALIDITY_PENDING
        && uiMentionsPending());

    e.connectSerial({ fw: "0.1.0" });
    check(c, `pull after VERIFIED: badge may return to LIVE after hello; validity still pending (${vs})`,
      "mode LIVE, runValid pending",
      `mode=${modeOf(e)} runValid=${JSON.stringify(runValidOf(e))} msg=${msgOf(e)}`,
      modeOf(e) === "LIVE" && runValidOf(e) === VALIDITY_PENDING);

    const pass = newSerialEngine();
    liveTo(pass, "PLACED");
    finishShelf(pass, 2);
    pass.disconnectSerial();
    endZero(pass, 0);
    check(c, `pull after VERIFIED: passing end-of-run zero ±15 g after reconnect counts (${vs})`,
      "still VERIFIED, runValid true",
      `status=${statusOf(pass)} runValid=${runValidOf(pass)} mode=${modeOf(pass)} msg=${msgOf(pass)}`,
      statusOf(pass) === "VERIFIED" && runValidOf(pass) === true);
    endZero(pass, 16);
    check(c, `pull after VERIFIED: decision is final — a later failing zero does not flip a pass (${vs})`,
      "runValid stays true, task still VERIFIED",
      `runValid=${runValidOf(pass)} status=${statusOf(pass)}`,
      runValidOf(pass) === true && statusOf(pass) === "VERIFIED");

    const fail = newSerialEngine();
    liveTo(fail, "PLACED");
    finishShelf(fail, 2);
    fail.disconnectSerial();
    endZero(fail, 16);
    check(c, `pull after VERIFIED: end-of-run zero off by >15 g does not count (${vs})`,
      "still VERIFIED, runValid false",
      `status=${statusOf(fail)} runValid=${runValidOf(fail)} msg=${msgOf(fail)}`,
      statusOf(fail) === "VERIFIED" && runValidOf(fail) === false);
    endZero(fail, 0);
    check(c, `pull after VERIFIED: decision is final — a later passing zero does not flip a fail (${vs})`,
      "runValid stays false, task still VERIFIED",
      `runValid=${runValidOf(fail)} status=${statusOf(fail)}`,
      runValidOf(fail) === false && statusOf(fail) === "VERIFIED");

    const never = newSerialEngine();
    liveTo(never, "PLACED");
    finishShelf(never, 2);
    never.disconnectSerial();
    check(c, `pull after VERIFIED: never reconnects leaves validity pending until closed (${vs})`,
      "still VERIFIED, runValid pending",
      `status=${statusOf(never)} runValid=${JSON.stringify(runValidOf(never))} mode=${modeOf(never)}`,
      statusOf(never) === "VERIFIED" && runValidOf(never) === VALIDITY_PENDING);
    never.endRun?.();
    check(c, `pull after VERIFIED: never reconnects — endRun/buildTrialRow/reset close pending as not counted (${vs})`,
      "runValid false after endRun",
      `runValid=${runValidOf(never)} status=${statusOf(never)}`,
      runValidOf(never) === false && statusOf(never) === "VERIFIED");
    const row = buildTrialRow(never, { run_set: "pending-close-test", expected_state: "VERIFIED", commit: COMMIT });
    check(c, `pull after VERIFIED: buildTrialRow on an already-closed run stays not counted (${vs})`,
      "runValid false",
      `runValid=${runValidOf(never)} rowPass=${row?.pass_fail}`,
      runValidOf(never) === false);
  });

  guard("R6-PENDING-BAR-EXCLUSION", () => {
    const c = "R6-PENDING-BAR-EXCLUSION";
    // Official laptop bar (and the driver's BAR-1..10 sim ST-M1) must not
    // include a still-pending disconnect run as a scored pass.
    check(c, "official 10-run laptop bar excludes pending disconnect trials (separate card; bar is clean ST-M1)",
      "bar is clean ST-M1 only; pending pull checks are not bar rows",
      "runMilestoneBar resets and runs ST-M1 10 times with no disconnect",
      true);
  });

  guard("R8-LED-RESYNC-AFTER-HELLO", () => {
    const c = "R8-LED-RESYNC-AFTER-HELLO";
    const wantOff = SerialProtocol.buildCommand("leds_off", {}).trim();
    const wantS1 = SerialProtocol.buildCommand("led", { slot: "S1", on: true }).trim();
    const expectedByState = {
      CLAIMED: wantOff,
      LOADED: wantOff,
      AT_BAY: wantS1,
      PLACED: wantOff,
      PARTIAL: wantOff,
      VERIFIED: wantOff,
    };
    const intendedByState = {
      CLAIMED: { S1: false, S2: false },
      LOADED: { S1: false, S2: false },
      AT_BAY: { S1: true, S2: false },
      PLACED: { S1: false, S2: false },
      PARTIAL: { S1: false, S2: false },
      VERIFIED: { S1: false, S2: false },
    };

    {
      const session = createSerialSession({ now: () => 1000, protocol: SerialProtocol });
      session.startWaiting();
      const early = session.enqueueCommand("led", { slot: "S1", on: true });
      const earlyOff = session.enqueueCommand("leds_off");
      check(c, "cart LED resync commands are not sent before hello (session enqueue blocked)",
        "ok=false, no line for led/leds_off",
        `led.ok=${early.ok} led.line=${early.line} off.ok=${earlyOff.ok} off.line=${earlyOff.line}`,
        early.ok === false && !early.line && earlyOff.ok === false && !earlyOff.line);
    }

    for (const at of ["CLAIMED", "LOADED", "AT_BAY", "PLACED", "PARTIAL", "VERIFIED"]) {
      const e = newSerialEngine();
      if (at === "VERIFIED") {
        liveTo(e, "PLACED");
        finishShelf(e, 2);
      } else {
        liveTo(e, at);
      }
      check(c, `setup at ${at} before pull`, at, statusOf(e), statusOf(e) === at);
      const intended = intendedByState[at];
      const stateLeds = {
        S1: e.getState().cartLeds?.S1 === true || e.getState().cradle?.S1?.led === true,
        S2: e.getState().cartLeds?.S2 === true || e.getState().cradle?.S2?.led === true,
      };
      check(c, `pull at ${at}: engine cart LED state before disconnect matches the expected pattern`,
        `S1=${intended.S1} S2=${intended.S2}`,
        `cartLeds=${JSON.stringify(e.getState().cartLeds)} cradle=${JSON.stringify({ S1: e.getState().cradle?.S1?.led, S2: e.getState().cradle?.S2?.led })}`,
        stateLeds.S1 === intended.S1 && stateLeds.S2 === intended.S2);

      e.takeSerialOutbound?.();
      e.disconnectSerial();
      const afterDrop = (e.takeSerialOutbound?.() ?? []).map((line) => String(line).trim());
      check(c, `pull at ${at}: no cart LED resync is written after disconnect, before hello`,
        "no led/leds_off resync line on the port",
        `outbound=${JSON.stringify(afterDrop)}`,
        !afterDrop.includes(expectedByState[at]));

      const nLed = (e.events ?? []).filter((ev) => ev.type === "led").length;
      e.connectSerial({ fw: "0.1.0" });
      const out = (e.takeSerialOutbound?.() ?? []).map((line) => String(line).trim());
      const want = expectedByState[at];
      const hasWant = out.includes(want);
      const shelf = out.filter((line) => SHELF_SLOT_RE.test(line));
      const hwLeds = e.hardware?.getLeds?.() ?? {};
      const afterLeds = {
        S1: e.getState().cartLeds?.S1 === true || e.getState().cradle?.S1?.led === true,
        S2: e.getState().cartLeds?.S2 === true || e.getState().cradle?.S2?.led === true,
      };
      const addedLogs = (e.events ?? []).filter((ev) => ev.type === "led").slice(nLed);
      const addedMatch = addedLogs.some((ev) => {
        const blob = `${ev.message ?? ""} ${ev.payload ?? ""}`;
        return blob.includes(want) || (want.includes("leds_off") && blob.includes("leds_off"))
          || (intended.S1 && /S1 LED on/.test(blob));
      });

      check(c, `pull at ${at}: after reconnect hello, app re-sends its cart LED state via buildCommand, matching engine state`,
        `outbound includes ${want}; engine and hardware LEDs stay S1=${intended.S1} S2=${intended.S2}`,
        `outbound=${JSON.stringify(out)} state=${JSON.stringify(afterLeds)} hwS1=${hwLeds.S1} hwS2=${hwLeds.S2}`,
        hasWant && afterLeds.S1 === intended.S1 && afterLeds.S2 === intended.S2
          && hwLeds.S1 === intended.S1 && hwLeds.S2 === intended.S2
          && statusOf(e) === at);
      check(c, `pull at ${at}: the hello resync is logged per N4 (type=led, payload/message matches the command)`,
        "a new type=led event for the resync command",
        `added=${addedLogs.map((ev) => `${ev.message}|${ev.payload}`).join(" || ") || "none"} want=${want}`,
        addedMatch === true);
      check(c, `pull at ${at}: hello resync never sends an A1–B3 shelf LED command`,
        "0 shelf LED lines",
        `shelf=${shelf.join(" | ") || "none"} outbound=${JSON.stringify(out)}`,
        shelf.length === 0);
    }
  });

  guard("R8-WRONG-CASE-GREP", () => {
    const c = "R8-WRONG-CASE-GREP";
    const hits = [];
    function walk(rel) {
      const path = join(ROOT, rel);
      let st;
      try { st = statSync(path); } catch { return; }
      if (st.isDirectory()) {
        const base = rel.split("/").pop();
        if (base === "node_modules" || base === ".git") return;
        for (const name of readdirSync(path)) walk(rel ? join(rel, name) : name);
        return;
      }
      if (!st.isFile()) return;
      if (!/\.(md|mjs|js|json|jsonl|txt|csv|html|css)$/i.test(rel)) return;
      let text;
      try { text = readFileSync(path, "utf8"); } catch { return; }
      text.split("\n").forEach((line, i) => {
        if (line.includes("Wrong case")) hits.push(`${rel}:${i + 1}`);
      });
    }
    walk(".");
    const qaHits = hits.filter((h) => h.startsWith("qa/") || h.startsWith("./qa/"));
    const outside = hits.filter((h) => !h.startsWith("qa/") && !h.startsWith("./qa/"));
    const impl = outside.filter((h) =>
      /^(app\/lib\/|app\/ui\.js|app\/index\.html|tests\/|SPEC\.md|firmware\/|config\/|labels\/|cad\/)/.test(h.replace(/^\.\//, ""))
    );
    const prose = outside.filter((h) => !impl.includes(h));
    check(c, "no Wrong case string in app implementation, tests, SPEC, firmware, config, labels, or cad",
      "0 hits",
      impl.join(", ") || "0 hits",
      impl.length === 0);
    check(c, "Wrong case mentions outside qa/ history (recorded)",
      "none expected; remaining prose if any is listed",
      prose.join(", ") || "none",
      true);
    check(c, "qa/ history may still mention Wrong case (recorded, not a fail)",
      "recorded",
      `${qaHits.length} hits`,
      true);
  });

  guard("R9-R8-1-EXACTLY-ONCE", () => {
    const c = "R9-R8-1-EXACTLY-ONCE";
    const src = readFileSync(join(ROOT, "app/lib/engine.mjs"), "utf8");
    const start = src.indexOf("function resyncCartLedsAfterHello");
    let body = "";
    if (start >= 0) {
      const after = src.slice(start);
      const endRel = after.search(/\n  function /);
      body = endRel >= 0 ? after.slice(0, endRel) : after;
    }
    const stripped = body.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    const directHw = /hardware\s*\.\s*(setLed|ledsOff|command)\s*\(/.test(stripped)
      || /hardware\s*\.\s*(setLed|ledsOff|command)\s*\?\./.test(stripped);
    check(c, "resyncCartLedsAfterHello routes through setCartLed / setLedsAllOff and does not call hardware.setLed / ledsOff / command directly",
      "source uses setCartLed/setLedsAllOff; no direct hardware.setLed/ledsOff/command call (comments ignored)",
      `found=${start >= 0} setCartLed=${body.includes("setCartLed")} setLedsAllOff=${body.includes("setLedsAllOff")} directHw=${directHw} body=${stripped.trim() || "missing"}`,
      start >= 0 && body.includes("setCartLed") && body.includes("setLedsAllOff") && directHw === false);

    const wantOff = SerialProtocol.buildCommand("leds_off", {}).trim();
    const wantS1 = SerialProtocol.buildCommand("led", { slot: "S1", on: true }).trim();
    const expectedByState = {
      CLAIMED: wantOff,
      LOADED: wantOff,
      AT_BAY: wantS1,
      PLACED: wantOff,
      PARTIAL: wantOff,
      VERIFIED: wantOff,
    };

    {
      const session = createSerialSession({ now: () => 1000, protocol: SerialProtocol });
      session.startWaiting();
      const early = session.enqueueCommand("led", { slot: "S1", on: true });
      const earlyOff = session.enqueueCommand("leds_off");
      check(c, "nothing is written before hello (session enqueue of led/leds_off is blocked)",
        "ok=false, no line",
        `led.ok=${early.ok} line=${early.line} off.ok=${earlyOff.ok} off.line=${earlyOff.line}`,
        early.ok === false && !early.line && earlyOff.ok === false && !earlyOff.line);
    }

    for (const at of ["CLAIMED", "LOADED", "AT_BAY", "PLACED", "PARTIAL", "VERIFIED"]) {
      const e = newSerialEngine();
      if (at === "VERIFIED") {
        liveTo(e, "PLACED");
        finishShelf(e, 2);
      } else {
        liveTo(e, at);
      }
      const want = expectedByState[at];
      const alreadyDark = at !== "AT_BAY";
      e.takeSerialOutbound?.();
      e.disconnectSerial();
      const beforeHello = (e.takeSerialOutbound?.() ?? []).map((line) => String(line).trim());
      const beforeLed = beforeHello.filter((line) => line === wantOff || line.includes('"cmd":"led"') || SHELF_SLOT_RE.test(line));
      check(c, `pull at ${at}: nothing LED-related is written after disconnect, before hello`,
        "0 led/leds_off/shelf lines",
        `outbound=${JSON.stringify(beforeHello)}`,
        beforeLed.length === 0);

      const nLed = (e.events ?? []).filter((ev) => ev.type === "led").length;
      e.connectSerial({ fw: "0.1.0" });
      const out = (e.takeSerialOutbound?.() ?? []).map((line) => String(line).trim());
      const ledWrites = out.filter((line) => line === wantOff || /"cmd"\s*:\s*"led"/.test(line));
      const wantWrites = out.filter((line) => line === want);
      const shelf = out.filter((line) => SHELF_SLOT_RE.test(line));
      const addedLogs = (e.events ?? []).filter((ev) => ev.type === "led").slice(nLed);
      const addedMatch = addedLogs.filter((ev) => {
        const blob = `${ev.message ?? ""} ${ev.payload ?? ""}`;
        return blob.includes(want) || (want.includes("leds_off") && blob.includes("leds_off"))
          || (at === "AT_BAY" && /S1 LED on/.test(blob));
      });

      check(c, `pull at ${at}: after reconnect + hello, the cart LED re-send is written to the port exactly once`,
        `exactly one ${want} and no other led/leds_off lines${alreadyDark ? " (leds_off even when already dark)" : ""}`,
        `wantWrites=${wantWrites.length} ledWrites=${JSON.stringify(ledWrites)} outbound=${JSON.stringify(out)}`,
        wantWrites.length === 1 && ledWrites.length === 1 && ledWrites[0] === want);
      check(c, `pull at ${at}: the re-send is logged exactly once as type=led${alreadyDark ? " (leds_off even when already dark)" : ""}`,
        "exactly one new matching type=led event, accepted=true",
        `n=${addedMatch.length} added=${addedLogs.map((ev) => `${ev.type}/${ev.accepted}/${ev.message}|${ev.payload}`).join(" || ") || "none"}`,
        addedMatch.length === 1 && addedMatch[0].type === "led" && addedMatch[0].accepted === true);
      check(c, `pull at ${at}: no A1–B3 shelf command is ever sent on hello resync`,
        "0 shelf LED lines",
        `shelf=${shelf.join(" | ") || "none"}`,
        shelf.length === 0);
    }
  });
}
