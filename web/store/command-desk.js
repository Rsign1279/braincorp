import { storeCommandHelp } from "./commands.js";
import { createSpeechInput } from "./speech-input.js";

export function createCommandDesk(panel, { onCommand, onListen, speak }) {
  panel.innerHTML = `
    <div class="ops-panel-title">
      <div><h3>Ask StockTrace</h3><p>Type a request or use the microphone.</p></div>
      <span class="ops-command-link"><i></i> ST-01</span>
    </div>
    <div class="ops-command-status"><b>Cart status</b><span data-command-status>Ready for a task</span></div>
    <div class="ops-chat" role="log" aria-label="Command conversation" aria-relevant="additions"></div>
    <form class="ops-command-form">
      <label class="ops-sr" for="ops-command-input">Your message to StockTrace</label>
      <input id="ops-command-input" name="request" type="text" maxlength="240" autocomplete="off" placeholder="Ask a question or give a task">
      <div class="ops-command-buttons">
        <button type="button" class="ops-secondary ops-mic" aria-pressed="false"><i aria-hidden="true"></i><span>Mic</span></button>
        <button type="submit" class="ops-primary" data-send>Send</button>
      </div>
    </form>
    <p class="ops-speech-status" role="status"></p>
    <div class="ops-command-examples" aria-label="Example commands"></div>`;

  const log = panel.querySelector(".ops-chat");
  const form = panel.querySelector("form");
  const input = form.elements.request;
  const mic = form.querySelector(".ops-mic");
  const micTitle = mic.querySelector("span");
  const relay = form.querySelector("[data-send]");
  const status = panel.querySelector("[data-command-status]");
  const speechStatus = panel.querySelector(".ops-speech-status");
  const examples = panel.querySelector(".ops-command-examples");

  function message(text, who = "assistant", readAloud = false) {
    const row = document.createElement("div");
    row.className = "ops-chat-message";
    row.dataset.sender = who;
    const name = document.createElement("small");
    const body = document.createElement("p");
    name.textContent = who === "assistant" ? "StockTrace" : who === "voice" ? "You · Voice transcript" : "You";
    body.textContent = text;
    row.append(name, body);
    log.append(row);
    while (log.children.length > 25) log.firstElementChild.remove();
    log.scrollTop = log.scrollHeight;
    if (who === "assistant" && readAloud) speak(text);
  }

  let source = "typed";
  const speech = createSpeechInput({
    onState({ state, message: text }) {
      mic.dataset.state = state;
      mic.setAttribute("aria-pressed", String(state === "starting" || state === "listening"));
      mic.disabled = state === "unsupported" || state === "stopping";
      micTitle.textContent = state === "listening" || state === "starting" ? "Stop" : state === "stopping" ? "Finishing" : "Mic";
      mic.setAttribute("aria-label", state === "listening" || state === "starting" ? "Stop dictation" : "Start dictation");
      speechStatus.textContent = text;
    },
    onTranscript(text) {
      if (!panel.isConnected) return;
      source = "voice";
      input.value = text.slice(0, input.maxLength);
      relay.disabled = false;
      input.focus();
    },
  });
  mic.disabled = !speech.supported;
  mic.setAttribute("aria-label", "Start dictation");
  speechStatus.textContent = speech.supported
    ? "Mic uses your browser’s speech service. Review the transcript before sending."
    : "Microphone transcription is unavailable here. Typing is available.";
  relay.disabled = true;

  function submit(text) {
    const request = text.trim();
    if (!request) return;
    const from = source;
    speech.cancel();
    message(request, from);
    source = "typed";
    input.value = "";
    relay.disabled = true;
    const reply = onCommand(request);
    if (reply) message(reply, "assistant", true);
  }

  form.addEventListener("submit", event => { event.preventDefault(); submit(input.value); });
  input.addEventListener("input", () => { relay.disabled = !input.value.trim(); });
  mic.addEventListener("click", () => {
    if (speech.status === "listening" || speech.status === "starting") return speech.stop();
    onListen();
    speech.start();
  });
  for (const example of [
    storeCommandHelp[1],
    "Drop off oats",
    "Run the pitch restock demo",
    "How do you verify a restock?",
  ]) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = example;
    button.addEventListener("click", () => {
      source = "typed";
      submit(example);
    });
    examples.append(button);
  }

  message("What can I do for you? Ask me to scan a shelf, drop off a sample item, or explain how StockTrace verifies a restock.");
  return {
    message,
    get listening() { return ["starting", "listening", "stopping"].includes(speech.status); },
    setStatus(text) { if (status.textContent !== text) status.textContent = text; },
    pause() { speech.cancel(); },
  };
}
