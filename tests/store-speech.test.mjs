import assert from "node:assert/strict";
import { test } from "node:test";
import { createSpeechInput } from "../web/store/speech-input.js";

function fixture({ prefixed = false, secure = true, startError, stopError, timers } = {}) {
  const instances = [];
  const states = [];
  const drafts = [];
  const activity = [];
  class Recognition {
    constructor() {
      instances.push(this);
    }

    start() {
      this.started = true;
      if (startError) throw startError;
    }

    stop() {
      this.stops = (this.stops ?? 0) + 1;
      if (stopError) throw stopError;
    }

    abort() {
      this.aborted = true;
      this.onend?.();
    }
  }
  const browser = { isSecureContext: secure, navigator: { language: "en-GB" }, ...timers };
  browser[prefixed ? "webkitSpeechRecognition" : "SpeechRecognition"] = Recognition;
  const input = createSpeechInput({
    browser,
    onState: state => states.push(state),
    onTranscript: text => drafts.push(text),
    onActivity: (hearing, strength) => activity.push({ hearing, strength }),
  });
  return { input, instances, states, drafts, activity };
}

function result(transcript, isFinal = true) {
  return Object.assign([{ transcript }], { isFinal });
}

test("browser dictation waits for start and delivers only a final transcript", () => {
  const { input, instances, states, drafts } = fixture();
  assert.equal(input.supported, true);
  assert.equal(input.status, "idle");
  assert.equal(instances.length, 0);
  assert.equal(input.start(), true);
  assert.equal(input.start(), false);
  const [recognition] = instances;
  assert.equal(recognition.started, true);
  assert.equal(recognition.lang, "en-GB");
  assert.equal(recognition.continuous, false);
  assert.equal(recognition.interimResults, true);
  recognition.onstart();
  recognition.onresult({ resultIndex: 0, results: [result("batter", false)] });
  assert.deepEqual(drafts, []);
  recognition.onresult({ resultIndex: 1, results: [result("ignored"), result("  Where are  "), result("  the batteries? ")] });
  recognition.onresult({ resultIndex: 0, results: [result("duplicate")] });
  recognition.onend();
  assert.deepEqual(drafts, ["Where are the batteries?"]);
  assert.deepEqual(states.map(({ state }) => state), ["starting", "listening", "idle"]);
  assert.match(states.at(-1).message, /transcript captured/i);
});

test("webkit fallback can stop while waiting for the final transcript", () => {
  const { input, instances, drafts, states } = fixture({ prefixed: true });
  assert.equal(input.start(), true);
  const [recognition] = instances;
  assert.equal(input.stop(), true);
  assert.equal(input.stop(), false);
  recognition.onstart();
  assert.equal(input.status, "stopping");
  recognition.onresult({ results: [result("Oatmeal, please")] });
  recognition.onend();
  assert.equal(recognition.stops, 1);
  assert.deepEqual(drafts, ["Oatmeal, please"]);
  assert.deepEqual(states.map(({ state }) => state), ["starting", "stopping", "idle"]);
});

test("interim speech animates the assistant and defers dispatch until the full request is final", () => {
  const { input, instances, activity, drafts } = fixture();
  input.start();
  const [recognition] = instances;
  recognition.onstart();
  recognition.onsoundstart();
  recognition.onresult({ results: [result("Put the milk back"), result("in the", false)] });
  assert.deepEqual(drafts, []);
  assert.deepEqual(activity, [{ hearing: true, strength: .36 }, { hearing: true, strength: .95 }]);
  recognition.onresult({ resultIndex: 1, results: [result("Put the milk back"), result("in its exact aisle.")] });
  assert.deepEqual(drafts, ["Put the milk back in its exact aisle."]);
  recognition.onspeechend();
  assert.deepEqual(activity.at(-1), { hearing: false, strength: 0 });
  recognition.onend();
});

test("cancel aborts, unbinds handlers, and ignores events from an earlier session", () => {
  const { input, instances, drafts } = fixture();
  input.start();
  const [first] = instances;
  const { onstart, onresult, onend, onerror } = first;
  input.cancel();
  assert.equal(input.status, "idle");
  assert.equal(first.aborted, true);
  for (const callback of [first.onstart, first.onresult, first.onend, first.onerror]) assert.equal(callback, null);
  input.start();
  onstart();
  onresult({ results: [result("a stale draft")] });
  onend();
  onerror({ error: "network" });
  assert.equal(input.status, "starting");
  instances[1].onstart();
  instances[1].onresult({ results: [result("fresh draft")] });
  assert.deepEqual(drafts, ["fresh draft"]);
});

test("missing browser lifecycle callbacks release the microphone and allow retry", () => {
  const pending = new Map();
  const { input, instances, states } = fixture({ timers: {
    setTimeout(callback, delay) { pending.set(delay, callback); return delay; },
    clearTimeout(delay) { pending.delete(delay); },
  } });
  input.start();
  pending.get(12_000)();
  assert.equal(instances[0].aborted, true);
  assert.equal(input.status, "error");
  assert.match(states.at(-1).message, /did not start/i);
  assert.equal(input.start(), true);
  instances[1].onstart();
  assert.equal(pending.has(12_000), false);
  input.stop();
  pending.get(4_000)();
  assert.equal(instances[1].aborted, true);
  assert.equal(input.status, "error");
  assert.match(states.at(-1).message, /did not finish transcription/i);
  assert.equal(input.start(), true);
  input.cancel();
  assert.equal(pending.size, 0);
});

test("unsupported or insecure browsers keep the typing fallback available", () => {
  const browserless = createSpeechInput({ browser: {} });
  assert.equal(browserless.supported, false);
  assert.equal(browserless.start(), false);
  const { input, instances, states } = fixture({ secure: false });
  assert.equal(input.supported, false);
  assert.equal(input.start(), false);
  assert.equal(input.stop(), false);
  input.cancel();
  assert.equal(input.status, "unsupported");
  assert.equal(instances.length, 0);
  assert.match(states[0].message, /type your request/i);
});

test("browser denial and speech service errors abort and clear the microphone state", () => {
  for (const reason of ["not-allowed", "network", "audio-capture", "no-speech", "unknown"]) {
    const { input, instances, drafts, states } = fixture();
    input.start();
    const [recognition] = instances;
    recognition.onerror({ error: reason });
    assert.equal(input.status, "error");
    assert.equal(recognition.aborted, true);
    assert.match(states.at(-1).message, /type your request/i);
    assert.deepEqual(drafts, []);
    assert.equal(input.start(), true);
  }
});

test("synchronous denial or a stop failure releases the recognizer", () => {
  const denied = fixture({ startError: new DOMException("denied", "NotAllowedError") });
  assert.equal(denied.input.start(), false);
  assert.equal(denied.input.status, "error");
  assert.equal(denied.instances[0].aborted, true);
  assert.match(denied.states.at(-1).message, /permission was denied/i);
  const stopFailure = fixture({ stopError: new DOMException("inactive", "InvalidStateError") });
  stopFailure.input.start();
  assert.equal(stopFailure.input.stop(), false);
  assert.equal(stopFailure.input.status, "idle");
  assert.equal(stopFailure.instances[0].aborted, true);
});

test("a blank final result does not create a draft", () => {
  const { input, instances, drafts, states } = fixture();
  input.start();
  const [recognition] = instances;
  recognition.onresult({ results: [result("   ")] });
  recognition.onend();
  assert.deepEqual(drafts, []);
  assert.equal(input.status, "idle");
  assert.match(states.at(-1).message, /nothing was transcribed/i);
});
