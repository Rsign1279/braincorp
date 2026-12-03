export const assistantProviderNames = { grok: "Grok", groq: "Groq" };
export const GROQ_VOICE_LIMIT = 200;

export function identifyAssistantProvider(key) {
  if (typeof key !== "string") return null;
  if (/^xai-[A-Za-z0-9_-]{12,252}$/.test(key)) return "grok";
  if (/^gsk_[A-Za-z0-9_-]{12,252}$/.test(key)) return "groq";
  return null;
}

export function redactAssistantKeys(text) {
  return text.replace(/\b(?:xai-|gsk_)[A-Za-z0-9_-]{12,}/g, "[redacted API key]");
}

export function isLoopbackHost(host) {
  return ["127.0.0.1", "localhost", "::1", "[::1]"].includes(host);
}
