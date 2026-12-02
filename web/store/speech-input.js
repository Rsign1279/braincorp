const errors = {
  "not-allowed": "Microphone permission was denied. You can type your request here.",
  "service-not-allowed": "The browser did not allow speech recognition. Type your request instead.",
  "audio-capture": "The browser could not open a microphone. Type your request instead.",
  "no-speech": "No speech was detected. Try again or type your request here.",
  "network": "The browser’s speech service is unavailable. Type your request instead.",
  "language-not-supported": "The browser cannot transcribe this language. Type your request instead.",
  "aborted": "Dictation was interrupted. Try again or type your request here.",
};

const unavailable = "Microphone transcription is unavailable in this browser. Type your request here.";
const failed = "The browser could not transcribe speech. Try again or type your request here.";
const handlers = ["onstart", "onresult", "onerror", "onend", "onsoundstart", "onsoundend", "onspeechstart", "onspeechend"];

/** One-shot browser dictation. Final transcripts are drafts for the caller to display. */
export function createSpeechInput({
  browser = globalThis,
  language = browser.navigator?.language || "en-US",
  onState = () => {},
  onTranscript = () => {},
  onActivity = () => {},
} = {}) {
  const Recognition = [browser.SpeechRecognition, browser.webkitSpeechRecognition]
    .find(implementation => typeof implementation === "function");
  const supported = Boolean(Recognition) && browser.isSecureContext !== false;
  let status = supported ? "idle" : "unsupported";
  let active = null;

  function update(state, message) {
    status = state;
    onState({ state, message });
  }

  function release(session, abort = false) {
    active = null;
    for (const handler of handlers) session.recognition[handler] = null;
    if (abort) {
      try {
        session.recognition.abort();
      } catch {
        // A browser can end the session before it delivers its last callback.
      }
    }
  }

  function start() {
    if (!supported) {
      update("unsupported", unavailable);
      return false;
    }
    if (active) return false;

    let recognition;
    try {
      recognition = new Recognition();
      recognition.lang = language;
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
    } catch {
      update("error", failed);
      return false;
    }

    const session = { recognition, heard: false };
    active = session;
    recognition.onstart = () => {
      if (active === session && status === "starting") update("listening", "Listening. Speak your request, then review the transcript.");
    };
    const activity = hearing => {
      if (active === session && status === "listening") onActivity(hearing);
    };
    recognition.onsoundstart = recognition.onspeechstart = () => activity(true);
    recognition.onsoundend = recognition.onspeechend = () => activity(false);
    recognition.onresult = event => {
      if (active !== session || session.heard) return;
      const phrases = [];
      for (let i = event.resultIndex ?? 0; i < event.results.length; i++) {
        const result = event.results[i];
        const text = result?.[0]?.transcript?.trim();
        if (result?.isFinal && text) phrases.push(text);
      }
      if (!phrases.length) return;
      session.heard = true;
      onTranscript(phrases.join(" "));
    };
    recognition.onerror = event => {
      if (active !== session) return;
      release(session, true);
      update("error", Object.hasOwn(errors, event.error) ? errors[event.error] : failed);
    };
    recognition.onend = () => {
      if (active !== session) return;
      release(session);
      update("idle", session.heard ? "Transcript ready. Review it before sending." : "Nothing was transcribed. Try again or type your request here.");
    };
    update("starting", "Opening the browser microphone…");
    if (active !== session) return false;
    try {
      recognition.start();
      return true;
    } catch (error) {
      if (active !== session) return false;
      release(session, true);
      const denied = error?.name === "NotAllowedError" || error?.name === "SecurityError";
      update("error", denied ? errors["not-allowed"] : failed);
      return false;
    }
  }

  function stop() {
    const session = active;
    if (!session || status === "stopping") return false;
    update("stopping", "Finishing transcription…");
    if (active !== session) return false;
    try {
      session.recognition.stop();
      return true;
    } catch {
      if (active !== session) return false;
      release(session, true);
      update("idle", "Microphone stopped. You can type your request here.");
      return false;
    }
  }

  function cancel() {
    if (active) release(active, true);
    if (status !== "idle" && status !== "unsupported") update("idle", "Type your request or use the microphone again.");
  }

  return { supported, start, stop, cancel, get status() { return status; } };
}
