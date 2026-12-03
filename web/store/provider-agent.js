import { assistantProviderNames, identifyAssistantProvider } from "./assistant-provider.js";

const ROUTE = "/api/store-agent";
const FAILURE_TEXT = {
  key_required: "Enter a valid OpenAI API key to connect.",
  key_rejected: "rejected this key or its permissions.",
  credits_required: "Check the API balance for this key.",
  providers_busy: "The configured assistant providers are cooling down. Try again shortly.",
  server_busy: "StockTrace is handling other provider requests. Try again shortly.",
  session_busy: "This tab already has assistant requests in progress. Wait for a reply and try again.",
  rate_limited: "is rate limited. Try again shortly.",
  timed_out: "took too long to respond.",
  invalid_text: "Enter a short message without API credentials.",
  invalid_audio: "returned unusable audio.",
  invalid_intent: "returned an unusable proposal.",
  provider_error: "is currently unavailable.",
  disconnected: "The provider connection changed before this reply arrived.",
  voice_terms_required: "Groq requires the account owner to enable Orpheus English.",
};

const labeledFailures = new Set(["key_rejected", "rate_limited", "timed_out", "invalid_audio", "invalid_intent", "provider_error"]);

export class AssistantProviderError extends Error {
  constructor(code, provider, retryAfter) {
    const recognizedCode = Object.hasOwn(FAILURE_TEXT, code) ? code : "provider_error";
    const label = assistantProviderNames[provider] ?? "The assistant provider";
    super(labeledFailures.has(recognizedCode) ? `${label} ${FAILURE_TEXT[recognizedCode]}` : FAILURE_TEXT[recognizedCode]);
    this.name = "AssistantProviderError";
    this.code = recognizedCode;
    if (/^[1-9]\d{0,2}$/.test(retryAfter ?? "")) this.retryAfterSeconds = Number(retryAfter);
  }
}

export function createProviderAgent({ fetchImpl = (...args) => fetch(...args) } = {}) {
  let key = "";
  let provider = null;
  let managed = false;
  let defaultProvider = null;
  let remoteVoice = false;
  let checkedManaged = false;
  let checkingManaged;
  let connection = new AbortController();
  const session = globalThis.crypto?.randomUUID?.();

  function updateKey(value, nextProvider, useServerKey = false) {
    if (key === value && provider === nextProvider && managed === useServerKey) return;
    connection.abort();
    connection = new AbortController();
    key = value;
    provider = nextProvider;
    managed = useServerKey;
  }

  async function post(payload, signal) {
    const voice = payload.kind === "voice";
    if (voice ? !remoteVoice : !provider) throw new AssistantProviderError("key_required");
    const active = connection.signal;
    const connectedProvider = voice ? null : provider;
    if (signal?.aborted) throw signal.reason;
    const browserSignal = signal && typeof AbortSignal.any === "function" ? AbortSignal.any([signal, active]) : active;
    let response;
    const headers = { "Content-Type": "application/json" };
    if (key && !voice) headers.Authorization = `Bearer ${key}`;
    else if (session) headers["X-StockTrace-Session"] = session;
    try {
      response = await fetchImpl(ROUTE, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        signal: browserSignal,
        cache: "no-store",
        redirect: "error",
      });
    } catch (error) {
      if (active.aborted) throw new AssistantProviderError("disconnected");
      if (signal?.aborted) throw error;
      throw new AssistantProviderError("provider_error", connectedProvider);
    }
    if (active.aborted) throw new AssistantProviderError("disconnected");
    if (signal?.aborted) throw signal.reason;
    const attributed = response.headers.get("X-StockTrace-Provider");
    const actualProvider = Object.hasOwn(assistantProviderNames, attributed) &&
      (voice ? attributed !== "openai" : attributed === connectedProvider)
      ? attributed : connectedProvider;
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new AssistantProviderError(body?.code, actualProvider, response.headers.get("Retry-After"));
    }
    return { response, active, actualProvider };
  }

  function connectManaged() {
    if (checkedManaged) return Promise.resolve();
    if (checkingManaged) return checkingManaged;
    const active = connection.signal;
    checkingManaged = (async () => {
      try {
        const response = await fetchImpl(ROUTE, {
          cache: "no-store", redirect: "error", signal: AbortSignal.timeout(7000),
        });
        if (!response.ok) return;
        const { provider: serverProvider, remoteVoice: serverVoice } = await response.json();
        checkedManaged = serverProvider === null || serverProvider === "openai";
        if (checkedManaged) remoteVoice = serverVoice === true;
        if (checkedManaged && serverProvider) {
          defaultProvider = serverProvider;
          if (!key && !active.aborted) updateKey("", serverProvider, true);
        }
      } catch {
        // A later request can retry when the connection has recovered.
      }
    })().finally(() => { checkingManaged = undefined; });
    return checkingManaged;
  }

  return {
    get configured() { return provider !== null; },
    get provider() { return provider; },
    get managed() { return managed; },
    get defaultProvider() { return defaultProvider; },
    get remoteVoice() { return remoteVoice; },
    connectManaged,
    setKey(value) {
      const candidate = typeof value === "string" ? value.trim() : "";
      const match = identifyAssistantProvider(candidate);
      if (match !== "openai") throw new AssistantProviderError("key_required");
      updateKey(candidate, match);
    },
    clearKey() { updateKey("", defaultProvider, Boolean(defaultProvider)); },
    async ask(text, { context, pending, history, signal } = {}) {
      const { response, active, actualProvider } = await post({ kind: "chat", text, context, pending, history }, signal);
      const proposal = await response.json().catch(() => null);
      if (active.aborted) throw new AssistantProviderError("disconnected");
      if (signal?.aborted) throw signal.reason;
      if (typeof proposal?.message !== "string" || !proposal.intent || typeof proposal.intent !== "object" || Array.isArray(proposal.intent)) {
        throw new AssistantProviderError("invalid_intent", actualProvider);
      }
      return { ...proposal, provider: actualProvider };
    },
    async planWorld(text, { context, history, signal } = {}) {
      const { response, active, actualProvider } = await post({ kind: "world", text, context, history }, signal);
      const proposal = await response.json().catch(() => null);
      if (active.aborted) throw new AssistantProviderError("disconnected");
      if (signal?.aborted) throw signal.reason;
      if (typeof proposal?.message !== "string" || !["plan", "clarify", "answer", "legacy"].includes(proposal.outcome) ||
          proposal.outcome === "plan" && !Array.isArray(proposal.plan?.steps)) {
        throw new AssistantProviderError("invalid_intent", actualProvider);
      }
      return { ...proposal, provider: actualProvider };
    },
    async voice(text, { signal } = {}) {
      const { response, active, actualProvider } = await post({ kind: "voice", text }, signal);
      const expectedType = actualProvider === "groq" ? "audio/wav" : "audio/mpeg";
      if (response.headers.get("content-type")?.split(";")[0] !== expectedType) throw new AssistantProviderError("invalid_audio", actualProvider);
      const blob = await response.blob();
      if (active.aborted) throw new AssistantProviderError("disconnected");
      if (signal?.aborted) throw signal.reason;
      return blob;
    },
  };
}
