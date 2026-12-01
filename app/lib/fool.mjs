import { createEngine } from "./engine.mjs";
import { createClock } from "./clock.mjs";
import { SwitchableCradle } from "./hardware.mjs";

function fresh(options = {}) {
  const clock = createClock();
  clock.freeze(1_700_000_000_000);
  return createEngine({
    clock,
    rules: options.rules,
    seed: options.seed,
    hardware: options.hardware,
  });
}

function pack(engine, id, title, plain) {
  const state = engine.getState();
  const task = state.restockTask;
  const lifted = state.events.some((event) => event.type === "removed" && event.accepted === true);
  return {
    id,
    title,
    plain,
    scanOnlyCloses: true,
    status: task.status,
    message: state.message || (lifted ? "" : "The scale never accepted a lift"),
    caught: task.status !== "VERIFIED",
  };
}

function wrongTote(options) {
  const engine = fresh(options);
  engine.claim();
  engine.scan("ST:TOTE:T02");
  return pack(
    engine,
    "wrong-tote",
    "Wrong tote",
    "Someone scans tote T02. The task asked for T01.",
  );
}

function lookalike(options) {
  const engine = fresh(options);
  engine.claim();
  engine.scan("ST:TOTE:T01");
  engine.scan("ST:SKU:DEMO-LOOKALIKE");
  return pack(
    engine,
    "lookalike",
    "Lookalike item",
    "The tote is right. The product code is the lookalike, not the cereal.",
  );
}

function halfLift(options) {
  const engine = fresh(options);
  engine.claim();
  engine.scan("ST:TOTE:T01");
  engine.scan("ST:SKU:DEMO-CEREAL");
  engine.placeTote("S1", "T01");
  engine.scan("ST:BAY:B3");
  engine.simulateRemoval("S1", { dropFraction: 0.59 });
  return pack(
    engine,
    "half-lift",
    "Half-empty lift",
    "The scale only loses 59% of the tote. The rule wants at least 60%.",
  );
}

function unplugged(options = {}) {
  const clock = createClock();
  clock.freeze(1_700_000_000_000);
  const engine = createEngine({
    clock,
    rules: options.rules,
    seed: options.seed,
    hardware: new SwitchableCradle(),
  });
  engine.connectSerial();
  engine.claim();
  engine.scan("ST:TOTE:T01");
  engine.scan("ST:SKU:DEMO-CEREAL");
  engine.ingestSerialEvents([{ t: "load", bay: 1, g: 2500 }]);
  engine.scan("ST:BAY:B3");
  engine.disconnectSerial({ reason: "cable" });
  engine.ingestSerialEvents([{ t: "unload", bay: 1, g: 0, tote_g: 2500 }]);
  return pack(
    engine,
    "unplugged",
    "Unplugged cable",
    "The cart answers, then the cable drops before the lift. The lift line is ignored.",
  );
}

function wrongBay(options) {
  const engine = fresh(options);
  engine.claim();
  engine.scan("ST:TOTE:T01");
  engine.scan("ST:SKU:DEMO-CEREAL");
  engine.placeTote("S1", "T01");
  engine.scan("ST:BAY:A2");
  return pack(
    engine,
    "wrong-bay",
    "Wrong bay",
    "The cereal is scanned at A2. The map says this product belongs at B3.",
  );
}

const TRICKS = [wrongTote, lookalike, halfLift, unplugged, wrongBay];

export function runFoolGame(options = {}) {
  const tricks = TRICKS.map((play) => play(options));
  const caught = tricks.filter((trick) => trick.caught).length;
  return {
    kind: "SIMULATED",
    caught,
    attempts: tricks.length,
    tricks,
    note: "Each trick is a fresh rules-engine run. Scan-only is the policy that would close on the scan alone. Caught means that run did not reach VERIFIED.",
  };
}
