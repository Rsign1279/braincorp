/**
 * Resume-after-reconnect and post-placement disconnect policy
 * (SPEC c5955cf, c56370a).
 *
 * Once a task has used LIVE hardware, simulated weight events can never
 * satisfy R5. On disconnect the app logs it and shows HARDWARE LOST.
 *
 * A reconnect resets the ESP32 and it forgets any loaded tote, so:
 * - If the disconnect happened at CLAIMED (no tote on a slot), the task
 *   is held and may resume after reconnect + `hello` + a passing tare
 *   check (±15 g). The run is invalid for scoring.
 * - If it happened at LOADED or AT_BAY (tote on a slot), the only allowed
 *   action is cancel — the stocker removes the tote, the tare check runs
 *   on empty slots after reconnect, and the task restarts from CLAIMED.
 *   The run is invalid for scoring.
 * - At PLACED, PARTIAL, or after VERIFIED the cart has already done its
 *   job (removal recorded under R5), so a disconnect does not hold the
 *   task: the shelf check (R6–R8, QR + person) may finish normally.
 *   Validity is pending until it is decided once at the end-of-run tare
 *   check (±15 g after reconnect + hello). Pass → valid; fail or never
 *   reconnect (run ended via endRun / trial record / reset) → invalid.
 *   The shelf check finishing does not mark the run invalid (c56370a).
 */
export const HARDWARE_LOST = "HARDWARE LOST";
export const SIM_WEIGHT_REJECTED = "simulated weight events can never satisfy R5";
export const MODE_SWITCH_MID_RUN =
  "SIMULATED mode is chosen per run before it starts, never switched to mid-run";
export const CANCEL_ONLY = "the only allowed action is cancel";
export const END_OF_RUN_TARE =
  "the run stays valid only if the end-of-run tare check passes after reconnect";
export const VALIDITY_PENDING = "pending";

export function toteOnASlot(occupancy) {
  if (occupancy == null || occupancy === false) return false;
  if (typeof occupancy === "object") return Object.values(occupancy).some(Boolean);
  return true;
}

export function isPostPlacementStatus(status) {
  return status === "PLACED" || status === "PARTIAL" || status === "VERIFIED";
}

export function evaluateResumeAfterReconnect({ hello, zeroCheck, status, occupancy } = {}) {
  if (isPostPlacementStatus(status)) {
    const base = { hold: false, cancelOnly: false, endOfRunZero: true, invalidateOnDisconnect: false };
    if (!hello || zeroCheck == null) {
      return { ...base, ok: false, resume: false, runValid: "pending", message: HARDWARE_LOST };
    }
    if (zeroCheck.accepted !== true) {
      return {
        ...base,
        ok: false,
        resume: false,
        runValid: false,
        message: zeroCheck?.message || HARDWARE_LOST,
      };
    }
    return { ...base, ok: true, resume: false, runValid: true, message: "" };
  }
  if (status === "LOADED" || status === "AT_BAY" || toteOnASlot(occupancy)) {
    return {
      ok: false,
      resume: false,
      hold: true,
      cancelOnly: true,
      endOfRunZero: false,
      invalidateOnDisconnect: true,
      message: CANCEL_ONLY,
    };
  }
  if (status !== "CLAIMED") {
    return {
      ok: false,
      resume: false,
      hold: true,
      cancelOnly: false,
      endOfRunZero: false,
      invalidateOnDisconnect: true,
      message: HARDWARE_LOST,
    };
  }
  if (!hello) {
    return {
      ok: false,
      resume: false,
      hold: true,
      cancelOnly: false,
      endOfRunZero: false,
      invalidateOnDisconnect: true,
      message: HARDWARE_LOST,
    };
  }
  if (!zeroCheck || zeroCheck.accepted !== true) {
    return {
      ok: false,
      resume: false,
      hold: true,
      cancelOnly: false,
      endOfRunZero: false,
      invalidateOnDisconnect: true,
      message: zeroCheck?.message || HARDWARE_LOST,
    };
  }
  return {
    ok: true,
    resume: true,
    hold: false,
    cancelOnly: false,
    endOfRunZero: false,
    invalidateOnDisconnect: true,
    message: "",
  };
}

export function hardwareLostMessage(decision) {
  if (decision?.cancelOnly) return `${HARDWARE_LOST} — ${CANCEL_ONLY}`;
  return decision?.message || HARDWARE_LOST;
}
