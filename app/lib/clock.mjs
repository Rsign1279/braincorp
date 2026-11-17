/** Injectable clock so boundary tests can freeze and advance time. */
export function createClock(start = Date.now()) {
  let t = start;
  let mode = "live"; // live | frozen
  return {
    now() {
      return mode === "live" ? Date.now() : t;
    },
    freeze(at = Date.now()) {
      t = at;
      mode = "frozen";
      return t;
    },
    set(at) {
      t = at;
      mode = "frozen";
      return t;
    },
    advance(ms) {
      if (mode === "live") {
        t = Date.now() + ms;
        mode = "frozen";
      } else {
        t += ms;
      }
      return t;
    },
    live() {
      mode = "live";
    },
    isFrozen() {
      return mode === "frozen";
    },
  };
}
