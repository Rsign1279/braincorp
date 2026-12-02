import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { handleAgentRequest, handleNodeRequest } from "../api/store-agent.mjs";
import { createGrokAgent, GrokAgentError } from "../web/store/grok-agent.js";

const origin = "https://stocktrace.example";
const path = "/api/store-agent";
const key = "xai-mock-provider-key-012345";
const authorization = `Bearer ${key}`;
const fullProposal = {
  action: "scan", mission: null, zoneId: "electronics", itemId: "rechargeable-aa",
  channel: null, text: null, message: "I’ll check the battery shelf.",
};
const audio = new Uint8Array([73, 68, 51, 4, 0, 0, 0, 0, 0, 0, 255, 227, 0, 1]);

function request(body = { kind: "chat", text: "Scan electronics" }, headers = {}) {
  return new Request(origin + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: authorization, Origin: origin, ...headers },
    body: JSON.stringify(body),
  });
}

function output(proposal, status = "completed") {
  return Response.json({
    status,
    output: [{ type: "reasoning" }, {
      type: "message",
      role: "assistant",
      content: [{ type: "output_text", text: JSON.stringify(proposal) }],
    }],
  });
}

test("chat proposes a known store action using the caller key and bounded simulator context", async () => {
  const response = await handleAgentRequest(request({
    kind: "chat", text: "Scan electronics",
    context: { mission: "sweep", zoneId: "electronics", shelves: 3, path: 4, stock: -1, unknown: "discard me" },
    pending: { action: "scan", zoneId: "new fictitious zone", itemId: "rechargeable-aa" },
  }), {
    fetchImpl(url, options) {
      assert.equal(url, "https://api.x.ai/v1/responses");
      assert.equal(options.redirect, "error");
      assert.equal(options.headers.Authorization, authorization);
      const payload = JSON.parse(options.body);
      assert.equal(payload.model, "grok-4.7");
      assert.equal(payload.store, false);
      assert.equal(payload.text.format.strict, true);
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
  ]) {
    const response = await handleAgentRequest(request(), { fetchImpl: () => output(intent) });
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { code: "invalid_intent", message: "Grok returned an unusable proposal." });
  }
  const incomplete = await handleAgentRequest(request(), { fetchImpl: () => output(fullProposal, "incomplete") });
  assert.equal((await incomplete.json()).code, "invalid_intent");
});

test("only recent user and assistant history is forwarded after credentials are scrubbed", async () => {
  const oldKey = "xai-old-mock-token012345";
  const response = await handleAgentRequest(request({
    kind: "chat", text: "What did you mean?",
    context: { status: `Original ${oldKey}` },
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
      const sent = JSON.parse(JSON.parse(options.body).input[1].content);
      assert.equal(sent.simulator.status, "Original [redacted API key]");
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
    [new Request(origin + path), 405],
    [request(undefined, { Origin: "https://external.example" }), 403],
    [request(undefined, { "Sec-Fetch-Site": "same-site" }), 403],
    [request(undefined, { Authorization: "" }), 401],
    [request(undefined, { Authorization: "Bearer arbitrary-token" }), 401],
    [request(undefined, { "Content-Type": "text/plain" }), 415],
    [request({ kind: "other", text: "Hi" }), 400],
    [request({ kind: "chat", text: key }), 400],
    [request({ kind: "chat", text: "x".repeat(501) }), 400],
    [request({ kind: "voice", text: "x".repeat(361) }), 400],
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
  assert.deepEqual(await response.json(), { code: "key_rejected", message: "Grok rejected this key or its permissions." });
  const invalid = await handleAgentRequest(request({ kind: "voice", text: "Hello" }), {
    fetchImpl: () => Response.json({ audio: "not bytes", key }),
  });
  assert.equal(invalid.status, 502);
  assert.equal((await invalid.json()).code, "invalid_audio");
});

test("voice uses the provider MP3 endpoint with a fixed original built-in voice", async () => {
  const response = await handleAgentRequest(request({
    kind: "voice", text: "Standing by.", voice: "injected-custom-voice", providerUrl: "https://other.example",
  }), {
    fetchImpl(url, options) {
      assert.equal(url, "https://api.x.ai/v1/tts");
      assert.equal(options.headers.Authorization, authorization);
      assert.deepEqual(JSON.parse(options.body), {
        text: "Standing by.", voice_id: "leo", language: "en",
        output_format: { codec: "mp3", sample_rate: 24000, bit_rate: 128000 },
      });
      return new Response(audio);
    },
  });
  assert.equal(response.headers.get("content-type"), "audio/mpeg");
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), audio);
});

test("browser stores its key only in memory and sends voice through the same-origin proxy", async () => {
  const agent = createGrokAgent({
    fetchImpl(url, options) {
      assert.equal(url, path);
      assert.equal(options.redirect, "error");
      assert.equal(options.cache, "no-store");
      assert.equal(options.headers.Authorization, authorization);
      assert(!options.body.includes(key));
      const payload = JSON.parse(options.body);
      if (payload.kind === "chat") assert.deepEqual(payload.history, [{ role: "user", text: "An earlier question" }]);
      return payload.kind === "voice"
        ? new Response(audio, { headers: { "Content-Type": "audio/mpeg" } })
        : Response.json({ intent: fullProposal, message: fullProposal.message });
    },
  });
  assert.equal(agent.configured, false);
  await assert.rejects(agent.ask("Scan shelf"), { code: "key_required" });
  assert.throws(() => agent.setKey("bad key"), { code: "key_required" });
  agent.setKey(" " + key + " ");
  assert.equal(agent.configured, true);
  assert.deepEqual((await agent.ask("Scan shelf", { history: [{ role: "user", text: "An earlier question" }] })).intent, fullProposal);
  const spoken = await agent.voice("Standing by.");
  assert.equal(spoken.type, "audio/mpeg");
  assert.deepEqual(new Uint8Array(await spoken.arrayBuffer()), audio);
  agent.clearKey();
  assert.equal(agent.configured, false);
  await assert.rejects(agent.voice("Standing by."), { code: "key_required" });
});

test("disconnecting cancels transport and blocks late model proposals", async () => {
  let answer;
  let requestSignal;
  const agent = createGrokAgent({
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
  assert.equal(new GrokAgentError("unknown").code, "provider_error");
});

test("the Node preview adapter rejects anonymous and cross-origin requests without an upstream call", async () => {
  const server = createServer(handleNodeRequest);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}${path}`;
    const init = { method: "POST", body: JSON.stringify({ kind: "chat", text: "Status" }) };
    const unsigned = await fetch(url, init);
    assert.equal(unsigned.status, 401);
    assert.equal((await unsigned.json()).code, "key_required");
    const foreign = await fetch(url, { ...init, headers: { Authorization: authorization, Origin: origin } });
    assert.equal(foreign.status, 403);
    assert.equal((await foreign.json()).code, "origin");
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
