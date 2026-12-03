import { TtsSession } from "@mintplex-labs/piper-tts-web";

let voice;
let queue = Promise.resolve();
self.onmessage = ({ data: { id, text } }) => {
  queue = queue.then(async () => {
    try {
      voice ??= await TtsSession.create({ voiceId: "en_GB-northern_english_male-medium" });
      const audio = await voice.predict(text);
      self.postMessage({ id, audio });
    } catch {
      self.postMessage({ id, failed: true });
    }
  });
};
