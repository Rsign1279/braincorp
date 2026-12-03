import { TtsSession } from "@mintplex-labs/piper-tts-web";

let voice;
let working = false;
const requests = new Map();

function loadVoice() {
  voice ??= TtsSession.create({ voiceId: "en_GB-cori-medium" });
  return voice;
}

async function drain() {
  working = true;
  for (const [id, text] of requests) {
    try {
      const model = await loadVoice();
      if (!requests.has(id)) continue;
      const audio = await model.predict(text);
      if (requests.has(id)) self.postMessage({ id, audio });
    } catch {
      if (requests.has(id)) self.postMessage({ id, failed: true });
    } finally {
      requests.delete(id);
    }
  }
  working = false;
}

self.onmessage = ({ data: { id, text, cancel, warm } }) => {
  if (warm) {
    loadVoice().catch(() => {}); // The next synthesis request can report a load failure.
  } else if (cancel) {
    requests.delete(id);
  } else {
    requests.set(id, text);
    if (!working) drain();
  }
};
