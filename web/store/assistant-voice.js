import { GROQ_VOICE_LIMIT } from "./assistant-provider.js";

function speechParts(text, limit) {
  const parts = [];
  let remaining = text.replace(/\s+·\s+/g, ". ").trim();
  while (remaining.length > limit) {
    const window = remaining.slice(0, limit + 1);
    const sentence = Math.max(window.lastIndexOf(". "), window.lastIndexOf("? "), window.lastIndexOf("! "));
    const word = window.lastIndexOf(" ");
    let end = sentence >= limit / 2 ? sentence + 1 : word > 0 ? word : limit;
    if (/[\ud800-\udbff]/.test(remaining[end - 1])) end--;
    parts.push(remaining.slice(0, end).trim());
    remaining = remaining.slice(end).trimStart();
  }
  if (remaining) parts.push(remaining);
  return parts;
}

/** Use the same British voice across providers, with provider and browser audio as fallbacks. */
export function createAssistantVoice(agent, onSpeaking, browser = globalThis, onPreparing = () => {}, onLevel = () => {}) {
  let active;
  const pending = [];
  let localWorker;
  let localRequest = 0;
  let localReady = false;
  let audioContext;

  function workerForVoice() {
    return localWorker ??= new browser.Worker("/web/voice-worker.js", { type: "module" });
  }

  function prime() {
    const AudioContext = browser.AudioContext || browser.webkitAudioContext;
    if (AudioContext) {
      try {
        audioContext ??= new AudioContext();
        if (audioContext.state === "suspended") audioContext.resume().catch(() => {});
      } catch {
        // Playback can still use an ordinary audio element.
      }
    }
    if (browser.Worker && !localWorker) {
      try {
        workerForVoice().postMessage({ warm: true });
      } catch {
        // Lazy loading or browser speech remains available.
      }
    }
  }

  function deviceAudio(text, signal) {
    return new Promise((resolve, reject) => {
      const worker = workerForVoice();
      const id = ++localRequest;
      const expire = browser.setTimeout(() => {
        worker.terminate();
        localWorker = undefined;
        localReady = false;
        settle(reject, new Error("Voice initialization timed out."));
      }, 45000);
      function settle(complete, value) {
        browser.clearTimeout(expire);
        signal.removeEventListener("abort", cancel);
        worker.removeEventListener("message", message);
        worker.removeEventListener("error", fail);
        complete(value);
      }
      function cancel() {
        worker.postMessage({ id, cancel: true });
        settle(reject, signal.reason);
      }
      function fail() {
        worker.terminate();
        localWorker = undefined;
        localReady = false;
        settle(reject, new Error("On-device voice unavailable."));
      }
      function message(event) {
        if (event.data?.id !== id) return;
        if (event.data.audio instanceof browser.Blob) settle(resolve, event.data.audio);
        else fail();
      }
      if (signal.aborted) return cancel();
      signal.addEventListener("abort", cancel, { once: true });
      worker.addEventListener("message", message);
      worker.addEventListener("error", fail);
      worker.postMessage({ id, text });
    });
  }

  async function synthesize(text, session) {
    const signal = session.controller.signal;
    if (text === "What can I do for you?" && typeof browser.fetch === "function") {
      try {
        const greeting = await browser.fetch("/web/voice/ready.mp3", { signal });
        if (greeting.ok) return await greeting.blob();
      } catch (error) {
        if (signal.aborted) throw error;
      }
    }
    if (browser.Worker) {
      if (!localReady) onPreparing(true);
      try {
        const audio = await deviceAudio(text, signal);
        localReady = true;
        return audio;
      } catch (error) {
        if (signal.aborted || !agent.remoteVoice) throw error;
      } finally {
        if (active === session) onPreparing(false);
      }
    }
    if (agent.remoteVoice) return agent.voice(text, { signal });
    throw new Error("On-device voice unavailable.");
  }

  function clearAudio(session) {
    if (session.audioFrame != null) browser.cancelAnimationFrame(session.audioFrame);
    session.audioFrame = null;
    if (session.audioNodes) {
      for (const node of session.audioNodes) node.disconnect();
      session.audioNodes = null;
    }
    if (session.audio) {
      session.audio.onplaying = session.audio.onended = session.audio.onerror = null;
      session.audio.pause();
      session.audio = null;
    }
    if (session.url) {
      browser.URL.revokeObjectURL(session.url);
      session.url = null;
    }
  }

  function dispose(session) {
    session.controller.abort();
    clearAudio(session);
    if (session.utterance) {
      session.utterance.onstart = session.utterance.onend = session.utterance.onerror = null;
      session.utterance.onboundary = null;
    }
  }

  function finish(session) {
    if (active !== session) return;
    active = undefined;
    dispose(session);
    onLevel(0);
    onSpeaking(false);
    const next = pending.shift();
    if (next) play(next);
  }

  function browserVoice(text, session) {
    if (active !== session) return;
    clearAudio(session);
    if (!browser.speechSynthesis || !browser.SpeechSynthesisUtterance) {
      finish(session);
      return;
    }
    try {
      const utterance = new browser.SpeechSynthesisUtterance(text);
      const english = (browser.speechSynthesis.getVoices?.() ?? []).filter(voice => /^en\b/i.test(voice.lang));
      const femaleVoice = /female|sonia|libby|maisie|emma|serena|kate|martha|stephanie|susan|samantha|jenny|aria|victoria/i;
      const selected = english.find(voice => /^en[-_]GB$/i.test(voice.lang) && femaleVoice.test(voice.name))
        ?? english.find(voice => femaleVoice.test(voice.name))
        ?? english.find(voice => /natural|neural|enhanced|premium/i.test(voice.name));
      if (selected) utterance.voice = selected;
      utterance.rate = .97;
      session.utterance = utterance;
      utterance.onstart = () => { if (active === session) { onLevel(.31); onSpeaking(true); } };
      utterance.onboundary = event => {
        if (active === session && event.name === "word") onLevel(.28 + Math.min(event.charLength ?? 4, 14) * .03);
      };
      utterance.onerror = utterance.onend = () => finish(session);
      browser.speechSynthesis.speak(utterance);
    } catch {
      finish(session);
    }
  }

  function meter(audio, session) {
    if (audioContext?.state !== "running" || !browser.requestAnimationFrame) return;
    let source;
    try {
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      const samples = new Float32Array(analyser.fftSize);
      source = audioContext.createMediaElementSource(audio);
      source.connect(analyser);
      analyser.connect(audioContext.destination);
      session.audioNodes = [source, analyser];
      let lastUpdate = 0;
      let amplitude = .24;
      function sample(now) {
        if (active !== session || session.audio !== audio) return;
        if (now - lastUpdate >= 28) {
          analyser.getFloatTimeDomainData(samples);
          const meanSquare = samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length;
          const level = Math.min(1, Math.sqrt(meanSquare) * 4.5);
          amplitude += (level - amplitude) * (level > amplitude ? .72 : .34);
          onLevel(amplitude);
          lastUpdate = now;
        }
        session.audioFrame = browser.requestAnimationFrame(sample);
      }
      session.audioFrame = browser.requestAnimationFrame(sample);
    } catch {
      // A mocked or incompatible media element can use the normal output path.
      source?.disconnect();
      source?.connect(audioContext.destination);
    }
  }

  async function playSegment(parts, index, session) {
    let audio;
    try {
      const blob = await synthesize(parts[index], session);
      if (active !== session) return;
      session.url = browser.URL.createObjectURL(blob);
      audio = new browser.Audio(session.url);
      session.audio = audio;
      audio.onplaying = () => {
        if (active !== session || session.audio !== audio) return;
        onLevel(.3);
        onSpeaking(true);
        if (session.audioFrame == null) meter(audio, session);
      };
      audio.onended = () => {
        if (active !== session) return;
        clearAudio(session);
        if (index + 1 < parts.length) playSegment(parts, index + 1, session);
        else finish(session);
      };
      audio.onerror = () => browserVoice(parts.slice(index).join(" "), session);
      await audio.play();
    } catch {
      if ((!audio || session.audio === audio) && !session.utterance) {
        browserVoice(parts.slice(index).join(" "), session);
      }
    }
  }

  function play(text) {
    const session = { controller: new AbortController() };
    active = session;
    if ((agent.remoteVoice || browser.Worker) && browser.Audio && browser.URL?.createObjectURL) {
      const parts = speechParts(text, agent.provider === "groq" ? GROQ_VOICE_LIMIT : 360);
      if (parts.length) playSegment(parts, 0, session);
      else finish(session);
      return;
    }
    browserVoice(text, session);
  }

  return {
    prime,
    speak(text) {
      if (!text) return;
      if (active) {
        pending.push(text);
        if (pending.length > 5) pending.shift();
      } else play(text);
    },
    stop() {
      pending.length = 0;
      if (!active) return;
      const session = active;
      active = undefined;
      dispose(session);
      if (session.utterance) browser.speechSynthesis?.cancel();
      onPreparing(false);
      onLevel(0);
      onSpeaking(false);
    },
  };
}
