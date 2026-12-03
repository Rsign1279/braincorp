import { createHash } from "node:crypto";
import { identifyAssistantProvider } from "../web/store/assistant-provider.js";

const COOLDOWN_LIMIT = 64;
const MAX_ATTEMPTS = 3;
const cooldowns = new Map();

export function providerCandidates(authorization, { serverXaiKey, serverGroqKey, serverFallbackKeys }) {
  // An explicit authorization header is isolated even when it is empty or invalid.
  const xai = typeof serverXaiKey === "string" ? serverXaiKey.trim() : null;
  const groq = typeof serverGroqKey === "string" ? serverGroqKey.trim() : null;
  const extras = typeof serverFallbackKeys === "string" ? serverFallbackKeys.slice(0, 4096).split(/[\s,]+/) : [];
  const secrets = authorization === null
    ? [
        identifyAssistantProvider(xai) === "grok" ? xai : null,
        identifyAssistantProvider(groq) === "groq" ? groq : null,
        ...extras,
      ]
    : [/^Bearer (\S+)$/.exec(authorization)?.[1]];
  return [...new Set(secrets.map(key => typeof key === "string" ? key.trim() : key))]
    .flatMap(key => {
      const provider = identifyAssistantProvider(key);
      return provider ? [{ key, provider }] : [];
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
  return status === 429 ? 30000 : 3000;
}

export function deferCandidate(kind, key, status, retryAfter, now = Date.now()) {
  const id = fingerprint(kind, key);
  cooldowns.delete(id);
  cooldowns.set(id, now + cooldownMs(status, retryAfter, now));
  if (cooldowns.size > COOLDOWN_LIMIT) cooldowns.delete(cooldowns.keys().next().value);
}

export function availableCandidates(candidates, kind, managed, now = Date.now()) {
  if (!managed) return { candidates, retryAfter: 0 };
  let firstReady = Infinity;
  const ready = candidates.filter(({ key }) => {
    const id = fingerprint(kind, key);
    const until = cooldowns.get(id);
    if (!until || until <= now) {
      if (until) cooldowns.delete(id);
      return true;
    }
    firstReady = Math.min(firstReady, until);
    return false;
  });
  return {
    candidates: ready.slice(0, MAX_ATTEMPTS),
    retryAfter: ready.length || !Number.isFinite(firstReady) ? 0 : Math.ceil((firstReady - now) / 1000),
  };
}
