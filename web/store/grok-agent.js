const ROUTE = "/api/store-agent";
const KEY_PATTERN = /^xai-[A-Za-z0-9_-]{12,252}$/;
const FAILURE_TEXT = {
  key_required: "Enter a valid Grok API key to connect.",
  key_rejected: "Grok rejected this key or its permissions.",
  credits_required: "Check the API balance for this key.",
  rate_limited: "Grok is rate limited. Try again shortly.",
  timed_out: "Grok took too long to respond.",
  invalid_text: "Enter a short message without API credentials.",
  invalid_audio: "Grok returned unusable audio.",
  invalid_intent: "Grok returned an unusable proposal.",
  provider_error: "Grok is currently unavailable.",
  disconnected: "The Grok connection changed before this reply arrived.",
};

export class GrokAgentError extends Error {
  constructor(code) {
    const known = Object.hasOwn(FAILURE_TEXT, code);
    super(known ? FAILURE_TEXT[code] : FAILURE_TEXT.provider_error);
    this.name = "GrokAgentError";
    this.code = known ? code : "provider_error";
  }
}

export function createGrokAgent({ fetchImpl = (...args) => fetch(...args) } = {}) {
  let key = "";
  let connection = new AbortController();

  function updateKey(value) {
    if (key === value) return;
    connection.abort();
    connection = new AbortController();
    key = value;
  }

  async function post(payload, signal) {
    if (!key) throw new GrokAgentError("key_required");
    const active = connection.signal;
    if (signal?.aborted) throw signal.reason;
    const browserSignal = signal && typeof AbortSignal.any === "function" ? AbortSignal.any([signal, active]) : active;
    let response;
    try {
      response = await fetchImpl(ROUTE, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: browserSignal,
        cache: "no-store",
        redirect: "error",
      });
    } catch (error) {
      if (active.aborted) throw new GrokAgentError("disconnected");
      if (signal?.aborted) throw error;
      throw new GrokAgentError("provider_error");
    }
    if (active.aborted) throw new GrokAgentError("disconnected");
    if (signal?.aborted) throw signal.reason;
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new GrokAgentError(body?.code);
    }
    return { response, active };
  }

  return {
    get configured() { return Boolean(key); },
    setKey(value) {
      const candidate = typeof value === "string" ? value.trim() : "";
      if (!KEY_PATTERN.test(candidate)) throw new GrokAgentError("key_required");
      updateKey(candidate);
    },
    clearKey() { updateKey(""); },
    async ask(text, { context, pending, history, signal } = {}) {
      const { response, active } = await post({ kind: "chat", text, context, pending, history }, signal);
      const proposal = await response.json().catch(() => null);
      if (active.aborted) throw new GrokAgentError("disconnected");
      if (signal?.aborted) throw signal.reason;
      if (typeof proposal?.message !== "string" || !proposal.intent || typeof proposal.intent !== "object" || Array.isArray(proposal.intent)) {
        throw new GrokAgentError("invalid_intent");
      }
      return proposal;
    },
    async voice(text, { signal } = {}) {
      const { response, active } = await post({ kind: "voice", text }, signal);
      if (response.headers.get("content-type")?.split(";")[0] !== "audio/mpeg") throw new GrokAgentError("invalid_audio");
      const blob = await response.blob();
      if (active.aborted) throw new GrokAgentError("disconnected");
      if (signal?.aborted) throw signal.reason;
      return blob;
    },
  };
}
