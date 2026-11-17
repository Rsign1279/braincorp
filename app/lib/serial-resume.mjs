/**
 * Resume-after-reconnect policy (SPEC c5955cf; Pulse's rule).
 *
 * Once a task has used LIVE hardware, simulated weight events can never
 * satisfy R5. On disconnect the app shows HARDWARE LOST, holds the task,
 * and the run is invalid for scoring.
 *
 * A reconnect resets the ESP32 and it forgets any loaded tote, so:
 * - If the disconnect happened at CLAIMED (no tote on a slot), the task
 *   may resume after reconnect + `hello` + a passing tare check (±15 g).
 * - If it happened at LOADED or AT_BAY (tote on a slot), the only allowed
 *   action is cancel — the stocker removes the tote, the tare check runs
 *   on empty slots after reconnect, and the task restarts from CLAIMED.
 */
export const HARDWARE_LOST = "HARDWARE LOST";
export const SIM_WEIGHT_REJECTED = "simulated weight events can never satisfy R5";
export const MODE_SWITCH_MID_RUN =
  "SIMULATED mode is chosen per run before it starts, never switched to mid-run";
export const CANCEL_ONLY = "the only allowed action is cancel";

export function toteOnASlot(occupancy) {
  if (occupancy == null || occupancy === false) return false;
  if (typeof occupancy === "object") return Object.values(occupancy).some(Boolean);
  return true;
}

export function evaluateResumeAfterReconnect({ hello, zeroCheck, status, occupancy } = {}) {
  if (status === "LOADED" || status === "AT_BAY" || toteOnASlot(occupancy)) {
    return { ok: false, resume: false, cancelOnly: true, message: CANCEL_ONLY };
  }
  if (status !== "CLAIMED") {
    return { ok: false, resume: false, cancelOnly: false, message: HARDWARE_LOST };
  }
  if (!hello) {
    return { ok: false, resume: false, cancelOnly: false, message: HARDWARE_LOST };
  }
  if (!zeroCheck || zeroCheck.accepted !== true) {
    return {
      ok: false,
      resume: false,
      cancelOnly: false,
      message: zeroCheck?.message || HARDWARE_LOST,
    };
  }
  return { ok: true, resume: true, cancelOnly: false, message: "" };
}

export function hardwareLostMessage(decision) {
  if (decision?.cancelOnly) return `${HARDWARE_LOST} — ${CANCEL_ONLY}`;
  return decision?.message || HARDWARE_LOST;
}
