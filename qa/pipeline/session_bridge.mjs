/**
 * QA bridge (SIMULATED browser): feeds raw serial bytes captured from the
 * pty into the app's real Web Serial pipeline exactly like
 * app/lib/web-serial.mjs readLoop + app/ui.js hooks do:
 *   TextDecoder(stream) -> createSerialSession().pushChunk -> engine.
 * Read-only use of app code; nothing in app/ is modified.
 *
 * stdin: one JSON op per line. stdout: one JSON reply per op.
 *   {op:"start"}                         session.startWaiting()
 *   {op:"chunk", b64}                    bytes from the "ESP32"
 *   {op:"tick"}                          session.tick() (hello timeout)
 *   {op:"disconnect"}                    cable pull seen by the browser
 *   {op:"engine", call, args}            engine.claim / scan / cancelTask ...
 *   {op:"state"}
 * Each reply carries pending command lines the page would write to the port.
 */
import { createInterface } from "node:readline";
import { readFileSync } from "node:fs";
import { createSerialSession, SERIAL_DISCONNECTED, HELLO_TIMEOUT_MESSAGE } from "../../app/lib/serial-session.mjs";
import { SerialProtocol } from "../../firmware/host/serialProtocol.mjs";
import { createEngine } from "../../app/lib/engine.mjs";
import { createClock } from "../../app/lib/clock.mjs";
import { SwitchableCradle } from "../../app/lib/hardware.mjs";

class Bridge {
  static rules = JSON.parse(readFileSync(new URL("../../config/rules.json", import.meta.url), "utf8"));
  static session = createSerialSession({ protocol: SerialProtocol });
  static engine = createEngine({ clock: createClock(), rules: { ...Bridge.rules }, hardware: new SwitchableCradle() });
  static decoder = new TextDecoder();
  static counts = { lines: 0, rejected: 0, events: 0, hellos: 0, eventsBeforeHello: 0 };
  static log = [];

  static summary(extra = {}) {
    const st = Bridge.engine.getState();
    return {
      session: Bridge.session.getState(),
      task: st.restockTask?.status ?? null,
      hardware: st.hardware ?? null,
      message: st.message ?? "",
      runValid: Bridge.engine.getRunMeta?.().runValid,
      leds: st.cradle ? Object.fromEntries(Object.entries(st.cradle).map(([k, v]) => [k, v.led ?? null])) : null,
      counts: { ...Bridge.counts, framerRest: Bridge.session.framer.rest().length },
      pending: Bridge.engine.takeSerialOutbound(),
      ...extra,
    };
  }

  static chunk(b64) {
    const bytes = Buffer.from(b64, "base64");
    const text = Bridge.decoder.decode(new Uint8Array(bytes), { stream: true });
    const results = Bridge.session.pushChunk(text);
    const out = [];
    for (const r of results) {
      Bridge.counts.lines++;
      if (!r.ok) {
        Bridge.counts.rejected++;
        continue;
      }
      if (r.hello) {
        Bridge.counts.hellos++;
        Bridge.engine.connectSerial({ fw: r.fw ?? r.event?.fw });
      } else if (r.event) {
        Bridge.counts.events++;
        if (Bridge.session.getState().status !== "live") Bridge.counts.eventsBeforeHello++;
        // app/ui.js onEvent forwards every parsed event (it only skips hello).
        Bridge.engine.ingestSerialEvents([r.event]);
      }
      out.push(r.event ?? null);
    }
    return Bridge.summary({ events: out.filter(Boolean) });
  }

  static handle(op) {
    switch (op.op) {
      case "start":
        Bridge.decoder = new TextDecoder();
        Bridge.session.startWaiting();
        return Bridge.summary();
      case "chunk":
        return Bridge.chunk(op.b64);
      case "tick":
        return Bridge.summary({ tick: Bridge.session.tick(), timeoutMessage: HELLO_TIMEOUT_MESSAGE });
      case "disconnect": {
        const wasLive = Bridge.session.getState().status === "live";
        Bridge.session.disconnect(SERIAL_DISCONNECTED);
        if (wasLive) Bridge.engine.disconnectSerial({ reason: SERIAL_DISCONNECTED });
        return Bridge.summary();
      }
      case "engine": {
        const r = Bridge.engine[op.call](...(op.args ?? []));
        return Bridge.summary({ result: r?.restockTask?.status ?? null });
      }
      case "state":
        return Bridge.summary({ events: Bridge.engine.getState().events.slice(-12) });
      default:
        return { error: `unknown op ${op.op}` };
    }
  }
}

const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  let reply;
  try {
    reply = Bridge.handle(JSON.parse(line));
  } catch (err) {
    reply = { error: String(err?.stack ?? err) };
  }
  process.stdout.write(`${JSON.stringify(reply)}\n`);
});
