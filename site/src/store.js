import seed from "../../data/seed/seed.json";
import rules from "../../config/rules.json";
import { createEngine } from "../../app/lib/engine.mjs";
import { SimulatedCradle } from "../../app/lib/hardware.mjs";

export const store = {
  engine: null,
  lastEvidence: null,
  listeners: new Set(),
};

export function bootEngine() {
  store.engine = createEngine({
    seed,
    rules,
    hardware: new SimulatedCradle(),
  });
  store.lastEvidence = null;
  emit();
  return store.engine;
}

export function emit() {
  const state = store.engine.getState();
  for (const fn of store.listeners) fn(state);
  return state;
}

export function subscribe(fn) {
  store.listeners.add(fn);
  fn(store.engine.getState());
  return () => store.listeners.delete(fn);
}

export function resetDemo() {
  store.engine.reset();
  store.lastEvidence = null;
  emit();
}

export function taskSku() {
  return store.engine.getState().restockTask.sku;
}
