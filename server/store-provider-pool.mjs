import { createHash } from "node:crypto";
import { identifyAssistantProvider } from "../web/store/assistant-provider.js";

const COOLDOWN_LIMIT = 64;
export const MAX_PROVIDER_ATTEMPTS = 3;
const cooldowns = new Map();

export function providerCandidates(authorization, { serverOpenAIKey, serverXaiKey, serverGroqKey, serverFallbackKeys }, kind) {
  // An explicit authorization header is isolated even when it is empty or invalid.
  const xai = typeof serverXaiKey === "string" ? serverXaiKey.trim() : null;
  const groq = typeof serverGroqKey === "string" ? serverGroqKey.trim() : null;
  const openai = typeof serverOpenAIKey === "string" ? serverOpenAIKey.trim() : null;
  const extras = typeof serverFallbackKeys === "string" ? serverFallbackKeys.slice(0, 4096).split(/[\s,]+/) : [];
  const secrets = authorization === null
    ? [
        identifyAssistantProvider(openai) === "openai" ? openai : null,
        identifyAssistantProvider(xai) === "grok" ? xai : null,
        identifyAssistantProvider(groq) === "groq" ? groq : null,
        ...extras,
      ]
    : [/^Bearer (\S+)$/.exec(authorization)?.[1]];
  return [...new Set(secrets.map(key => typeof key === "string" ? key.trim() : key))]
    .flatMap(key => {
      const provider = identifyAssistantProvider(key);
      return provider && (kind === "voice" ? provider !== "openai" : provider === "openai") ? [{ key, provider }] : [];
    }).slice(0, 8);
}

function fingerprint(kind, key) {
  return createHash("sha256").update(kind).update(":").update(key).digest("base64url");
}

export function isRetryableStatus(status) {
  return status === 402 || status === 408 || status === 429 || status >= 500;
}

function cooldownMs(status, retryAfter, now) {
  const seconds = /^\d{1,8}$/.test(retryAfter ?? "") ? Number(retryAfter) * 1000 : NaN;
  const retryDelay = Number.isFinite(seconds) ? seconds : retryAfter ? Date.parse(retryAfter) - now : NaN;
  if (Number.isFinite(retryDelay) && retryDelay >= 0) return Math.max(1000, Math.min(retryDelay, 120000));
  if (status === 402) return 60000;
  if (status === 401 || status === 403) return 120000;
  return status === 429 ? 30000 : 3000;
}

export function deferCandidate(kind, key, status, retryAfter, now = Date.now()) {
  // Invalid credentials affect every operation. An operation's model permissions may differ.
  const id = fingerprint(status === 401 ? "credential" : kind, key);
  const until = Math.max(cooldowns.get(id) ?? 0, now + cooldownMs(status, retryAfter, now));
  cooldowns.delete(id);
  cooldowns.set(id, until);
  if (cooldowns.size > COOLDOWN_LIMIT) cooldowns.delete(cooldowns.keys().next().value);
}

export function availableCandidates(candidates, kind, managed, now = Date.now()) {
  if (!managed) return { candidates, retryAfter: 0 };
  let firstReady = Infinity;
  const ready = candidates.filter(({ key }) => {
    const until = Math.max(...["credential", kind].map(scope => {
      const id = fingerprint(scope, key);
      const expiry = cooldowns.get(id) ?? 0;
      if (expiry && expiry <= now) cooldowns.delete(id);
      return expiry;
    }));
    if (until <= now) return true;
    firstReady = Math.min(firstReady, until);
    return false;
  });
  return {
    candidates: ready.slice(0, MAX_PROVIDER_ATTEMPTS),
    retryAfter: ready.length || !Number.isFinite(firstReady) ? 0 : Math.ceil((firstReady - now) / 1000),
  };
}
