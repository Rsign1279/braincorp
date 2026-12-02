let requested = false;
let latest = null;
let id = 0;
let controller;

export function requestPitchRun() {
  requested = true;
  latest = null;
}

export function takePitchRun() {
  const pending = requested;
  requested = false;
  return pending;
}

export function beginPitchRun() {
  id++;
}

export function registerPitchController(control) {
  controller = control;
}

export function controlPitchRun(action) {
  return controller?.(action) ?? false;
}

export function reportPitchRun(state) {
  const { events, restockTask } = state.engine;
  latest = {
    id,
    phase: state.phase,
    status: state.cancelled ? "CANCELLED" : restockTask.status,
    done: state.done,
    rejections: events.filter(event => event.accepted === false && ["Wrong tote", "Wrong bay"].includes(event.message)).map(event => event.message),
    confirmed: events.some(event => event.type === "shelf-check" && event.accepted === true),
  };
}

export function getPitchRun() {
  return latest;
}
