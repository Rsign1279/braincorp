import assert from "node:assert/strict";
import { test } from "node:test";
import { AISLES, DEPARTMENTS } from "../web/store/layout.js";
import { STORE_COMMAND_ITEMS as missionItems } from "../web/store/mission.js";
import { interpretStoreCommand, isReadOnlyStoreRequest, storeCommandHelp, STORE_COMMAND_ITEMS } from "../web/store/commands.js";

const command = interpretStoreCommand;
const intent = (text, pending) => {
  const { action, mission, zoneId, itemId } = command(text, pending);
  return Object.fromEntries(Object.entries({ action, mission, zoneId, itemId }).filter(([, value]) => value !== undefined));
};

test("maps natural-language dispatches to the existing store and pitch missions", () => {
  const request = [
    ["Hey, StockTrace, could you scan the entire store please?", "sweep"],
    ["Scan everything", "sweep"],
    ["Do a full-store sweep", "sweep"],
    ["Patrol the pathway", "path"],
    ["Scan the corridor", "path"],
    ["Assist a customer", "assist"],
    ["Show me the pitch restock demo", "restock"],
  ];
  for (const [text, mission] of request) {
    assert.deepEqual(intent(text), { action: "mission", mission }, text);
  }
});

test("resolves all numbered aisles plus spoken numbers and exact department IDs", () => {
  for (const { number, id } of AISLES) {
    assert.deepEqual(intent(`Scan aisle ${number}`), { action: "scan", zoneId: id });
  }
  for (const { id } of DEPARTMENTS) {
    assert.deepEqual(intent(`Navigate to ${id}`), { action: "navigate", zoneId: id }, id);
  }
  assert.deepEqual(intent("Scan the shelf in aisle fourteen"), { action: "scan", zoneId: "aisle-14" });
  assert.deepEqual(intent("Drive to the third aisle"), { action: "navigate", zoneId: "aisle-03" });
  assert.deepEqual(intent("Scan the Isle number eight"), { action: "scan", zoneId: "aisle-08" });
  assert.deepEqual(intent("Go to aisle 15"), { action: "clarify" });
});

test("maps exact known items to sample scans and refuses unsupported inventory claims", () => {
  assert.equal(Object.keys(STORE_COMMAND_ITEMS).length, missionItems.length);
  for (const { id, label, zoneId } of missionItems) {
    assert.deepEqual(intent(`Locate ${label}`), zoneId
      ? { action: "scan", zoneId, itemId: id }
      : { action: "unsupported" }, id);
  }
  assert.deepEqual(intent("Drop off cereal at Customer Service"), { action: "handoff", zoneId: "customer-service", itemId: "cereal" });
  assert.deepEqual(intent("Check reserve stock"), { action: "mission", mission: "stock", itemId: "rolled-oats" });
  assert.deepEqual(intent("Do we have oats in the back room?"), { action: "mission", mission: "stock", itemId: "rolled-oats" });
  assert.deepEqual(intent("Check reserve stock for batteries"), { action: "unsupported" });
  assert.deepEqual(intent("Scan the stockroom"), { action: "scan", zoneId: "stockroom" });
  assert.deepEqual(intent("Find oat milk"), { action: "unsupported" });
});

test("requires clarification for duplicate labels and unknown destinations", () => {
  for (const name of ["men’s wear", "restrooms", "front entrance", "deli"]) {
    const result = command(`Go to ${name}`);
    assert.equal(result.action, "clarify", name);
    assert.equal(result.pending.action, "navigate", name);
    assert.match(result.message, /\bor\b/);
  }
  const mens = command("Go to men’s wear");
  assert.deepEqual(intent("I meant the north men's wear", mens.pending), { action: "navigate", zoneId: "mens-north" });
  const wrong = command("Scan east receiving station");
  assert.equal(wrong.action, "clarify");
  assert.equal(wrong.zoneId, undefined);
  assert.deepEqual(intent("in the hardware department", wrong.pending), { action: "scan", zoneId: "hardware" });
});

test("keeps the known half of a handoff while asking for the missing half", () => {
  const needsItem = command("Drop it off at aisle twelve");
  assert.deepEqual(needsItem.pending, { action: "handoff", itemId: null, zoneId: "aisle-12" });
  assert.deepEqual(intent("whole grain oats", needsItem.pending), { action: "handoff", zoneId: "aisle-12", itemId: "rolled-oats" });
  const needsZone = command("Drop off Rechargeable AA batteries");
  assert.deepEqual(needsZone.pending, { action: "handoff", itemId: "rechargeable-aa", zoneId: null });
  assert.deepEqual(intent("At Customer Service", needsZone.pending), { action: "handoff", zoneId: "customer-service", itemId: "rechargeable-aa" });
  assert.match(command("Drop it off").message, /what.*and where/i);
});

test("lets a clarification correct either the intended item or destination", () => {
  const ambiguous = command("Drop off oats at the men’s department");
  assert.equal(ambiguous.action, "clarify");
  assert.equal(ambiguous.pending.itemId, "rolled-oats");
  assert.deepEqual(intent("Actually, Electronics", ambiguous.pending), { action: "handoff", zoneId: "electronics", itemId: "rolled-oats" });
  assert.deepEqual(intent("I meant batteries at Aisle 6", ambiguous.pending), { action: "handoff", zoneId: "aisle-06", itemId: "rechargeable-aa" });
  const unseeded = command("Deliver a microwave to Toys");
  assert.equal(unseeded.action, "clarify");
  assert.equal(unseeded.pending.itemId, null);
  assert.equal(unseeded.pending.zoneId, "toys");
});

test("help, status, and pause preserve clarification while cancel discards it", () => {
  assert(storeCommandHelp.every(example => command(example).action !== "unsupported"));
  const { pending } = command("Go to");
  for (const [input, action] of [["Help", "help"], ["Status", "status"], ["Pause the cart", "pause"], ["Resume", "resume"]]) {
    assert.equal(command(input, pending).action, action);
    assert.deepEqual(command(input, pending).pending, pending);
  }
  assert.equal(command("Never mind", pending).action, "cancel");
  assert.equal(command("Never mind", pending).pending, null);
});

test("leaves vague, compound, and negated requests inactive", () => {
  for (const input of ["Send real text messages to my coworkers", "Don't scan aisle 8", "Go to Electronics and then to Toys", "Delegate the payroll report"]) {
    const result = command(input);
    assert(["clarify", "unsupported"].includes(result.action), input);
    assert.equal(result.zoneId, undefined, input);
  }
});

test("handles natural milk requests and respects explicitly named aisles", () => {
  for (const text of [
    "Can you get the milk from the aisle and check if it’s there?",
    "Check if the milk is in stock",
    "Is the milk available?",
    "Check Milk",
  ]) {
    assert.deepEqual(intent(text), { action: "scan", zoneId: "milk", itemId: "milk" }, text);
  }
  assert.deepEqual(intent("Get the milk from aisle 8 and check if it’s there"), { action: "scan", zoneId: "aisle-08", itemId: "milk" });
  const unclear = command("Get the milk from the west wing and check if it’s there");
  assert.equal(unclear.action, "clarify");
  assert.deepEqual(intent("Aisle eight", unclear.pending), { action: "scan", zoneId: "aisle-08", itemId: "milk" });
});

test("explicit negations and examples never authorize a model-dispatched task", () => {
  for (const text of ["Please don't scan aisle 8", "What would happen if you checked the milk?", "Repeat ‘go to Electronics’"]) {
    assert.equal(isReadOnlyStoreRequest(text), true, text);
  }
  for (const text of ["Would you check for milk?", "Tell Jordan don't block Aisle 8", "Tell me how many milk cartons are there"]) {
    assert.equal(isReadOnlyStoreRequest(text), false, text);
  }
});

test("floor pickup keeps the scanned product and accepts the current-position typo", () => {
  const first = command("go get some and put it on the floor", null, "milk");
  assert.equal(first.action, "clarify");
  assert.match(first.message, /where.*a carton of milk/i);
  const next = command("milk", first.pending);
  assert.deepEqual(next.pending, { action: "place", itemId: "milk", zoneId: null });
  assert.deepEqual(intent("where you are ight now", next.pending), { action: "place", zoneId: "here", itemId: "milk" });
  assert.deepEqual(intent("Get a carton of milk and put it on the floor at Customer Service"), {
    action: "place", zoneId: "customer-service", itemId: "milk",
  });
  const missing = command("Put some on the floor right here");
  assert.equal(missing.action, "clarify");
  assert.match(missing.message, /which product/i);
  assert.deepEqual(intent("milk", missing.pending), { action: "place", zoneId: "here", itemId: "milk" });
  assert.equal(isReadOnlyStoreRequest("Don't put milk on the floor"), true);
});
