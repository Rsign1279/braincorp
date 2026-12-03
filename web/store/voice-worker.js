import { TtsSession } from "@mintplex-labs/piper-tts-web";

let voice;
let working = false;
const requests = new Map();

async function drain() {
  working = true;
  for (const [id, text] of requests) {
    try {
      voice ??= await TtsSession.create({ voiceId: "en_GB-northern_english_male-medium" });
      if (!requests.has(id)) continue;
      const audio = await voice.predict(text);
      if (requests.has(id)) self.postMessage({ id, audio });
    } catch {
      if (requests.has(id)) self.postMessage({ id, failed: true });
    } finally {
      requests.delete(id);
    }
  }
  working = false;
}

self.onmessage = ({ data: { id, text, cancel } }) => {
  if (cancel) {
    requests.delete(id);
  } else {
    requests.set(id, text);
    if (!working) drain();
  }
};
