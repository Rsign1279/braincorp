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

/** Play natural provider audio, with browser speech available when the service is unavailable. */
export function createAssistantVoice(agent, onSpeaking, browser = globalThis) {
  let active;
  const pending = [];

  function clearAudio(session) {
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
    }
  }

  function finish(session) {
    if (active !== session) return;
    active = undefined;
    dispose(session);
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
      const naturalVoice = browser.speechSynthesis.getVoices?.().find(voice =>
        /^en\b/i.test(voice.lang) && /natural|neural|enhanced|premium/i.test(voice.name));
      if (naturalVoice) utterance.voice = naturalVoice;
      utterance.rate = .97;
      session.utterance = utterance;
      utterance.onstart = () => { if (active === session) onSpeaking(true); };
      utterance.onerror = utterance.onend = () => finish(session);
      browser.speechSynthesis.speak(utterance);
    } catch {
      finish(session);
    }
  }

  async function playSegment(parts, index, session) {
    let audio;
    try {
      const blob = await agent.voice(parts[index], { signal: session.controller.signal });
      if (active !== session) return;
      session.url = browser.URL.createObjectURL(blob);
      audio = new browser.Audio(session.url);
      session.audio = audio;
      audio.onplaying = () => { if (active === session) onSpeaking(true); };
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
    if (agent.remoteVoice && browser.Audio && browser.URL?.createObjectURL) {
      const parts = speechParts(text, agent.provider === "groq" ? GROQ_VOICE_LIMIT : 360);
      if (parts.length) playSegment(parts, 0, session);
      else finish(session);
      return;
    }
    browserVoice(text, session);
  }

  return {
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
      onSpeaking(false);
    },
  };
}
