/**
 * Resume-after-reconnect policy (SPEC 139cec8).
 *
 * Isolated so it can be switched if Scout adopts Pulse's proposed rule:
 * if the cable drops while a tote is still loaded (LOADED / AT_BAY), the
 * task can only be cancelled (stocker removes the tote, zero check on an
 * empty slot, task restarts from CLAIMED); reconnect may resume only a
 * task with no tote loaded (CLAIMED). Scout has not ruled on that yet.
 *
 * Current rule (SPEC 139cec8): once a task has used LIVE hardware,
 * simulated weight events can never satisfy R5. On disconnect the app
 * shows HARDWARE LOST, holds the task, and the run is invalid for
 * scoring. The task resumes only after reconnect + `hello` + a passing
 * tare / zero check (±15 g), or is cancelled.
 */
export const HARDWARE_LOST = "HARDWARE LOST";
export const SIM_WEIGHT_REJECTED = "simulated weight events can never satisfy R5";
export const MODE_SWITCH_MID_RUN =
  "SIMULATED mode is chosen per run before it starts, never switched to mid-run";

export function evaluateResumeAfterReconnect({ hello, zeroCheck } = {}) {
  // Pulse's LOADED/AT_BAY-only-cancel check would land here (status / occupancy).
  if (!hello) {
    return { ok: false, resume: false, message: HARDWARE_LOST };
  }
  if (!zeroCheck || zeroCheck.accepted !== true) {
    return {
      ok: false,
      resume: false,
      message: zeroCheck?.message || HARDWARE_LOST,
    };
  }
  return { ok: true, resume: true, message: "" };
}
