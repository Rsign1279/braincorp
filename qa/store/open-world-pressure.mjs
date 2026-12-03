import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { handleAgentRequest } from "../../api/store-agent.mjs";
import { capture } from "../../web/autonomy/vision.js";
import { FIXTURES, floorContains, WAYPOINTS } from "../../web/store/layout.js";
import { createStoreInventory, createStoreMission, planStoreRoute, STORE_COMMAND_ZONES } from "../../web/store/mission.js";
import { getWorldLocations, getWorldProduct, WORLD_LOCATIONS, WORLD_PRODUCTS, WORLD_PRODUCT_LOCATIONS, worldSlotOccupied } from "../../web/store/world-catalog.js";
import { validateWorldPlan } from "../../web/store/world-executor.js";
import { interpretWorldRequest } from "../../web/store/world-language.js";

const cases = [];
const zones = new Set(STORE_COMMAND_ZONES.map(zone => zone.id));
const chocolate = "chocolate-ice-cream";
const knownGroceryZones = new Set(Array.from({ length: 14 }, (_, i) => `aisle-${String(i + 1).padStart(2, "0")}`));

function check(name, run) {
  try {
    run();
    cases.push({ name, pass: true });
  } catch (error) {
    cases.push({ name, pass: false, failure: error.message });
  }
}

async function checkAsync(name, run) {
  try {
    await run();
    cases.push({ name, pass: true });
  } catch (error) {
    cases.push({ name, pass: false, failure: error.message });
  }
}

function mission(steps, options = {}, cadence = 10_000_000) {
  const run = createStoreMission({ ...options, task: { type: "world", plan: { steps } } });
  const deadline = 10_000_000;
  for (let advanced = 0; advanced <= deadline && !run.state.done; advanced += cadence) run.advance(cadence);
  assert(run.state.done, "mission did not terminate");
  assert(run.state.trail.every(floorContains), "mission left the store");
  assert(run.state.pilotEvidence, "mission did not expose evidence");
  return run.state;
}

check("Every displayed slot has a unique ID, known SKU, and finite position", () => {
  const ids = new Set();
  const products = new Set(WORLD_PRODUCTS.map(row => row.id));
  assert.equal(products.size, WORLD_PRODUCTS.length);
  for (const location of WORLD_LOCATIONS) {
    for (const slot of location.slots) {
      assert(!ids.has(slot.id), `Duplicate slot ID ${slot.id}`);
      ids.add(slot.id);
      assert(products.has(slot.itemId), `Unknown product ${slot.itemId}`);
      assert.equal(slot.position.length, 3);
      assert(slot.position.every(Number.isFinite));
      assert(floorContains([slot.position[0], slot.position[2]]), slot.id);
    }
  }
  assert(ids.size > 14, "Catalog did not cover the modeled store");
});

check("Every grocery aisle has a reachable mapped sales fixture", () => {
  for (const zone of knownGroceryZones) {
    const locations = WORLD_LOCATIONS.filter(row => row.zoneId === zone && row.kind === "shelf" && row.slots.length);
    assert(locations.length, zone);
    assert(locations.some(row => planStoreRoute(row.approach, row.approach)?.length), `Unreachable sale zone ${zone}`);
  }
});

check("Product location index only references known scene fixtures and actual slots", () => {
  const fixtures = new Set(FIXTURES.map(fixture => fixture.id));
  const slotIds = new Set(WORLD_LOCATIONS.flatMap(location => location.slots.map(slot => slot.id)));
  assert(WORLD_PRODUCT_LOCATIONS.length >= WORLD_PRODUCTS.length);
  for (const location of WORLD_PRODUCT_LOCATIONS) {
    assert(fixtures.has(location.fixtureId), location.fixtureId);
    assert(location.slots.length, location.locationId);
    assert(location.slots.every(slot => slotIds.has(slot.id) && slot.itemId === location.itemId), location.locationId);
  }
});

check("Every indexed fixture has a reachable approach from the service dock", () => {
  for (const location of WORLD_LOCATIONS) {
    const approaches = [location.approach, ...(location.approaches ?? [])].filter(Boolean);
    assert(approaches.some(approach => planStoreRoute(WAYPOINTS.dock, approach)?.length), location.id);
  }
});

check("A full catalog lookup returns every mapped SKU address without claiming stock", () => {
  const state = mission([{ action: "lookup", scope: "all" }]);
  const addresses = state.pilotEvidence.rows;
  assert.equal(addresses.length, WORLD_PRODUCT_LOCATIONS.length);
  assert.equal(new Set(addresses.map(row => `${row.locationId}:${row.itemId}`)).size, addresses.length);
  assert(addresses.every(row => row.quantity === null));
  assert.equal(state.evidence.length, 0);
  assert.equal(state.travelled, 0);
});

if (process.env.STOCKTRACE_OPEN_WORLD_FULL) {
  check("A storewide simulated scan verifies every cataloged product placement", () => {
    const state = mission([{ action: "scan", scope: "all" }]);
    const rows = state.pilotEvidence.rows;
    assert.equal(rows.length, WORLD_PRODUCT_LOCATIONS.length);
    assert.equal(new Set(rows.map(row => `${row.locationId}:${row.itemId}`)).size, rows.length);
    assert(rows.every(row => row.status === "verified" && Number.isSafeInteger(row.quantity)));
    assert.equal(state.result, "complete");
  });
}

check("Chocolate ice cream uses Aisle 3 and starts with four reserve units", () => {
  const inventory = createStoreInventory();
  const rows = getWorldLocations(chocolate);
  assert.match(getWorldProduct(chocolate)?.label ?? "", /chocolate ice cream/i);
  const shelf = rows.filter(row => row.kind === "shelf");
  assert(shelf.length && shelf.every(row => row.zoneId === "aisle-03"));
  assert.equal(shelf.flatMap(row => row.slots).filter(slot => worldSlotOccupied(slot, inventory)).length, 0);
  const stockroom = rows.filter(row => row.kind === "reserve");
  assert(stockroom.length);
  assert.equal(stockroom.flatMap(row => row.slots).filter(slot => worldSlotOccupied(slot, inventory)).length, 4);
});

const stockPlan = [
  { action: "scan", itemId: chocolate, scope: "sales" },
  { action: "scan", itemId: chocolate, scope: "reserve", when: "previous-empty" },
  { action: "report" },
];

for (const cadence of [16, 127, 1_000, 10_000_000]) {
  check(`Read both exact counts after a confirmed empty shelf at ${cadence} ms stepping`, () => {
    const state = mission(stockPlan, {}, cadence);
    assert.equal(state.result, "complete");
    const rows = state.pilotEvidence.steps.flatMap(step => step.rows ?? []);
    assert(rows.some(row => row.zoneId === "aisle-03" && row.quantity === 0), JSON.stringify(rows));
    assert.equal(rows.filter(row => row.kind === "reserve").reduce((sum, row) => sum + row.quantity, 0), 4, JSON.stringify(rows));
    assert.match(state.resultSummary, /chocolate ice cream/i);
    assert.match(state.resultSummary, /4/);
    assert(state.evidence.length >= 2, "sales and reserve reads did not yield distinct evidence");
  });
}

check("An unreadable aisle cannot authorize the empty-shelf condition", () => {
  const state = mission(stockPlan, { captureFrame: labels => capture(labels, { occluded: true }) });
  const rows = state.pilotEvidence.steps.flatMap(step => step.rows ?? []);
  assert(rows.length);
  assert(rows.every(row => row.quantity === null), JSON.stringify(rows));
  assert(!rows.some(row => row.kind === "reserve"), "Unreadable shelf triggered reserve as though it were verified empty");
});

check("An explicitly wrong aisle produces no zero-quantity claim", () => {
  const state = mission([{ action: "scan", itemId: chocolate, zoneId: "aisle-04", scope: "sales" }]);
  const rows = state.pilotEvidence.steps.flatMap(step => step.rows ?? []);
  assert(!rows.some(row => Number.isFinite(row.quantity)), JSON.stringify(rows));
  assert(!state.evidence.some(row => row.bayId === "AISLE-03"), "Explicit wrong aisle silently redirected the cart");
});

check("A positive shelf scan skips the conditional reserve leg", () => {
  const state = mission(stockPlan.map(step => step.itemId ? { ...step, itemId: "2-percent-milk" } : step));
  const rows = state.pilotEvidence.steps.flatMap(step => step.rows ?? []);
  assert(rows.some(row => row.quantity > 0), JSON.stringify(rows));
  assert(!rows.some(row => row.kind === "reserve"), JSON.stringify(rows));
});

for (const [first, second, target] of [
  [chocolate, "2-percent-milk", "electronics"],
  ["rolled-oats", "brown-rice", "entrance-east"],
  ["vanilla-ice-cream", "orange-juice", "garden"],
]) {
  for (const cadence of [71, 10_000_000]) {
    check(`Compose separate stock scopes for ${first} and ${second}, then navigate to ${target} at ${cadence} ms stepping`, () => {
      const steps = [
        { action: "scan", itemId: first, scope: "sales" },
        { action: "scan", itemId: first, scope: "reserve", when: "previous-empty" },
        { action: "scan", itemId: second, scope: "sales" },
        { action: "scan", itemId: second, scope: "reserve", when: "previous-empty" },
        { action: "navigate", zoneId: target },
      ];
      const state = mission(steps, {}, cadence);
      const [firstSales, firstReserve, secondSales, secondReserve, destination] = state.pilotEvidence.steps;
      const fresh = createStoreInventory();
      for (const [step, itemId, kind] of [[firstSales, first, "shelf"], [secondSales, second, "shelf"]]) {
        const locations = getWorldLocations(itemId).filter(row => row.kind === kind);
        const qty = locations.flatMap(row => row.slots).filter(slot => worldSlotOccupied(slot, fresh)).length;
        assert.equal(step.rows.reduce((sum, row) => sum + row.quantity, 0), qty);
        assert(step.rows.every(row => row.status === "verified"));
        assert.equal(step.status, qty ? "found" : "empty");
      }
      assert.equal(firstReserve.status === "skipped", firstSales.status !== "empty");
      assert.equal(secondReserve.status === "skipped", secondSales.status !== "empty");
      assert.equal(destination.zoneId, target);
      assert(state.visited.includes(target));
      assert.equal(state.result, "complete");
    });
  }
}

check("Gate a follow-up on the targeted SKU, not another preceding product", () => {
  const steps = [
    { action: "scan", itemId: chocolate, scope: "sales" },
    { action: "scan", itemId: "rolled-oats", scope: "reserve", when: "previous-empty" },
  ];
  assert.equal(validateWorldPlan({ steps }, { zones }), null);
});

check("Non-stock destinations remain valid in the default world validator", () => {
  for (const zoneId of ["dock", "entrance-east", "cross-aisle"]) assert(validateWorldPlan({ steps: [{ action: "navigate", zoneId }] }), zoneId);
});

const invalid = [
  ["unknown action", [{ action: "shell", message: "inspect disk" }]],
  ["invented product", [{ action: "scan", itemId: "absent-product-3771", scope: "sales" }]],
  ["invented destination", [{ action: "navigate", zoneId: "roof" }]],
  ["outside-world instruction", [{ action: "associate", message: "x", channel: "real-email" }]],
  ["leading conditional", [{ action: "scan", itemId: chocolate, scope: "reserve", when: "previous-empty" }]],
  ["too many actions", Array.from({ length: 9 }, () => ({ action: "report" }))],
];
for (const [name, steps] of invalid) {
  check(`Reject ${name}`, () => assert.equal(validateWorldPlan({ steps }, { zones }), null));
}

async function modelRequest(request, proposal, provider = "groq", inspect = () => {}) {
  const key = provider === "groq" ? "gsk_mock-open-world-qa-451" : "xai-mock-open-world-qa-451";
  const endpoint = provider === "groq" ? "https://api.groq.com/openai/v1/chat/completions" : "https://api.x.ai/v1/responses";
  return handleAgentRequest(request, {
    ...(provider === "groq" ? { serverGroqKey: key } : { serverXaiKey: key }),
    fetchImpl(url, options) {
      assert.equal(url, endpoint);
      assert.equal(options.headers.Authorization, `Bearer ${key}`);
      assert(!options.body.includes(key), "credential was sent in model input");
      const payload = JSON.parse(options.body);
      const system = (payload.messages ?? payload.input)[0].content;
      const format = payload.response_format?.json_schema ?? payload.text?.format;
      assert.equal(format.name, "stocktrace_world_plan");
      assert.equal(format.strict, true);
      assert.match(system, /chocolate-ice-cream/);
      assert.match(system, /aisle-03/);
      assert.match(system, /stockroom/);
      inspect(payload);
      const content = JSON.stringify(proposal);
      return Response.json(provider === "groq"
        ? { choices: [{ finish_reason: "stop", message: { role: "assistant", content } }] }
        : { status: "completed", output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: content }] }] });
    },
  });
}

function worldRequest(text, context, origin = "https://stocktrace.example") {
  return new Request(new URL("/api/store-agent", origin), {
    method: "POST", headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ kind: "world", text, context }),
  });
}

const naturalGoal = "Could you go see if there's any chocolate ice cream? Try the back room if that freezer is empty.";
const modelPlan = { outcome: "plan", message: "I’ll check the freezer and follow up at reserve if it’s empty.", steps: stockPlan };
for (const [phrase, expected] of [
  [naturalGoal, stockPlan.slice(0, 2)],
  ["Check for chocolate ice cream in aisle eight only.", [{ action: "scan", itemId: chocolate, zoneId: "aisle-08", scope: "sales" }]],
  ["How much chocolate ice cream is in the stockroom?", [{ action: "scan", itemId: chocolate, scope: "reserve" }]],
  ["Which aisle carries chocolate ice cream?", [{ action: "lookup", itemId: chocolate, scope: "sales" }]],
  ["How much ice cream is on the shelf?", "clarify"],
  ["Check every product on the sales floor and in reserve.", [{ action: "scan", scope: "all" }]],
  ["Count every product in aisle 3.", [{ action: "scan", scope: "sales", zoneId: "aisle-03" }]],
  ["Show me all the products stocked back room.", [{ action: "scan", scope: "reserve" }]],
  ["Show me just the sales floor inventory.", [{ action: "scan", scope: "sales" }]],
]) {
  check(`Local intent preserves the ordinary request: ${phrase}`, () => {
    const result = interpretWorldRequest(phrase);
    if (typeof expected === "string") assert.equal(result?.outcome, expected);
    else assert.deepEqual(result?.plan?.steps, expected);
  });
}

for (const provider of ["groq", "grok"]) {
  await checkAsync(`${provider} world plan validates and executes through the virtual cart`, async () => {
    let upstreamCalls = 0;
    const response = await modelRequest(worldRequest(naturalGoal, { lastItemId: chocolate, zoneId: "aisle-08", injectedEnum: "bad" }), modelPlan, provider, payload => {
      upstreamCalls++;
      const input = JSON.parse((payload.messages ?? payload.input)[1].content);
      assert.equal(input.request, naturalGoal);
      assert.equal(input.simulator.lastItemId, chocolate);
      assert.equal(input.simulator.zoneId, "aisle-08");
      assert(!Object.hasOwn(input.simulator, "injectedEnum"));
    });
    assert.equal(upstreamCalls, 1);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-stocktrace-provider"), provider);
    const final = await response.json();
    assert.equal(final.outcome, "plan");
    const rows = mission(final.plan.steps).pilotEvidence.rows;
    assert(rows.some(row => row.kind === "reserve" && row.quantity === 4));
  });
}

await checkAsync("The API refuses a model movement plan for a quoted example", async () => {
  const response = await modelRequest(worldRequest('For example, "check chocolate ice cream".'), modelPlan);
  assert.equal(response.status, 502);
  assert.equal((await response.json()).code, "invalid_intent");
});

await checkAsync("The API refuses a model-invented exact fixture", async () => {
  const response = await modelRequest(worldRequest(naturalGoal), { ...modelPlan, steps: [{ action: "scan", locationId: "fictional-freezer-914", itemId: chocolate }] });
  assert.equal(response.status, 502);
  assert.equal((await response.json()).code, "invalid_intent");
});

await checkAsync("A direction-only question refuses a live stock scan by the model", async () => {
  const response = await modelRequest(worldRequest("Which aisle has chocolate ice cream?"), modelPlan);
  assert.equal(response.status, 502);
  assert.equal((await response.json()).code, "invalid_intent");
});

await checkAsync("A direction question can resolve a product without moving the cart", async () => {
  const response = await modelRequest(worldRequest("Where can I find chocolate ice cream?"), {
    ...modelPlan, steps: [{ action: "lookup", itemId: chocolate, scope: "sales" }],
  });
  assert.equal(response.status, 200);
  const final = await response.json();
  const state = mission(final.plan.steps);
  assert.equal(state.travelled, 0);
  assert.equal(state.evidence.length, 0);
  assert(state.pilotEvidence.rows.some(row => row.zoneId === "aisle-03" && row.quantity === null));
});

if (process.env.STOCKTRACE_OPEN_WORLD_BROWSER) {
  await checkAsync("Chromium runs ordinary language through the API, cart, count and evidence UI", async () => {
    const { chromium } = await import(process.env.STOCKTRACE_PLAYWRIGHT_PATH || "playwright");
    const browser = await chromium.launch({
      executablePath: process.env.STOCKTRACE_CHROMIUM,
      args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    });
    const port = process.env.STOCKTRACE_URL || "http://127.0.0.1:4173/";
    const output = process.env.STOCKTRACE_BROWSER_OUTPUT;
    const composedGoal = "Please check chocolate ice cream and then head to Electronics";
    const composedPlan = [...modelPlan.steps, { action: "navigate", zoneId: "electronics" }];
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
      const errors = [];
      const seen = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.route("**/api/store-agent", async route => {
        if (route.request().method() === "GET") return route.fulfill({ json: { provider: "groq" } });
        const body = route.request().postDataJSON();
        seen.push(body);
        assert.equal(body.kind, "world");
        const response = await modelRequest(worldRequest(body.text, body.context), {
          ...modelPlan, message: "I found 999 imaginary units.", steps: composedPlan,
        });
        return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
      });
      await page.goto(new URL("#store", port).href);
      await page.getByRole("heading", { name: "Store operations" }).waitFor();
      await page.getByRole("button", { name: "Mission controls" }).click();
      await page.getByLabel("Speed").selectOption("12");
      const input = page.getByRole("textbox", { name: "Your message to StockTrace" });
      await input.fill(composedGoal);
      await input.press("Enter");
      const conversation = page.getByRole("log", { name: "Command conversation" });
      try {
        await conversation.locator('[data-sender="assistant"]:last-child p').filter({ hasText: /4 units.*Arrived at Electronics/i }).waitFor({ timeout: 120_000 });
      } catch (error) {
        throw new Error(`Model calls: ${JSON.stringify(seen)}. Browser errors: ${errors.join(", ")}. Conversation: ${await conversation.innerText()}`, { cause: error });
      }
      assert.equal(await page.locator(".store-ops").getAttribute("data-result"), "complete");
      assert.equal(seen.length, 1);
      assert.equal(seen[0].text, composedGoal);
      assert.doesNotMatch(await conversation.innerText(), /999|imaginary units/);
      await conversation.getByRole("button", { name: "View evidence" }).last().click();
      const table = page.getByRole("table", { name: "Stock observations by fixture" });
      const rows = await table.getByRole("row").allTextContents();
      assert.equal(rows.filter(row => /Aisle 3.*0 units/i.test(row)).length, 2);
      assert.equal(rows.filter(row => /Freezer reserve B.*4 units/i.test(row)).length, 1);
      assert.deepEqual(errors, []);
      if (output) {
        await mkdir(output, { recursive: true });
        await page.screenshot({ path: join(output, "open-world-chocolate-ice-cream.png") });
      }
    } finally {
      await browser.close();
    }
  });
}

const result = {
  scope: "StockTrace indexed fixtures, single-store command validation, and virtual cart evidence",
  products: WORLD_PRODUCTS.length,
  locations: WORLD_LOCATIONS.length,
  productLocations: WORLD_PRODUCT_LOCATIONS.length,
  slots: WORLD_LOCATIONS.reduce((sum, row) => sum + row.slots.length, 0),
  tests: cases.length, passed: cases.filter(row => row.pass).length, cases,
};
const summary = JSON.stringify(result, null, 2) + "\n";
if (process.env.STOCKTRACE_OPEN_WORLD_REPORT) await writeFile(process.env.STOCKTRACE_OPEN_WORLD_REPORT, summary);
process.stdout.write(summary);
if (result.passed !== result.tests) process.exitCode = 1;
