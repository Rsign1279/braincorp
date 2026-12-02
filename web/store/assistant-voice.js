/** Play short replies using the configured voice service or the browser's own voice. */
export function createAssistantVoice(agent, onSpeaking, browser = globalThis) {
  let active;
  const pending = [];

  function dispose(session) {
    session.controller.abort();
    if (session.audio) {
      session.audio.onplaying = session.audio.onended = session.audio.onerror = null;
      session.audio.pause();
    }
    if (session.url) browser.URL.revokeObjectURL(session.url);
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
    if (!browser.speechSynthesis || !browser.SpeechSynthesisUtterance) {
      finish(session);
      return;
    }
    try {
      const utterance = new browser.SpeechSynthesisUtterance(text);
      utterance.rate = .95;
      utterance.pitch = .92;
      session.utterance = utterance;
      utterance.onstart = () => { if (active === session) onSpeaking(true); };
      utterance.onerror = utterance.onend = () => finish(session);
      browser.speechSynthesis.speak(utterance);
    } catch {
      finish(session);
    }
  }

  async function play(text) {
    const session = { controller: new AbortController() };
    active = session;
    if (agent.remoteVoice && browser.Audio && browser.URL?.createObjectURL) {
      try {
        const blob = await agent.voice(text, { signal: session.controller.signal });
        if (active !== session) return;
        session.url = browser.URL.createObjectURL(blob);
        const audio = new browser.Audio(session.url);
        session.audio = audio;
        audio.onplaying = () => { if (active === session) onSpeaking(true); };
        audio.onended = () => finish(session);
        audio.onerror = () => {
          audio.onerror = audio.onended = audio.onplaying = null;
          browserVoice(text, session);
        };
        await audio.play();
        return;
      } catch {
        if (session.audio) {
          session.audio.onplaying = session.audio.onended = session.audio.onerror = null;
          session.audio.pause();
        }
      }
    }
    if (!session.utterance) browserVoice(text, session);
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
