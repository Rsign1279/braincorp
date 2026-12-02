import { createSpeechInput } from "./speech-input.js";
import { assistantProviderNames, redactAssistantKeys } from "./assistant-provider.js";

export function createCommandDesk(panel, { agent, onCommand, onActivity, stopVoice, speak }) {
  panel.innerHTML = `
    <div class="ops-command-head">
      <h3>Ask StockTrace</h3>
      <span data-command-status>Ready for a task</span>
      <button class="ops-quiet" type="button" data-settings>Provider settings</button>
    </div>
    <div class="ops-chat" role="log" aria-label="Command conversation" aria-relevant="additions" tabindex="0"></div>
    <div class="ops-proposal" hidden><p></p><button class="ops-primary" type="button">Run proposed task</button></div>
    <form class="ops-command-form">
      <label class="ops-sr" for="ops-command-input">Your message to StockTrace</label>
      <input id="ops-command-input" name="request" type="text" maxlength="240" autocomplete="off" placeholder="Give StockTrace a task…">
      <button type="button" class="ops-secondary ops-mic" aria-pressed="false"><i aria-hidden="true"></i><span>Mic</span></button>
      <button type="submit" class="ops-primary" data-send>Send</button>
    </form>
    <div class="ops-audio-controls">
      <button class="ops-quiet" type="button" data-mute aria-pressed="false">Mute microphone</button>
      <button class="ops-quiet" type="button" data-voice aria-pressed="false">Spoken replies</button>
      <span data-connection>Local assistant</span>
    </div>
    <p class="ops-speech-status" role="status"></p>
    <p class="ops-scope">Navigate, scan, check stock, deliver samples, or contact virtual associates. All actions stay in the simulation.</p>
    <dialog class="ops-settings" aria-labelledby="ops-settings-title">
      <form class="ops-key-form" autocomplete="off">
        <h3 id="ops-settings-title">Connect an AI provider</h3>
        <p>Use a Groq key (gsk_…) or an xAI key (xai-…). StockTrace sends your question and recent messages to the matching provider. The key clears when you leave Store Operations.</p>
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
  const proposal = find(".ops-proposal");
  const dialog = find("dialog");
  const settings = find("[data-settings]");
  const keyForm = find(".ops-key-form");
  const key = keyForm.elements.key;
  const keyStatus = find(".ops-key-status");
  let source = "typed";
  let muted = false;
  let speakingAllowed = false;
  let speechState = "idle";
  let hearsSpeech = false;
  let active;
  let runProposal;
  const history = [];
  const ready = "Mic uses browser transcription. Review the draft before sending.";
  const unavailable = "Browser dictation is unavailable. You can type a request.";

  function activity() {
    if (hearsSpeech && !muted) onActivity("hearing", 1);
    else if (["starting", "listening", "stopping"].includes(speechState) && !muted) onActivity("listening", .27);
    else if (active) onActivity("thinking", .55);
    else onActivity(muted ? "muted" : "idle");
  }

  function message(text, who = "assistant", readAloud = false, provider = false) {
    const row = document.createElement("div");
    row.className = "ops-chat-message";
    row.dataset.sender = who;
    const name = document.createElement("small");
    const body = document.createElement("p");
    const providerName = provider && assistantProviderNames[agent.provider];
    name.textContent = who === "assistant" ? (providerName ? `StockTrace · ${providerName}` : "StockTrace") : who === "voice" ? "You · Voice transcript" : "You";
    body.textContent = text;
    row.append(name, body);
    log.append(row);
    while (log.children.length > 25) log.firstElementChild.remove();
    log.scrollTop = log.scrollHeight;
    if (who === "assistant" && readAloud) speak(text);
  }

  const speech = createSpeechInput({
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
    onActivity(hearing) {
      hearsSpeech = hearing;
      activity();
    },
    onTranscript(text) {
      if (!panel.isConnected || muted) return;
      source = "voice";
      input.value = text.slice(0, input.maxLength);
      relay.disabled = false;
      input.focus();
    },
  });
  mic.disabled = !speech.supported;
  mute.disabled = !speech.supported;
  mic.setAttribute("aria-label", "Start dictation");
  speechStatus.textContent = speech.supported ? ready : unavailable;
  relay.disabled = true;

  function clearProposal() {
    runProposal = undefined;
    proposal.hidden = true;
    proposal.firstElementChild.textContent = "";
  }

  function stopRequest() {
    active?.abort();
    active = undefined;
    clearProposal();
    activity();
  }

  async function submit(text) {
    const request = text.trim();
    if (!request) return;
    stopRequest();
    stopVoice();
    speech.cancel();
    const sender = source;
    source = "typed";
    input.value = "";
    relay.disabled = true;
    if (redactAssistantKeys(request) !== request) {
      message(agent.managed ? "StockTrace is already using its server key." : "Paste API keys in Provider settings.");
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
      history.push({ role: "user", text: request }, { role: "assistant", text });
      if (history.length > 12) history.splice(0, history.length - 12);
      if (reply.proposal) {
        runProposal = reply.proposal;
        proposal.firstElementChild.textContent = reply.detail || "Confirm to dispatch this simulated task.";
        proposal.hidden = false;
      }
      message(text, "assistant", true, reply.provider);
    } catch {
      if (!controller.signal.aborted) message("I couldn’t process that request. Try again or use a mapped store command.");
    } finally {
      if (active === controller) {
        active = undefined;
        activity();
      }
    }
  }

  proposal.lastElementChild.addEventListener("click", () => {
    const commit = runProposal;
    clearProposal();
    if (commit) message(commit(), "assistant", true);
  });
  form.addEventListener("submit", event => { event.preventDefault(); submit(input.value); });
  input.addEventListener("input", () => {
    relay.disabled = !input.value.trim();
    if (!input.value) source = "typed";
  });
  mic.addEventListener("click", () => {
    if (muted) return;
    if (speech.status === "listening" || speech.status === "starting") return speech.stop();
    stopVoice();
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
  voice.addEventListener("click", () => {
    speakingAllowed = !speakingAllowed;
    voice.setAttribute("aria-pressed", String(speakingAllowed));
    if (speakingAllowed) speak("What can I do for you?");
    else stopVoice();
  });
  function syncConnection() {
    const label = assistantProviderNames[agent.provider];
    find("[data-connection]").textContent = agent.managed ? "Groq · server key" : agent.configured ? `${label} enabled` : "Local assistant";
    settings.hidden = agent.managed;
    if (agent.managed && dialog.open) dialog.close();
    find("[data-disconnect]").disabled = !agent.configured || agent.managed;
  }
  syncConnection();
  const safeKeyTransport = window.isSecureContext;
  settings.disabled = true;
  function openSettings() {
    if (settings.disabled || agent.managed || dialog.open) return;
    speech.cancel();
    stopVoice();
    keyStatus.textContent = agent.configured ? `${assistantProviderNames[agent.provider]} is enabled for conversational requests.` : "";
    dialog.showModal();
  }
  settings.addEventListener("click", openSettings);
  dialog.addEventListener("close", () => { key.value = ""; });
  find("[data-close-settings]").addEventListener("click", () => dialog.close());
  keyForm.addEventListener("submit", event => {
    event.preventDefault();
    const value = key.value.trim();
    key.value = "";
    if (settings.disabled || agent.managed) return;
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

  message("What can I do for you? Ask me to scan Aisle 6, drop off oats, or talk to Jordan.");
  return {
    message,
    get listening() { return ["starting", "listening", "stopping"].includes(speech.status); },
    get voiceEnabled() { return speakingAllowed; },
    setStatus(text) { if (status.textContent !== text) status.textContent = text; },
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
