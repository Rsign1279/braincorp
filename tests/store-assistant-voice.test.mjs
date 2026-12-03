import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as settle } from "node:timers/promises";
import { createAssistantVoice } from "../web/store/assistant-voice.js";

function audioPlayback() {
  const played = [], released = [], spoken = [], signals = [];
  const voice = { lang: "en-US", name: "Test Natural Voice" };
  const browser = {
    Audio: class {
      constructor(url) { this.url = url; }
      async play() { played.push(this); this.onplaying?.(); }
      pause() {}
    },
    URL: {
      createObjectURL: blob => blob,
      revokeObjectURL: url => { released.push(url); },
    },
    SpeechSynthesisUtterance: class {
      constructor(text) { this.text = text; }
    },
    speechSynthesis: {
      getVoices: () => [voice],
      speak(utterance) { spoken.push(utterance); utterance.onstart?.(); },
      cancel() {},
    },
  };
  return { browser, played, released, spoken, signals, voice };
}

test("Groq speaks a long response in order and releases each clip", async () => {
  const { browser, played, released, spoken, signals } = audioPlayback();
  const requests = [];
  const player = createAssistantVoice({
    provider: "groq", remoteVoice: true,
    async voice(text, { signal }) {
      assert.equal(signal.aborted, false);
      requests.push(text);
      return `blob:${requests.length}`;
    },
  }, state => signals.push(state), browser);
  const sentence = "I checked the shelf and logged the matching items in the simulator.";
  const text = Array(6).fill(sentence).join(" ");
  player.speak(text);
  await settle();
  for (let i = 0; i < played.length; i++) {
    played[i].onended();
    await settle();
  }
  assert(requests.length > 1 && requests.every(text => text.length <= 200));
  assert.equal(requests.join(" "), text);
  assert.deepEqual(released, played.map(audio => audio.url));
  assert.deepEqual(spoken, []);
  assert.equal(signals.at(-1), false);
});

test("stopping a buffered provider reply aborts its playback and an outage uses the installed natural voice", async () => {
  const { browser, played, spoken, voice } = audioPlayback();
  let resolve, signal;
  const player = createAssistantVoice({
    provider: "groq", remoteVoice: true,
    voice(text, options) {
      if (text === "Ready.") return Promise.reject(new Error("outage"));
      signal = options.signal;
      return new Promise(done => { resolve = done; });
    },
  }, () => {}, browser);
  player.speak("Hold on.");
  player.stop();
  assert.equal(signal.aborted, true);
  resolve("blob:stale");
  await settle();
  assert.deepEqual(played, []);
  player.speak("Ready.");
  await settle();
  assert.equal(spoken[0].text, "Ready.");
  assert.equal(spoken[0].voice, voice);
});

test("the female device voice stays consistent when a chat provider also offers audio", async () => {
  const { browser, played, spoken, signals } = audioPlayback();
  const messages = [];
  browser.Blob = Blob;
  browser.setTimeout = setTimeout;
  browser.clearTimeout = clearTimeout;
  browser.Worker = class extends EventTarget {
    constructor(url, options) {
      super();
      assert.equal(url, "/web/voice-worker.js");
      assert.equal(options.type, "module");
    }
    postMessage(data) {
      messages.push(data);
      if (data.text) {
        const audio = new Blob(["fixture"], { type: "audio/wav" });
        queueMicrotask(() => this.dispatchEvent(new MessageEvent("message", { data: { id: data.id, audio } })));
      }
    }
    terminate() {}
  };
  let providerRequests = 0;
  const player = createAssistantVoice({ remoteVoice: true, provider: "grok", voice: () => { providerRequests++; } }, state => signals.push(state), browser);
  player.prime();
  player.speak("The milk is back on its original shelf.");
  await settle();
  assert.deepEqual(messages, [{ warm: true }, { id: 1, text: "The milk is back on its original shelf." }]);
  assert.equal(played[0].url.type, "audio/wav");
  assert.equal(providerRequests, 0);
  assert.deepEqual(spoken, []);
  played[0].onended();
  assert.deepEqual(signals, [true, false]);
});
