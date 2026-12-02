import seed from "../../data/seed/seed.json" with { type: "json" };
import rules from "../../config/rules.json" with { type: "json" };
import { createEngine } from "../../app/lib/engine.mjs";
import { createClock } from "../../app/lib/clock.mjs";
import { APPROACH, BAYS, BLOCKER, DOCK, plan } from "./map.js";
import { capture, shelfEvidence, SKU } from "./vision.js";

export const SCENARIOS = {
  routine: "Standard restock",
  pitch: "Pitch proof · A2 to B3",
  detour: "Blocked aisle",
  wrong: "Wrong bay label",
  occluded: "Occluded shelf label",
  partial: "Short shipment",
};
export const EXPECTED = { routine: "VERIFIED", detour: "VERIFIED", wrong: "LOADED", occluded: "PLACED", partial: "PARTIAL" };
const skuLabel = "ST:SKU:" + SKU;
const choose = ["routine", "detour", "wrong", "occluded", "partial"];

export function createMission({ scenario = "routine", startedAt = Date.now() } = {}) {
  if (!Object.hasOwn(SCENARIOS, scenario)) throw new Error("Unknown scenario");
  const clock = createClock();
  clock.freeze(startedAt);
  const engine = createEngine({ seed, rules, clock });
  const state = {
    scenario, phase: "Briefing", position: DOCK, from: DOCK, to: DOCK, heading: Math.PI,
    elapsed: 0, duration: 0, travelled: 0, replans: 0, trail: [DOCK],
    route: [], obstacle: null, frame: null, log: [], done: false, stock: 0, carry: false,
    confirmation: null, cancelled: false, tote: "staged", cargoQty: scenario === "partial" ? 1 : 2, observation: "Waiting for a camera frame.", engine: engine.getState(),
  };
  let action;
  let remaining = 0;

  const observed = () => { state.engine = engine.getState(); };
  const note = (text, tone = "") => {
    state.log.unshift({ at: state.elapsed, text, tone });
    state.log.length = Math.min(state.log.length, 18);
  };
  const wait = (phase, ms, run) => {
    state.phase = phase;
    state.duration = remaining = ms;
    action = run;
  };
  const still = (heading) => { state.heading = heading; };
  const finish = (text) => {
    state.done = true;
    state.duration = 0;
    state.phase = state.engine.restockTask.status === "VERIFIED" ? "Verified" : "Review needed";
    note(text, state.phase === "Verified" ? "good" : "warn");
  };
  const scan = (labels, options) => {
    state.frame = capture(labels, options);
    state.observation = state.frame.detections.map(hit => hit.value).join(" · ") || "No QR decoded.";
    return state.frame.detections;
  };

  function across(goal, phase, callback) {
    const route = plan(state.position, goal, state.obstacle ? [state.obstacle] : []);
    if (!route) return finish("No safe route available. Cart stopped.");
    route.shift();
    state.route = route.slice();
    function next() {
      const target = route.shift();
      if (!target) {
        state.route = [];
        return callback();
      }
      state.from = state.position;
      state.to = target;
      state.heading = Math.atan2(target[0] - state.from[0], target[1] - state.from[1]);
      wait(phase, 700, () => {
        state.travelled++;
        state.position = target;
        state.trail.push(target);
        state.route = route.slice();
        next();
      });
    }
    next();
  }

  function atBay() {
    still(Math.PI);
    wait("Scan shelf bay", 1450, () => {
      const bay = scenario === "wrong" ? "A2" : "B3";
      const [hit] = scan(["ST:BAY:" + bay]);
      if (hit) engine.scan(hit.value, { source: "sim" });
      observed();
      if (state.engine.restockTask.status !== "AT_BAY") {
        finish(`Expected B3, camera read ${bay}. Handoff blocked.`);
        return;
      }
      note("B3 identity matched. S1 indicator on.", "good");
      wait("Simulate tote lift", 1600, () => {
        engine.simulateRemoval("S1", { dropFraction: 1, intervalMs: 0 });
        observed();
        if (state.engine.restockTask.status !== "PLACED") return finish("The weight drop did not register.");
        state.tote = "lifted";
        note("S1 load dropped. Shelf evidence still required.", "good");
        wait("Simulate shelf handoff", 1950, () => {
          state.stock = state.cargoQty;
          state.carry = false;
          state.tote = "on shelf";
          wait("Read fresh shelf frame", 1800, () => {
            scan(["ST:BAY:B3", ...Array(state.stock).fill(skuLabel)], { occluded: scenario === "occluded" });
            const evidence = shelfEvidence(state.frame, engine.now());
            if (scenario !== "pitch") return recordShelfCheck(evidence);
            const removalAt = state.engine.restockTask.removalAt;
            const deadline = removalAt + rules.r6MaxAfterRemovalMs;
            state.confirmation = { evidence, deadline, remainingMs: deadline - engine.now() };
            note("Fresh codes read at B3. Waiting for an associate to confirm the visible count.");
            wait("Confirm shelf count at B3", deadline - engine.now() + 1, () => {
              state.confirmation = null;
              finish("The two-minute shelf confirmation window expired. Restock remains placed.");
            });
          });
        });
      });
    });
  }

  function recordShelfCheck(evidence) {
    engine.shelfCheck(evidence);
    observed();
    if (state.engine.restockTask.status === "VERIFIED") {
      note(scenario === "pitch" ? "Associate confirmed two cases at B3. Restock verified." : "Fresh image confirmed B3 and both cereal cases.", "good");
      across(DOCK, "Return to dock", () => finish("Docked. Restock verified."));
    } else {
      finish(state.engine.restockTask.status === "PARTIAL" ? "One confirmed case. Restock remains partial." :
        scenario === "occluded" ? "Bay label unreadable. Verification held." : "The confirmed count did not meet the restock target.");
    }
  }

  function checkOldBay() {
    across(BAYS.A2, "Approach the old A2 bay", () => {
      still(Math.PI);
      wait("Reject the stale A2 bay", 1600, () => {
        const [hit] = scan(["ST:BAY:A2"]);
        if (hit) engine.scan(hit.value, { source: "sim" });
        observed();
        if (state.engine.message !== "Wrong bay" || state.engine.restockTask.status !== "LOADED" || state.engine.cartLeds.S1) {
          return finish("The wrong bay did not produce the expected hold.");
        }
        note("A2 refused. The task is still loaded and the cart LED is off.", "warn");
        across(BAYS.B3, "Navigate to the current B3 bay", atBay);
      });
    });
  }

  function load() {
    wait("Scan staging labels", 1400, () => {
      const hits = scan(["ST:TOTE:T01", skuLabel]);
      for (const hit of hits) engine.scan(hit.value, { source: "sim" });
      observed();
      wait("Weigh loaded tote", 1300, () => {
        engine.placeTote("S1", "T01");
        observed();
        if (state.engine.restockTask.status !== "LOADED") return finish("Staging evidence did not establish a valid load.");
        state.carry = true;
        state.tote = "on cart";
        note(`T01 and cereal QR matched. ${state.cargoQty === 1 ? "One case" : "Two cases"} aboard.`);
        if (scenario === "detour") {
          across(APPROACH, "Navigate to B3", () => {
            state.obstacle = BLOCKER;
            wait("Yield to obstacle", 1500, () => {
              state.replans++;
              note("Aisle blocked. A* found a route via the cross aisle.", "warn");
              across(BAYS.B3, "Follow detour", atBay);
            });
          });
        } else if (scenario === "pitch") {
          checkOldBay();
        } else {
          across(BAYS.B3, "Navigate to B3", atBay);
        }
      });
    });
  }

  wait("Resolve shelf location", 1250, () => {
    const { currentBay, staleEndcapFrom } = state.engine.locate;
    if (currentBay !== "B3") return finish("No trusted destination. Cart stayed at staging.");
    note(`Map revision ${state.engine.mapRev} points to ${currentBay}. ${staleEndcapFrom} sighting is stale.`);
    engine.claim();
    observed();
    if (scenario !== "pitch") return load();
    wait("Reject wrong tote T02", 1750, () => {
      const [hit] = scan(["ST:TOTE:T02"]);
      if (hit) engine.scan(hit.value, { source: "sim" });
      observed();
      if (state.engine.message !== "Wrong tote" || state.engine.restockTask.status !== "CLAIMED") {
        return finish("The wrong tote did not produce the expected hold.");
      }
      note("T02 refused. The task stays claimed until T01 and the case match.", "warn");
      load();
    });
  });

  return {
    state,
    cancel() {
      if (state.done) return false;
      if (state.engine.restockTask.status !== "VERIFIED") {
        engine.cancelTask();
        observed();
      }
      state.confirmation = null;
      state.route = [];
      state.done = state.cancelled = true;
      const fraction = state.duration ? 1 - remaining / state.duration : 1;
      state.from = state.to = state.position = state.from.map((value, index) => value + (state.to[index] - value) * fraction);
      state.duration = remaining = 0;
      state.phase = "Cancelled";
      note("Pitch run cancelled. Shelf confirmation is closed.", "warn");
      return true;
    },
    confirmShelfCount(count) {
      const pending = state.confirmation;
      if (!pending || engine.now() > pending.deadline || !Number.isInteger(count) || count < 0 || count > pending.evidence.visibleQty) return false;
      state.confirmation = null;
      recordShelfCheck({ ...pending.evidence, visibleQty: count, source: "operator" });
      return true;
    },
    advance(ms) {
      while (!state.done && ms >= remaining) {
        ms -= remaining;
        state.elapsed += remaining;
        clock.advance(remaining);
        state.from = state.to = state.position;
        action();
      }
      if (!state.done) {
        remaining -= ms;
        state.elapsed += ms;
        clock.advance(ms);
      }
      if (state.confirmation) state.confirmation.remainingMs = Math.max(0, state.confirmation.deadline - engine.now());
      return state;
    },
    get fraction() { return state.duration ? 1 - remaining / state.duration : 1; },
  };
}

export function scenarioAt(index) {
  return choose[index % choose.length];
}
