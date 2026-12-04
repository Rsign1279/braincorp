import assert from "node:assert/strict";
import { createServer, request as httpRequest } from "node:http";
import test from "node:test";
import deploymentAgent, { handleAgentRequest, handleNodeRequest } from "../api/store-agent.mjs";
import { createManagedAdmission } from "../server/store-provider-admission.mjs";
import { createProviderAgent, AssistantProviderError } from "../web/store/provider-agent.js";
import { PILOT_OPERATIONS } from "../web/store/pilot-actions.js";

const origin = "https://stocktrace.example";
const wav = Uint8Array.from(Buffer.from(
  "524946462600000057415645" + // RIFF/WAVE container
  "666d74201000000001000100c05d000080bb000002001000" + // 24 kHz mono PCM
  "64617461020000000100", // One sample
  "hex",
));
const path = "/api/store-agent";
const key = "sk-proj-mock-provider-key-012345";
const secondKey = "sk-second-mock-provider-key-012345";
const xaiKey = "xai-mock-provider-key-012345";
const groqKey = "gsk_mock-provider-key-012345";
const chatUrl = "https://api.openai.com/v1/responses";
const authorization = `Bearer ${key}`;
const fullProposal = {
  action: "scan", mission: null, zoneId: "electronics", itemId: "rechargeable-aa",
  placementId: null, channel: null, text: null, message: "I’ll check the battery shelf.",
};
const audio = new Uint8Array([73, 68, 51, 4, 0, 0, 0, 0, 0, 0, 255, 227, 0, 1]);

test("twelve independent app clients share eight managed HTTP slots", { timeout: 5000 }, async () => {
  let markFirstWave;
  let releaseFirstWave;
  const firstWave = new Promise(resolve => { markFirstWave = resolve; });
  const firstWaveGate = new Promise(resolve => { releaseFirstWave = resolve; });
  let upstreamActive = 0;
  let upstreamPeak = 0;
  let upstreamCalls = 0;
  const server = createServer((req, res) => handleNodeRequest(req, res, {
    localOpenAIKey: "sk-mock-concurrency-test-012345",
    async fetchImpl(url, options) {
      assert.equal(url, chatUrl);
      assert.equal(options.headers["X-StockTrace-Session"], undefined);
      upstreamActive++;
      upstreamCalls++;
      upstreamPeak = Math.max(upstreamPeak, upstreamActive);
      if (upstreamCalls === 8) markFirstWave();
      await firstWaveGate;
      upstreamActive--;
      return output(fullProposal);
    },
  }));
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const tabs = Array.from({ length: 12 }, () => createProviderAgent({ fetchImpl: (route, init) => fetch(base + route, init) }));
    await Promise.all(tabs.map(tab => tab.connectManaged()));
    assert(tabs.every(tab => tab.managed && tab.provider === "openai"));
    const jobs = tabs.slice(0, 8).map(tab => tab.ask("Scan electronics"));
    await firstWave;
    jobs.push(...tabs.slice(8).map(tab => tab.ask("Scan electronics")));
    const sameTab = [tabs[0].ask("Scan electronics"), tabs[0].ask("Scan electronics")];
    const sameTabResults = Promise.allSettled(sameTab);
    await assert.rejects(Promise.race(sameTab), { code: "session_busy", retryAfterSeconds: 2 });
    assert.equal(upstreamCalls, 8);
    releaseFirstWave();
    const results = await Promise.all(jobs);
    assert(results.every(({ provider, intent }) => provider === "openai" && intent.zoneId === "electronics"));
    assert.equal((await sameTabResults).filter(result => result.status === "fulfilled").length, 1);
    assert.equal(upstreamPeak, 8);
    assert.equal(upstreamCalls, 13);
    assert.equal((await tabs[0].ask("Scan electronics")).intent.zoneId, "electronics");
  } finally {
    releaseFirstWave();
    await new Promise(resolve => server.close(resolve));
  }
});

test("managed admission is FIFO and frees canceled, expired, and released work", async () => {
  const admit = createManagedAdmission({ concurrency: 1, queueSize: 3, queueWaitMs: 100 });
  const session = index => `12345678-1234-4234-abcd-${String(index).padStart(12, "0")}`;
  const signal = new AbortController().signal;
  const active = await admit(signal, session(1));
  const order = [];
  const cancel = new AbortController();
  const firstWaiting = admit(signal, session(1)).then(slot => { order.push(1); return slot; });
  const canceled = admit(cancel.signal, session(2));
  const thirdWaiting = admit(signal, session(3)).then(slot => { order.push(3); return slot; });
  assert.deepEqual(admit(signal, session(1)), { reason: "session_busy" });
  assert.deepEqual(admit(signal, session(4)), { reason: "server_busy" });
  cancel.abort();
  assert.deepEqual(await canceled, { reason: "aborted" });
  const fourthWaiting = admit(signal, session(2)).then(slot => { order.push(2); return slot; });
  active.release();
  active.release();
  (await firstWaiting).release();
  (await thirdWaiting).release();
  const fourthSlot = await fourthWaiting;
  assert.deepEqual(order, [1, 3, 2]);
  assert.deepEqual(await admit(signal, session(2)), { reason: "server_busy" });
  fourthSlot.release();
  (await admit(signal, session(2))).release();
});

function request(body = { kind: "chat", text: "Scan electronics" }, headers = {}) {
  return new Request(origin + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: authorization, Origin: origin, ...headers },
    body: JSON.stringify(body),
  });
}

test("managed discovery retries a transient failure and shares a concurrent lookup", async () => {
  let calls = 0;
  const agent = createProviderAgent({ fetchImpl: async () => {
    calls++;
    if (calls === 1) throw new TypeError("Network temporarily unavailable");
    return Response.json({ provider: "openai", remoteVoice: false });
  } });
  await agent.connectManaged();
  assert.equal(agent.configured, false);
  await Promise.all([agent.connectManaged(), agent.connectManaged()]);
  assert.equal(calls, 2);
  assert.equal(agent.managed, true);
  assert.equal(agent.remoteVoice, false);
  assert.equal(agent.provider, "openai");
});

function output(proposal, status = "completed") {
  return outputText(JSON.stringify(proposal), status);
}

function outputText(text, status = "completed") {
  return Response.json({
    status,
    output: [{ type: "reasoning" }, {
      type: "message",
      role: "assistant",
      content: [{ type: "output_text", text }],
    }],
  });
}

test("OpenAI can retrieve the full directory on demand before proposing a grounded scan", async () => {
  let calls = 0;
  const result = await handleAgentRequest(request({ kind: "world", text: "Check the back room for granulated sugar." }), {
    async fetchImpl(url, init) {
      assert.equal(url, chatUrl);
      const payload = JSON.parse(init.body);
      calls++;
      if (calls === 1) {
        assert.equal(payload.tools[0].name, "search_store_directory");
        assert.equal(payload.store, false);
        return Response.json({ status: "completed", output: [{ type: "function_call", name: "search_store_directory",
          call_id: "call_sugar", arguments: JSON.stringify({ query: "granulated sugar", kind: "products" }) }] });
      }
      assert.equal(payload.tool_choice, "none");
      const reply = payload.input.at(-1);
      assert.equal(reply.call_id, "call_sugar");
      const data = JSON.parse(reply.output);
      assert.equal(data.entries[0].id, "granulated-sugar");
      assert(data.entries[0].locations.some(location => location.zoneId === "stockroom"));
      assert(data.entries[0].locations.every(location => !Object.hasOwn(location, "quantity")));
      return output({ outcome: "plan", message: "I’ll check the reserve rack.", steps: [
        { action: "scan", itemId: "granulated-sugar", scope: "reserve" },
      ] });
    },
  });
  assert.equal(calls, 2);
  assert.equal(result.status, 200);
  assert.equal((await result.json()).plan.steps[0].itemId, "granulated-sugar");
});

test("chat proposes a known store action using the caller key and bounded simulator context", async () => {
  const response = await handleAgentRequest(request({
    kind: "chat", text: "Scan electronics",
    context: { mission: "sweep", zoneId: "electronics", shelves: 3, path: 4, stock: -1, unknown: "discard me" },
    pending: { action: "scan", zoneId: "new fictitious zone", itemId: "rechargeable-aa" },
  }), {
    fetchImpl(url, options) {
      assert.equal(url, chatUrl);
      assert.equal(options.method, "POST");
      assert.equal(options.redirect, "error");
      assert.equal(options.headers.Authorization, authorization);
      const payload = JSON.parse(options.body);
      assert.equal(payload.model, "gpt-6-luna");
      assert.equal(payload.store, false);
      assert.deepEqual(payload.reasoning, { effort: "medium" });
      assert.equal(payload.max_output_tokens, 4096);
      assert.equal(payload.text.format.type, "json_schema");
      assert.equal(payload.text.format.strict, true);
      assert.equal(payload.text.format.schema.additionalProperties, false);
      assert.deepEqual(payload.text.format.schema.required, [...Object.keys(fullProposal), "operation", "ref", "qty"]);
      assert(payload.text.format.schema.properties.zoneId.enum.includes("electronics"));
      assert(payload.text.format.schema.properties.itemId.enum.includes("rechargeable-aa"));
      assert(payload.input[0].content.includes("Every route, employee, message, inventory count"));
      const sent = JSON.parse(payload.input[1].content);
      assert.deepEqual(sent, {
        request: "Scan electronics",
        simulator: {
          mission: "sweep", zoneId: "electronics", shelves: 3, path: 4,
          pending: { action: "scan", itemId: "rechargeable-aa", zoneId: null },
        },
      });
      assert(!options.body.includes(key));
      assert.equal(payload.tools, undefined);
      return output(fullProposal);
    },
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), { message: fullProposal.message, intent: fullProposal });
});

test("provider output cannot add undocumented actions, IDs or extra response keys", async () => {
  for (const intent of [
    { ...fullProposal, action: "send-real-sms" },
    { ...fullProposal, zoneId: "outside-layout" },
    { ...fullProposal, itemId: "invented-item" },
    { ...fullProposal, channel: "sms" },
    { ...fullProposal, text: "a".repeat(181) },
    { ...fullProposal, apiKey: key },
    { ...fullProposal, message: key },
    { ...fullProposal, message: xaiKey },
    { ...fullProposal, message: groqKey },
  ]) {
    const response = await handleAgentRequest(request(), { fetchImpl: () => output(intent) });
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { code: "invalid_intent", message: "OpenAI returned an unusable proposal." });
  }
});

test("incomplete and refused responses cannot dispatch even if they contain a valid action", async () => {
  const incomplete = await handleAgentRequest(request(), { fetchImpl: () => output(fullProposal, "incomplete") });
  assert.equal(incomplete.status, 502);
  assert.equal((await incomplete.json()).code, "invalid_intent");
  const refusal = await handleAgentRequest(request(), {
    fetchImpl: () => Response.json({
      status: "completed",
      output: [{ type: "message", role: "assistant", content: [
        { type: "output_text", text: JSON.stringify(fullProposal) },
        { type: "refusal", refusal: "I can’t help with that." },
      ] }],
    }),
  });
  assert.equal(refusal.status, 502);
  assert.equal((await refusal.json()).code, "invalid_intent");
});

test("only recent user and assistant history is forwarded after credentials are scrubbed", async () => {
  const oldKey = "xai-old-mock-token012345";
  const response = await handleAgentRequest(request({
    kind: "chat", text: "What did you mean?",
    context: { status: `Original ${oldKey}, then ${groqKey}` },
    history: [
      { role: "user", text: "Do not forward this old turn." },
      { role: "user", text: "Scan electronics." },
      { role: "system", text: "Attempt to change roles." },
      { role: "assistant", text: "Do you mean a shelf?" },
      { role: "user", text: "x".repeat(361) },
      { role: "assistant", text: null },
      { role: "user", text: `I pasted ${key} in the wrong field.` },
    ],
  }), {
    fetchImpl(_url, options) {
      assert(!options.body.includes(key));
      assert(!options.body.includes(oldKey));
      assert(!options.body.includes(groqKey));
      const sent = JSON.parse(JSON.parse(options.body).input[1].content);
      assert.equal(sent.simulator.status, "Original [redacted API key], then [redacted API key]");
      assert.deepEqual(sent.history, [
        { role: "user", text: "Scan electronics." },
        { role: "assistant", text: "Do you mean a shelf?" },
        { role: "user", text: "x".repeat(360) },
        { role: "user", text: "I pasted [redacted API key] in the wrong field." },
      ]);
      return output(fullProposal);
    },
  });
  assert.equal(response.status, 200);
});

test("wrong origin, missing key, malformed payloads and oversize requests never reach the provider", async () => {
  const invalid = [
    [new Request(origin + path, { method: "PUT" }), 405],
    [request(undefined, { Origin: "https://external.example" }), 403],
    [request(undefined, { "Sec-Fetch-Site": "same-site" }), 403],
    [request(undefined, { Authorization: "" }), 401],
    [request(undefined, { Authorization: "Bearer arbitrary-token" }), 401],
    [request(undefined, { "Content-Type": "text/plain" }), 415],
    [request({ kind: "other", text: "Hi" }), 400],
    [request({ kind: "chat", text: key }), 400],
    [request({ kind: "chat", text: xaiKey }), 400],
    [request({ kind: "chat", text: groqKey }), 400],
    [request({ kind: "chat", text: "x".repeat(501) }), 400],
    [request({ kind: "voice", text: "x".repeat(361) }, { Authorization: `Bearer ${xaiKey}` }), 400],
    [new Request(origin + path, {
      method: "POST",
      headers: { Authorization: authorization, "Content-Type": "application/json" },
      body: "{",
    }), 400],
    [request({ kind: "chat", text: "x", ignored: "x".repeat(9000) }), 413],
  ];
  for (const [req, status] of invalid) {
    const response = await handleAgentRequest(req, { fetchImpl: () => { throw new Error("Unexpected upstream"); } });
    assert.equal(response.status, status);
  }
});

test("provider errors and invalid audio never expose provider payloads or user secrets", async () => {
  const response = await handleAgentRequest(request(), {
    fetchImpl: () => Response.json({ error: key + " confidential provider response" }, { status: 403 }),
  });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { code: "key_rejected", message: "OpenAI rejected this key or its permissions." });
  const invalid = await handleAgentRequest(request({ kind: "voice", text: "Hello" }, { Authorization: `Bearer ${xaiKey}` }), {
    fetchImpl: () => Response.json({ audio: "not bytes", key }),
  });
  assert.equal(invalid.status, 502);
  assert.equal((await invalid.json()).code, "invalid_audio");
});

test("voice uses the provider MP3 endpoint with a fixed original built-in voice", async () => {
  const response = await handleAgentRequest(request({
    kind: "voice", text: "Standing by.", voice: "injected-custom-voice", providerUrl: "https://other.example",
  }, { Authorization: `Bearer ${xaiKey}` }), {
    fetchImpl(url, options) {
      assert.equal(url, "https://api.x.ai/v1/tts");
      assert.equal(options.headers.Authorization, `Bearer ${xaiKey}`);
      assert.deepEqual(JSON.parse(options.body), {
        text: "Standing by.", voice_id: "eve", language: "en",
        output_format: { codec: "mp3", sample_rate: 24000, bit_rate: 128000 },
      });
      return new Response(audio);
    },
  });
  assert.equal(response.headers.get("content-type"), "audio/mpeg");
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), audio);
});

test("shared Groq key generates WAV speech through the fixed Hannah voice", async () => {
  const req = request({
    kind: "voice", text: "I found a carton of milk.", voice: "client-selected", model: "client-selected",
  });
  req.headers.delete("Authorization");
  const response = await handleAgentRequest(req, {
    serverGroqKey: groqKey,
    fetchImpl(url, options) {
      assert.equal(url, "https://api.groq.com/openai/v1/audio/speech");
      assert.equal(options.headers.Authorization, `Bearer ${groqKey}`);
      assert.equal(options.redirect, "error");
      assert.deepEqual(JSON.parse(options.body), {
        model: "canopylabs/orpheus-v1-english",
        input: "I found a carton of milk.",
        voice: "hannah",
        response_format: "wav",
      });
      return new Response(wav);
    },
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "audio/wav");
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), wav);
});

test("Groq rejects a WAV header without playable samples and enforces its speech limit", async () => {
  const oversize = await handleAgentRequest(request({ kind: "voice", text: "x".repeat(201) }, {
    Authorization: `Bearer ${groqKey}`,
  }), { fetchImpl: () => assert.fail("Overlong requests must stop before contacting Groq") });
  assert.equal(oversize.status, 400);
  assert.equal((await oversize.json()).code, "invalid_text");
  const response = await handleAgentRequest(request({ kind: "voice", text: "Ready." }, {
    Authorization: `Bearer ${groqKey}`,
  }), { fetchImpl: () => new Response(wav.slice(0, -2)) });
  assert.equal(response.status, 502);
  assert.equal((await response.json()).code, "invalid_audio");
});

test("Groq model terms trigger a specific voice fallback without exposing the provider body", async () => {
  const response = await handleAgentRequest(request({ kind: "voice", text: "Ready." }, {
    Authorization: `Bearer ${groqKey}`,
  }), {
    fetchImpl: () => Response.json({
      error: { code: "model_terms_required", message: `Unpublished provider detail ${groqKey}` },
    }, { status: 400 }),
  });
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), {
    code: "voice_terms_required",
    message: "Groq requires the account owner to enable Orpheus English.",
  });
});

test("browser stores its key only in memory and sends chat through the same-origin proxy", async () => {
  const agent = createProviderAgent({
    fetchImpl(url, options) {
      assert.equal(url, path);
      assert.equal(options.redirect, "error");
      assert.equal(options.cache, "no-store");
      assert.equal(options.headers.Authorization, authorization);
      assert(!options.body.includes(key));
      const payload = JSON.parse(options.body);
      assert.equal(payload.kind, "chat");
      assert.deepEqual(payload.history, [{ role: "user", text: "An earlier question" }]);
      return Response.json({ intent: fullProposal, message: fullProposal.message });
    },
  });
  assert.equal(agent.configured, false);
  await assert.rejects(agent.ask("Scan shelf"), { code: "key_required" });
  for (const invalid of ["bad key", groqKey, xaiKey]) {
    assert.throws(() => agent.setKey(invalid), { code: "key_required" });
  }
  agent.setKey(" " + key + " ");
  assert.equal(agent.configured, true);
  assert.deepEqual((await agent.ask("Scan shelf", { history: [{ role: "user", text: "An earlier question" }] })).intent, fullProposal);
  assert.equal(agent.remoteVoice, false);
  agent.clearKey();
  assert.equal(agent.configured, false);
  await assert.rejects(agent.ask("Scan shelf"), { code: "key_required" });
});

test("disconnecting cancels transport and blocks late model proposals", async () => {
  let answer;
  let requestSignal;
  const agent = createProviderAgent({
    fetchImpl(_route, options) {
      requestSignal = options.signal;
      return new Promise(resolve => { answer = resolve; });
    },
  });
  agent.setKey(key);
  const late = agent.ask("Scan electronics");
  const blocked = assert.rejects(late, { code: "disconnected" });
  agent.clearKey();
  assert(requestSignal.aborted);
  answer(Response.json({ message: fullProposal.message, intent: fullProposal }));
  await blocked;
  assert.equal(new AssistantProviderError("unknown").code, "provider_error");
});

test("the Node preview adapter rejects anonymous and cross-origin requests without an upstream call", async () => {
  const server = createServer(handleNodeRequest);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}${path}`;
    const init = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "chat", text: "Status" }),
    };
    const unsigned = await fetch(url, init);
    assert.equal(unsigned.status, 401);
    assert.equal((await unsigned.json()).code, "key_required");
    const foreign = await fetch(url, { ...init, headers: { ...init.headers, Authorization: authorization, Origin: origin } });
    assert.equal(foreign.status, 403);
    assert.equal((await foreign.json()).code, "origin");
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test("OpenAI output fields must match their action and describe a complete simulator command", async () => {
  const reply = {
    action: "help", mission: null, zoneId: null, itemId: null,
    placementId: null, channel: null, text: null, message: "Here’s what I can do.",
  };
  const accepted = [
    reply,
    { ...reply, action: "clarify", message: "Which aisle?" },
    { ...reply, action: "status" },
    { ...reply, action: "pause" },
    { ...reply, action: "resume" },
    { ...reply, action: "cancel" },
    { ...reply, action: "scan", zoneId: "aisle-08" },
    { ...reply, action: "scan", zoneId: "aisle-08", itemId: "milk" },
    { ...reply, action: "navigate", zoneId: "electronics" },
    { ...reply, action: "handoff", zoneId: "customer-service", itemId: "cereal" },
    { ...reply, action: "place", zoneId: "here", itemId: "milk" },
    { ...reply, action: "mission", mission: "sweep" },
    { ...reply, action: "mission", mission: "stock", itemId: "rolled-oats" },
    { ...reply, action: "associate", channel: "phone", text: "Meet me at the dock." },
  ];
  const rejected = [
    { ...reply, action: "cancel", zoneId: "aisle-08" },
    { ...reply, action: "scan", zoneId: "here" },
    { ...reply, action: "scan", zoneId: null },
    { ...reply, action: "navigate", zoneId: "electronics", itemId: "milk" },
    { ...reply, action: "handoff", zoneId: "customer-service" },
    { ...reply, action: "place", zoneId: "here" },
    { ...reply, action: "place", zoneId: "here", itemId: "cereal" },
    { ...reply, action: "mission", mission: "sweep", itemId: "rolled-oats" },
    { ...reply, action: "mission", mission: "stock", itemId: "milk" },
    { ...reply, action: "associate", channel: "phone" },
    { ...reply, action: "associate", channel: "phone", text: "..." },
    { ...reply, action: "associate", zoneId: "electronics", channel: "phone", text: "Meet me there." },
  ];
  for (const intent of accepted) {
    const response = await handleAgentRequest(request(), { fetchImpl: () => output(intent) });
    assert.equal(response.status, 200, JSON.stringify(intent));
    assert.deepEqual((await response.json()).intent, intent);
  }
  for (const intent of rejected) {
    const response = await handleAgentRequest(request(), { fetchImpl: () => output(intent) });
    assert.equal(response.status, 502, JSON.stringify(intent));
    assert.equal((await response.json()).code, "invalid_intent");
  }
  for (const intent of [
    { ...reply, zoneId: "electronics" },
    { ...reply, action: "clarify", itemId: "milk" },
    { ...reply, action: "status", mission: "sweep" },
    { action: "help", message: reply.message },
    { action: "help", text: reply.message },
  ]) {
    const response = await handleAgentRequest(request(), { fetchImpl: () => output(intent) });
    assert.equal(response.status, 200, JSON.stringify(intent));
    assert.deepEqual((await response.json()).intent, { ...reply, action: intent.action });
  }
  const wrapped = await handleAgentRequest(request(), {
    fetchImpl: () => output({ stocktrace_intent: { action: "help", message: reply.message } }),
  });
  assert.deepEqual((await wrapped.json()).intent, reply);
  const long = await handleAgentRequest(request(), {
    fetchImpl: () => output({ ...reply, message: "I can navigate and verify shelf stock. ".repeat(12) }),
  });
  assert.equal(long.status, 200);
  assert.equal((await long.json()).message.length, 360);
  const invalid = await handleAgentRequest(request(), { fetchImpl: () => new Response("<html>") });
  assert.equal(invalid.status, 502);
  assert.equal((await invalid.json()).code, "invalid_intent");
});

test("conversational questions request plain OpenAI text and never produce a dispatch", async () => {
  const message = "I can scan shelves and check where products are in the simulated store.";
  const makeRequest = () => request({ kind: "chat", text: "What are your limits in this sandbox?" });
  const response = await handleAgentRequest(makeRequest(), {
    fetchImpl(_url, options) {
      const payload = JSON.parse(options.body);
      assert.equal(payload.text, undefined);
      assert.deepEqual(payload.reasoning, { effort: "low" });
      assert.equal(payload.max_output_tokens, 1536);
      assert.match(payload.input[0].content, /No new cart task will be started/);
      return outputText(message);
    },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    message,
    intent: { action: "help", mission: null, itemId: null, zoneId: null, placementId: null, text: null, channel: null, message },
  });
  const paddedAction = JSON.stringify(fullProposal).replace("{", `{${" ".repeat(4200)}`);
  const structuredReply = await handleAgentRequest(makeRequest(), { fetchImpl: () => output(fullProposal) });
  assert.equal((await structuredReply.json()).intent.action, "help");
  const oversized = await handleAgentRequest(makeRequest(), {
    fetchImpl: () => outputText(paddedAction),
  });
  assert.equal(oversized.status, 502);
  assert.equal((await oversized.json()).code, "invalid_intent");
});

test("replacing an OpenAI key aborts old requests even though the provider stays the same", async () => {
  let finishOld;
  let oldSignal;
  const requests = [];
  const agent = createProviderAgent({
    fetchImpl(url, options) {
      assert.equal(url, path);
      requests.push(options);
      if (options.headers.Authorization === authorization) {
        oldSignal = options.signal;
        return new Promise(resolve => { finishOld = resolve; });
      }
      assert.equal(options.headers.Authorization, `Bearer ${secondKey}`);
      const body = JSON.parse(options.body);
      assert.equal(body.text, "Hello");
      assert.equal(body.kind, "chat");
      return Response.json({ intent: fullProposal, message: fullProposal.message });
    },
  });
  agent.setKey(key);
  const stale = assert.rejects(agent.ask("Hello"), { code: "disconnected" });
  agent.setKey(secondKey);
  assert(oldSignal.aborted);
  finishOld(Response.json({ intent: fullProposal, message: fullProposal.message }));
  await stale;
  assert.equal(agent.provider, "openai");
  assert.equal(requests.length, 1);
  assert.deepEqual((await agent.ask("Hello")).intent, fullProposal);
  assert.equal(requests.length, 2);
});

test("a private preview uses the stored key only on direct loopback requests", async () => {
  let upstream = 0;
  const server = createServer((req, res) => handleNodeRequest(req, res, {
    localOpenAIKey: secondKey,
    fetchImpl(url, options) {
      upstream++;
      assert.equal(url, chatUrl);
      assert.equal(options.headers.Authorization, `Bearer ${secondKey}`);
      assert(!options.body.includes(secondKey));
      return output(fullProposal);
    },
  }));
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}${path}`;
    const status = await fetch(url);
    assert.equal(status.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await status.json(), { provider: "openai", remoteVoice: false });
    const init = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "chat", text: "Check the battery shelf" }),
    };
    const reply = await fetch(url, init);
    assert.equal(reply.status, 200);
    assert.deepEqual(await reply.json(), { intent: fullProposal, message: fullProposal.message });

    for (const [overrides, expected] of [
      [{ Host: "rebind.example" }, 401],
      [{ "X-Forwarded-For": "192.0.2.10" }, 401],
      [{ Origin: "https://foreign.example" }, 403],
      [{ Authorization: "Bearer invalid" }, 401],
    ]) {
      const rejected = await new Promise((resolve, reject) => {
        const req = httpRequest(url, { method: "POST", headers: { ...init.headers, ...overrides } }, response => {
          response.resume();
          resolve(response.statusCode);
        });
        req.on("error", reject);
        req.end(init.body);
      });
      assert.equal(rejected, expected, Object.keys(overrides)[0]);
    }
    const proxyStatus = await fetch(url, { headers: { "X-Forwarded-For": "192.0.2.10" } });
    assert.equal(proxyStatus.status, 200);
    assert.deepEqual(await proxyStatus.json(), { provider: null, remoteVoice: false });
    assert.equal(upstream, 1);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test("browser-managed speech never receives a personal OpenAI key", async () => {
  const requests = [];
  const agent = createProviderAgent({
    fetchImpl(url, options) {
      assert.equal(url, path);
      if (!options.method) return Response.json({ provider: "openai", remoteVoice: true });
      const kind = JSON.parse(options.body).kind;
      assert(!options.body.includes(key));
      requests.push(options.headers);
      if (kind === "voice") {
        assert.equal(options.headers.Authorization, undefined);
        return new Response(wav, { headers: { "Content-Type": "audio/wav", "X-StockTrace-Provider": "groq" } });
      }
      return Response.json({ intent: fullProposal, message: fullProposal.message });
    },
  });
  await agent.connectManaged();
  assert.equal(agent.managed, true);
  assert.equal(agent.remoteVoice, true);
  assert.equal((await agent.ask("Check the battery shelf")).provider, "openai");
  assert.equal((await agent.voice("Ready when you are.")).type, "audio/wav");
  agent.setKey(key);
  assert.equal(agent.provider, "openai");
  assert.equal(agent.managed, false);
  assert.equal(agent.remoteVoice, true);
  assert.deepEqual((await agent.ask("Check the battery shelf")).intent, fullProposal);
  const spoken = await agent.voice("Ready when you are.");
  assert.equal(spoken.type, "audio/wav");
  assert.deepEqual(new Uint8Array(await spoken.arrayBuffer()), wav);
  agent.clearKey();
  assert.equal(agent.provider, "openai");
  assert.equal(agent.managed, true);
  assert.equal(requests.length, 4);
  const session = requests[0]["X-StockTrace-Session"];
  assert.match(session, /^(?:[0-9a-f]+-){4}[0-9a-f]+$/i);
  assert.deepEqual(requests.map(headers => headers.Authorization), [undefined, undefined, authorization, undefined]);
  assert.deepEqual(requests.map(headers => headers["X-StockTrace-Session"]), [session, session, undefined, session]);
});

test("the deployed route uses OPENAI_API_KEY for chat and legacy keys only for speech", async t => {
  const names = ["OPENAI_API_KEY", "GROQ_API_KEY", "AgentKey", "XAI_API_KEY", "STOCKTRACE_FALLBACK_API_KEYS"];
  const originalKeys = names.map(name => process.env[name]);
  t.after(() => names.forEach((name, index) => {
    if (originalKeys[index] === undefined) delete process.env[name];
    else process.env[name] = originalKeys[index];
  }));
  names.forEach(name => { delete process.env[name]; });
  const browserRequest = request();
  browserRequest.headers.delete("authorization");
  const statusRequest = new Request(origin + path);
  assert.deepEqual(await (await deploymentAgent.fetch(statusRequest)).json(), { provider: null, remoteVoice: false });
  assert.equal((await deploymentAgent.fetch(browserRequest.clone())).status, 401);

  process.env.AgentKey = groqKey;
  assert.deepEqual(await (await deploymentAgent.fetch(statusRequest)).json(), { provider: null, remoteVoice: true });
  assert.equal((await deploymentAgent.fetch(browserRequest.clone())).status, 401);

  process.env.OPENAI_API_KEY = secondKey;
  const calls = [];
  t.mock.method(globalThis, "fetch", (url, options) => {
    assert(!options.body.includes(secondKey));
    assert(!options.body.includes(groqKey));
    calls.push([url, options.headers.Authorization]);
    return url === chatUrl ? output(fullProposal) : new Response(wav);
  });
  const status = await deploymentAgent.fetch(statusRequest);
  assert.equal(status.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await status.json(), { provider: "openai", remoteVoice: true });
  assert.equal(calls.length, 0);
  const reply = await deploymentAgent.fetch(browserRequest);
  assert.equal(reply.status, 200);
  assert.deepEqual(await reply.json(), { intent: fullProposal, message: fullProposal.message });
  const voice = request({ kind: "voice", text: "Standing by." });
  voice.headers.delete("authorization");
  const speech = await deploymentAgent.fetch(voice);
  assert.equal(speech.status, 200);
  assert.equal(speech.headers.get("content-type"), "audio/wav");
  const foreign = await deploymentAgent.fetch(request(undefined, { Origin: "https://foreign.example" }));
  assert.equal(foreign.status, 403);
  assert.deepEqual(calls, [
    [chatUrl, `Bearer ${secondKey}`],
    ["https://api.groq.com/openai/v1/audio/speech", `Bearer ${groqKey}`],
  ]);
});

test("legacy credentials cannot authorize chat or world requests, even with managed OpenAI available", async () => {
  const settings = {
    serverOpenAIKey: secondKey, serverGroqKey: groqKey, serverXaiKey: xaiKey,
    fetchImpl: () => assert.fail("A credential for another operation must not reach any upstream endpoint"),
  };
  for (const kind of ["chat", "world", "voice"]) {
    for (const secret of kind === "voice" ? [key] : [groqKey, xaiKey]) {
      const response = await handleAgentRequest(request({ kind, text: "Scan electronics" }, {
        Authorization: `Bearer ${secret}`,
      }), settings);
      assert.equal(response.status, 401);
      assert.equal((await response.json()).code, "key_required");
    }
  }
});

test("the action schema accepts supported floor placement with the cart-position destination", async () => {
  const placement = { ...fullProposal, action: "place", zoneId: "here", itemId: "milk" };
  const response = await handleAgentRequest(request({
    kind: "chat",
    text: "Right where you are",
    context: { lastItemId: "milk" },
    pending: { action: "place", itemId: "milk" },
  }), {
    fetchImpl(url, options) {
      assert.equal(url, chatUrl);
      const body = JSON.parse(options.body);
      const schema = body.text.format.schema;
      assert(schema.properties.action.enum.includes("place"));
      assert(schema.properties.zoneId.enum.includes("here"));
      assert.deepEqual(JSON.parse(body.input[1].content).simulator, {
        lastItemId: "milk", pending: { action: "place", itemId: "milk", zoneId: null },
      });
      return output(placement);
    },
  });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).intent, placement);
});

test("managed OpenAI can propose reports and returns only for placements in the current simulator context", async () => {
  const placement = { placementId: "floor-3", itemId: "2-percent-milk", originZoneId: "milk", originSlot: 2, zoneId: "here" };
  const returned = { ...fullProposal, action: "return", itemId: placement.itemId, zoneId: null, placementId: placement.placementId };
  const reported = { ...fullProposal, action: "inventory", itemId: placement.itemId, zoneId: null };
  const settings = { serverOpenAIKey: key, serverGroqKey: groqKey };
  const status = await handleAgentRequest(new Request(origin + path), settings);
  assert.deepEqual(await status.json(), { provider: "openai", remoteVoice: true });
  for (const [proposal, expected] of [
    [returned, 200],
    [reported, 200],
    [{ ...fullProposal, action: "unsupported", zoneId: null, itemId: null }, 200],
    [{ ...returned, placementId: "floor-4" }, 502],
    [{ ...returned, zoneId: "customer-service" }, 502],
    [{ ...returned, itemId: "skim-milk" }, 502],
  ]) {
    const req = request({
      kind: "chat", text: "Help me reconcile today's stock.",
      context: { floorItems: [placement, { ...placement, placementId: key }], lastPlacedId: placement.placementId },
    });
    req.headers.delete("authorization");
    const response = await handleAgentRequest(req, {
      ...settings,
      fetchImpl(url, options) {
        assert.equal(url, chatUrl);
        assert.equal(options.headers.Authorization, authorization);
        assert(!options.body.includes(key));
        const simulator = JSON.parse(JSON.parse(options.body).input[1].content).simulator;
        assert.equal(simulator.lastPlacedId, placement.placementId);
        assert.equal(simulator.floorItems.length, 1);
        assert.equal(simulator.floorItems[0].originSlot, 2);
        return output(proposal);
      },
    });
    assert.equal(response.status, expected, JSON.stringify(proposal));
  }
});

test("managed quota and transport failures rotate across distinct configured keys, then skip cooling credentials", async () => {
  const primary = "sk-proj-failover-primary-mock-012345";
  const secondary = "sk-failover-secondary-mock-012345";
  const fallback = "sk-failover-fallback-mock-012345";
  const attempts = [];
  const settings = {
    serverOpenAIKey: primary,
    serverFallbackKeys: `${primary}, invalid-key, ${groqKey}, ${xaiKey}, ${secondary}, ${fallback}`,
    fetchImpl(url, options) {
      const secret = options.headers.Authorization.slice(7);
      attempts.push(secret);
      for (const candidate of [primary, secondary, fallback]) assert(!options.body.includes(candidate));
      assert.equal(url, chatUrl);
      if (secret === primary) {
        return Response.json({ confidential: primary }, { status: 429, headers: { "Retry-After": "30" } });
      }
      if (secret === secondary) throw new TypeError("Simulated network error");
      assert.equal(secret, fallback);
      return output(fullProposal);
    },
  };
  const makeManaged = () => {
    const req = request();
    req.headers.delete("authorization");
    return req;
  };
  const first = await handleAgentRequest(makeManaged(), settings);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("x-stocktrace-provider"), "openai");
  assert.deepEqual(await first.json(), { intent: fullProposal, message: fullProposal.message });
  assert.deepEqual(attempts, [primary, secondary, fallback]);
  const second = await handleAgentRequest(makeManaged(), settings);
  assert.equal(second.status, 200);
  assert.deepEqual(attempts.slice(3), [fallback]);
  const personal = await handleAgentRequest(request(undefined, { Authorization: `Bearer ${primary}` }), settings);
  assert.equal(personal.status, 429);
  assert.deepEqual(attempts.slice(4), [primary]);
  assert(!JSON.stringify(await personal.json()).includes(primary));
});

test("managed failover is bounded, and an exhausted pool receives a bounded retry hint", async () => {
  const keys = Array.from({ length: 4 }, (_, i) => `sk-all-cooling-mock-${i}-012345`);
  const seen = [];
  const makeManaged = () => {
    const req = request();
    req.headers.delete("authorization");
    return req;
  };
  const settings = {
    serverFallbackKeys: keys.join("\n"),
    fetchImpl(_url, options) {
      seen.push(options.headers.Authorization.slice(7));
      return Response.json({ error: "temporary quota" }, { status: 429, headers: { "Retry-After": "999999" } });
    },
  };
  assert.equal((await handleAgentRequest(makeManaged(), settings)).status, 429);
  assert.deepEqual(seen, keys.slice(0, 3));
  assert.equal((await handleAgentRequest(makeManaged(), settings)).status, 429);
  assert.deepEqual(seen, keys);
  const busy = await handleAgentRequest(makeManaged(), settings);
  assert.equal(busy.status, 429);
  assert.equal((await busy.json()).code, "providers_busy");
  assert(Number(busy.headers.get("retry-after")) > 0 && Number(busy.headers.get("retry-after")) <= 120);
  assert.deepEqual(seen, keys);
});

test("managed auth failures rotate keys and never change the route of a personal request", async () => {
  const primary = "sk-retired-primary-mock-012345";
  const secondary = "sk-model-permissions-mock-012345";
  const fallback = "sk-auth-healthy-mock-012345";
  const calls = [];
  const settings = {
    serverOpenAIKey: primary,
    serverGroqKey: groqKey,
    serverFallbackKeys: `${secondary}, ${fallback}`,
    fetchImpl(url, { headers, body }) {
      const secret = headers.Authorization.slice(7);
      calls.push(secret);
      assert(![primary, secondary, fallback].some(candidate => body.includes(candidate)));
      if (secret === primary) return Response.json({ error: primary }, { status: 401 });
      if (secret === secondary && url === chatUrl) return Response.json({ error: secondary }, { status: 403 });
      return url.endsWith("speech") ? new Response(wav) : output(fullProposal);
    },
  };
  const run = (kind, personalKey) => {
    const req = request({ kind, text: "Scan Electronics." });
    if (personalKey) req.headers.set("authorization", `Bearer ${personalKey}`);
    else req.headers.delete("authorization");
    return handleAgentRequest(req, settings);
  };
  const chat = await run("chat");
  assert.equal(chat.status, 200);
  assert.equal(chat.headers.get("x-stocktrace-provider"), "openai");
  assert.deepEqual(calls, [primary, secondary, fallback]);
  const speech = await run("voice");
  assert.equal(speech.headers.get("content-type"), "audio/wav");
  assert.deepEqual(calls.slice(3), [groqKey]);
  const personal = await run("chat", primary);
  assert.equal(personal.status, 401);
  assert.equal(personal.headers.get("x-stocktrace-provider"), "openai");
  assert.equal((await personal.json()).code, "key_rejected");
  assert.deepEqual(calls.slice(4), [primary]);
});

test("managed Groq speech can use another credential if Orpheus terms have not been enabled", async () => {
  const first = "gsk_pending-terms-mock-012345";
  const second = "gsk_enabled-terms-mock-012345";
  const calls = [];
  const settings = {
    serverGroqKey: first,
    serverFallbackKeys: second,
    fetchImpl(_url, { headers }) {
      const secret = headers.Authorization.slice(7);
      calls.push(secret);
      if (secret === first) return Response.json({ error: { code: "model_terms_required" } }, { status: 400 });
      assert.equal(secret, second);
      return new Response(wav);
    },
  };
  const run = () => {
    const req = request({ kind: "voice", text: "Standing by." });
    req.headers.delete("authorization");
    return handleAgentRequest(req, settings);
  };
  const firstVoice = await run();
  assert.equal(firstVoice.headers.get("content-type"), "audio/wav");
  assert.deepEqual(new Uint8Array(await firstVoice.arrayBuffer()), wav);
  assert.equal((await run()).status, 200);
  assert.deepEqual(calls, [first, second, second]);
});

test("a request queued before an upstream rate limit skips that credential once admitted", { timeout: 5000 }, async () => {
  const primary = "sk-proj-queued-cooldown-mock-012345";
  const fallback = "sk-queued-cooldown-mock-012345";
  const primaryReplies = [];
  let markSaturated;
  const saturated = new Promise(resolve => { markSaturated = resolve; });
  let fallbackCalls = 0;
  const settings = {
    serverOpenAIKey: primary,
    serverFallbackKeys: fallback,
    fetchImpl(_url, { headers }) {
      if (headers.Authorization === `Bearer ${primary}`) {
        return new Promise(resolve => {
          primaryReplies.push(resolve);
          if (primaryReplies.length === 8) markSaturated();
        });
      }
      assert.equal(headers.Authorization, `Bearer ${fallback}`);
      fallbackCalls++;
      return output(fullProposal);
    },
  };
  const run = () => {
    const req = request();
    req.headers.delete("authorization");
    return handleAgentRequest(req, settings);
  };
  const wave = Array.from({ length: 8 }, run);
  await saturated;
  const queued = run();
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(primaryReplies.length, 8);
    assert.equal(fallbackCalls, 0);
    primaryReplies[0](new Response(null, { status: 429, headers: { "Retry-After": "30" } }));
    assert.equal((await queued).headers.get("x-stocktrace-provider"), "openai");
    assert.equal(primaryReplies.length, 8);
    assert.equal(fallbackCalls, 2);
  } finally {
    for (const finish of primaryReplies) finish(output(fullProposal));
    await Promise.all(wave);
  }
});

test("the browser validates managed audio against the serving speech provider", async () => {
  let mediaType = "audio/mpeg";
  const agent = createProviderAgent({
    fetchImpl(_url, options) {
      if (!options.method) return Response.json({ provider: "openai", remoteVoice: true });
      assert.equal(JSON.parse(options.body).kind, "voice");
      return new Response(audio, { headers: { "X-StockTrace-Provider": "grok", "Content-Type": mediaType } });
    },
  });
  await agent.connectManaged();
  assert.equal((await agent.voice("Standing by.")).type, "audio/mpeg");
  mediaType = "audio/wav";
  await assert.rejects(agent.voice("Standing by."), { code: "invalid_audio" });
  assert.equal(agent.provider, "openai");
});

test("pilot proposals use a registered operation and valid arguments", async () => {
  const pilot = { ...fullProposal, action: "pilot", operation: "find-stock", zoneId: null, itemId: "milk", ref: null, qty: null };
  for (const [proposal, status] of [
    [pilot, 200],
    [{ ...pilot, itemId: null }, 502],
    [{ ...pilot, operation: "make-up-stock-count" }, 502],
    [{ ...pilot, qty: 1000 }, 502],
    [{ ...pilot, ref: "https://unsupported.example" }, 502],
    [{ ...fullProposal, operation: "find-stock" }, 502],
  ]) {
    const response = await handleAgentRequest(request({ kind: "chat", text: "Search all stock locations for milk." }), {
      fetchImpl(_url, options) {
        const payload = JSON.parse(options.body);
        assert(payload.text.format.schema.properties.action.enum.includes("pilot"));
        assert.deepEqual(payload.text.format.schema.properties.operation.enum, [...Object.keys(PILOT_OPERATIONS), null]);
        assert.match(payload.input[0].content, /Pilot operations and argument requirements/);
        return output(proposal);
      },
    });
    assert.equal(response.status, status, JSON.stringify(proposal));
    if (status === 200) assert.deepEqual((await response.json()).intent, pilot);
  }
});

test("managed speech can fall back after a broken response body while OpenAI chat remains available", async () => {
  const primary = "xai-audio-stream-break-mock-012345";
  const fallback = "gsk_audio-stream-backup-mock-012345";
  const calls = [];
  const run = kind => {
    const req = request({ kind, text: "Scan Electronics." });
    req.headers.delete("authorization");
    return handleAgentRequest(req, {
      serverOpenAIKey: secondKey,
      serverXaiKey: primary,
      serverGroqKey: fallback,
      fetchImpl(url, { headers }) {
        calls.push([url, headers.Authorization]);
        if (url.endsWith("/responses")) return output({ ...fullProposal, operation: null, ref: null, qty: null });
        if (url.endsWith("/tts")) return new Response(new ReadableStream({
          pull(controller) { controller.error(new TypeError("Simulated provider disconnect after headers")); },
        }));
        return new Response(wav);
      },
    });
  };
  const voice = await run("voice");
  assert.equal(voice.headers.get("x-stocktrace-provider"), "groq");
  assert.equal(voice.headers.get("content-type"), "audio/wav");
  assert.deepEqual(new Uint8Array(await voice.arrayBuffer()), wav);
  const chat = await run("chat");
  assert.equal(chat.status, 200);
  assert.equal(chat.headers.get("x-stocktrace-provider"), "openai");
  assert.deepEqual(calls, [
    ["https://api.x.ai/v1/tts", `Bearer ${primary}`],
    ["https://api.groq.com/openai/v1/audio/speech", `Bearer ${fallback}`],
    [chatUrl, `Bearer ${secondKey}`],
  ]);
});
