import { createSpeechInput } from "./speech-input.js";
import { assistantProviderNames, redactAssistantKeys } from "./assistant-provider.js";

export function createCommandDesk(panel, { agent, onCommand, onActivity, stopVoice, speak, primeVoice = () => {} }) {
  panel.innerHTML = `
    <div class="ops-command-head">
      <h3><button class="ops-quiet ops-command-toggle" type="button" aria-expanded="true" aria-controls="ops-command-content">Ask StockTrace <i aria-hidden="true"></i></button></h3>
      <span data-command-status>Ready for a task</span>
      <button class="ops-quiet" type="button" data-settings>Provider settings</button>
    </div>
    <div id="ops-command-content" class="ops-command-content">
    <div class="ops-chat" role="log" aria-label="Command conversation" aria-relevant="additions" tabindex="0"></div>
    <form class="ops-command-form">
      <label class="ops-sr" for="ops-command-input">Your message to StockTrace</label>
      <input id="ops-command-input" name="request" type="text" maxlength="480" autocomplete="off" placeholder="Give StockTrace a task…">
      <button type="button" class="ops-secondary ops-mic" aria-pressed="false"><i aria-hidden="true"></i><span>Mic</span></button>
      <button type="submit" class="ops-primary" data-send>Send</button>
    </form>
    <div class="ops-audio-controls">
      <button class="ops-quiet" type="button" data-mute aria-pressed="false">Mute microphone</button>
      <button class="ops-quiet" type="button" data-voice aria-pressed="false">Spoken replies</button>
      <label class="ops-sr" for="ops-dictation-language">Dictation language</label>
      <select id="ops-dictation-language" name="dictation-language">
        <option value="en-US">English (US)</option>
        <option value="en-GB">English (UK)</option>
      </select>
      <span data-connection>Local assistant</span>
    </div>
    <p class="ops-speech-status" role="status"></p>
    <p class="ops-scope">Ask in plain English. StockTrace can drive, check shelves and reserve, and return tracked items in this simulation.</p>
    </div>
    <dialog class="ops-settings" aria-labelledby="ops-settings-title">
      <form class="ops-key-form" autocomplete="off">
        <h3 id="ops-settings-title">Connect an AI provider</h3>
        <p>A Groq key (gsk_…) or xAI key (xai-…) sets the provider for this session. The provider receives your question and recent messages. Leaving Store Operations clears the key.</p>
        <label for="ops-provider-key">API key</label>
        <input id="ops-provider-key" type="password" name="key" autocomplete="off" spellcheck="false" maxlength="512" placeholder="gsk_… or xai-…" autofocus>
        <p class="ops-key-status" role="status"></p>
        <div>
          <button class="ops-primary" type="submit">Use key</button>
          <button class="ops-secondary" type="button" data-disconnect>Disconnect</button>
          <button class="ops-quiet" type="button" data-close-settings>Close</button>
        </div>
      </form>
    </dialog>`;

  const find = selector => panel.querySelector(selector);
  const log = find(".ops-chat");
  const form = find(".ops-command-form");
  const input = form.elements.request;
  const mic = find(".ops-mic");
  const mute = find("[data-mute]");
  const voice = find("[data-voice]");
  const relay = find("[data-send]");
  const status = find("[data-command-status]");
  const speechStatus = find(".ops-speech-status");
  const language = find("#ops-dictation-language");
  if (/^en[-_]gb$/i.test(navigator.language)) language.value = "en-GB";
  const dialog = find("dialog");
  const settings = find("[data-settings]");
  const toggle = find(".ops-command-toggle");
  const content = find(".ops-command-content");
  toggle.addEventListener("click", () => {
    content.hidden = !content.hidden;
    if (content.hidden) speech.cancel();
    panel.classList.toggle("ops-command-collapsed", content.hidden);
    toggle.setAttribute("aria-expanded", String(!content.hidden));
  });
  const keyForm = find(".ops-key-form");
  const key = keyForm.elements.key;
  const keyStatus = find(".ops-key-status");
  let muted = false;
  let speakingAllowed = false;
  let voicePreferenceSet = false;
  const preparingVoice = "Preparing the on-device voice. The first load may take a moment.";
  let speechState = "idle";
  let hearsSpeech = false;
  let hearingActivity = 0;
  let active;
  const history = [];
  const ready = "Use Mic to speak a request. StockTrace sends it when you finish.";
  const unavailable = "Browser dictation is unavailable. You can type a request.";

  function activity() {
    if (hearsSpeech && !muted) onActivity("hearing", hearingActivity);
    else if (["starting", "listening", "stopping"].includes(speechState) && !muted) onActivity("listening", .27);
    else if (active) onActivity("thinking", .55);
    else onActivity(muted ? "muted" : "idle");
  }

  function message(text, who = "assistant", readAloud = false, provider = false, speech = text) {
    const row = document.createElement("div");
    row.className = "ops-chat-message";
    row.dataset.sender = who;
    const name = document.createElement("small");
    const body = document.createElement("p");
    const providerName = provider && assistantProviderNames[typeof provider === "string" ? provider : agent.provider];
    name.textContent = who === "assistant" ? (providerName ? `StockTrace · ${providerName}` : "StockTrace") : who === "voice" ? "You · Voice transcript" : "You";
    body.textContent = text;
    row.append(name, body);
    log.append(row);
    while (log.children.length > 25) log.firstElementChild.remove();
    log.scrollTop = log.scrollHeight;
    if (who === "assistant" && readAloud) speak(speech);
    return row;
  }

  const speech = createSpeechInput({
    language: () => language.value,
    onState({ state, message: text }) {
      speechState = state;
      hearsSpeech = false;
      const recording = state === "starting" || state === "listening";
      mic.dataset.state = state;
      mic.setAttribute("aria-pressed", String(recording));
      mic.disabled = muted || state === "unsupported" || state === "stopping";
      mic.lastElementChild.textContent = recording ? "Stop" : state === "stopping" ? "Finishing" : "Mic";
      mic.setAttribute("aria-label", recording ? "Stop dictation" : "Start dictation");
      speechStatus.textContent = text;
      activity();
    },
    onActivity(hearing, strength) {
      hearsSpeech = hearing;
      hearingActivity = strength;
      activity();
    },
    onTranscript(text) {
      if (!panel.isConnected || muted) return;
      if (text.length > input.maxLength) {
        speech.cancel();
        speechStatus.textContent = `That voice request was longer than ${input.maxLength} characters. Try a shorter request.`;
        return;
      }
      if (!voicePreferenceSet) setSpokenReplies(true);
      submit(text, "voice");
    },
  });
  language.addEventListener("change", () => speech.cancel());
  mic.disabled = !speech.supported;
  mute.disabled = !speech.supported;
  mic.setAttribute("aria-label", "Start dictation");
  speechStatus.textContent = speech.supported ? ready : unavailable;
  relay.disabled = true;

  function remember(...entries) {
    history.push(...entries);
    if (history.length > 12) history.splice(0, history.length - 12);
  }

  function stopRequest() {
    active?.abort();
    active = undefined;
    activity();
  }

  async function submit(text, sender = "typed") {
    const request = text.trim();
    if (!request) return;
    stopRequest();
    stopVoice();
    speech.cancel();
    if (sender === "typed") {
      input.value = "";
      relay.disabled = true;
    }
    if (redactAssistantKeys(request) !== request) {
      message("Paste API keys in Provider settings.");
      openSettings();
      return;
    }
    message(request, sender);
    const controller = new AbortController();
    active = controller;
    activity();
    try {
      const reply = await onCommand(request, { signal: controller.signal, history: history.slice(-6) });
      if (controller.signal.aborted || !panel.isConnected || !reply) return;
      const text = typeof reply === "string" ? reply : reply.text;
      remember({ role: "user", text: request }, { role: "assistant", text });
      message(text, "assistant", true, reply.provider, reply.speech);
    } catch {
      if (!controller.signal.aborted) message("I couldn’t process that request. Try again or use a mapped store command.");
    } finally {
      if (active === controller) {
        active = undefined;
        activity();
      }
    }
  }

  form.addEventListener("submit", event => { event.preventDefault(); submit(input.value); });
  input.addEventListener("input", () => { relay.disabled = !input.value.trim(); });
  mic.addEventListener("click", () => {
    if (muted) return;
    if (speech.status === "listening" || speech.status === "starting") return speech.stop();
    stopVoice();
    primeVoice();
    speech.start();
  });
  mute.addEventListener("click", () => {
    muted = !muted;
    if (muted) speech.cancel();
    mic.disabled = muted || !speech.supported;
    mute.setAttribute("aria-pressed", String(muted));
    mute.textContent = muted ? "Unmute microphone" : "Mute microphone";
    speechStatus.textContent = muted ? "Microphone muted. You can still type requests." : ready;
    activity();
  });
  function setSpokenReplies(enabled) {
    speakingAllowed = enabled;
    voice.setAttribute("aria-pressed", String(enabled));
    if (!enabled) stopVoice();
  }
  voice.addEventListener("click", () => {
    voicePreferenceSet = true;
    setSpokenReplies(!speakingAllowed);
    if (speakingAllowed) {
      primeVoice();
      speak("What can I do for you?");
    }
  });
  function syncConnection() {
    const label = assistantProviderNames[agent.provider];
    find("[data-connection]").textContent = agent.managed ? `${label} · server key` : agent.configured ? `${label} enabled` : "Local assistant";
    const disconnect = find("[data-disconnect]");
    disconnect.disabled = !agent.configured || agent.managed;
    disconnect.title = agent.defaultProvider ? `Remove the session key and restore server ${assistantProviderNames[agent.defaultProvider]}.` : "Remove the session key.";
  }
  syncConnection();
  const safeKeyTransport = window.isSecureContext;
  settings.disabled = true;
  function openSettings() {
    if (settings.disabled || dialog.open) return;
    speech.cancel();
    stopVoice();
    keyStatus.textContent = agent.managed ? `The server is using ${assistantProviderNames[agent.provider]}. A session key lets you choose a different provider.`
      : agent.configured ? `${assistantProviderNames[agent.provider]} is enabled for this session.` : "";
    dialog.showModal();
  }
  settings.addEventListener("click", openSettings);
  dialog.addEventListener("close", () => { key.value = ""; });
  find("[data-close-settings]").addEventListener("click", () => dialog.close());
  keyForm.addEventListener("submit", event => {
    event.preventDefault();
    const value = key.value.trim();
    key.value = "";
    if (settings.disabled) return;
    if (!value) { keyStatus.textContent = "Enter a Groq or xAI API key."; return; }
    const previousProvider = agent.provider;
    try {
      agent.setKey(value);
    } catch {
      keyStatus.textContent = "Enter a valid Groq key (gsk_…) or xAI key (xai-…).";
      return;
    }
    if (previousProvider && previousProvider !== agent.provider) history.length = 0;
    stopRequest();
    stopVoice();
    syncConnection();
    dialog.close();
  });
  find("[data-disconnect]").addEventListener("click", () => {
    stopRequest();
    stopVoice();
    agent.clearKey();
    history.length = 0;
    syncConnection();
    dialog.close();
  });

  message("What can I do for you? Ask me to scan a shelf, check inventory, or put an item back.");
  return {
    outcome(text, readAloud = true) {
      remember({ role: "assistant", text });
      return message(text, "assistant", readAloud);
    },
    get listening() { return ["starting", "listening", "stopping"].includes(speech.status); },
    get voiceEnabled() { return speakingAllowed; },
    setVoicePreparing(preparing) {
      if (preparing) speechStatus.textContent = preparingVoice;
      else if (speechStatus.textContent === preparingVoice) speechStatus.textContent = muted ? "Microphone muted. You can still type requests." : ready;
    },
    setStatus(text) { if (status.textContent !== text) status.textContent = text; },
    setDraft(text) {
      if (typeof text !== "string" || !text.trim() || text !== redactAssistantKeys(text)) return;
      if (content.hidden) toggle.click();
      input.value = text.trim().slice(0, input.maxLength);
      relay.disabled = false;
      input.focus();
    },
    cancelRequest: stopRequest,
    openSettings,
    providerReady() {
      settings.disabled = !safeKeyTransport;
      syncConnection();
    },
    pause() {
      speech.cancel();
      stopRequest();
      agent.clearKey();
      history.length = 0;
      syncConnection();
      if (dialog.open) dialog.close();
      key.value = "";
    },
  };
}
