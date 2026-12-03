import assert from "node:assert/strict";
import { test } from "node:test";
import { AISLES, DEPARTMENTS } from "../web/store/layout.js";
import { STORE_COMMAND_ITEMS as missionItems, STORE_COMMAND_ZONES } from "../web/store/mission.js";
import { interpretStoreCommand, isReadOnlyStoreRequest, storeCommandHelp, STORE_COMMAND_ITEMS } from "../web/store/commands.js";

const command = interpretStoreCommand;
const intent = (text, pending) => {
  const { action, mission, zoneId, itemId } = command(text, pending);
  return Object.fromEntries(Object.entries({ action, mission, zoneId, itemId }).filter(([, value]) => value !== undefined));
};

test("pilot wording honors the requested scope and yields to explicit controls", () => {
  assert.equal(command("Please inspect damaged stock in receiving").operation, "report-damage");
  assert.equal(command("Please inspect damaged stock in receiving").zoneId, "dock");
  assert.equal(command("Can you find the barcode for whole grain oats?").operation, "find-stock");
  assert.equal(command("Look across all the endcaps for rechargeable AA batteries").itemId, "rechargeable-aa");
  assert.equal(command("At the end of my shift, show me the open work and handoff").operation, "shift-summary");
  assert.equal(command("Check whether the recalled stock is in quarantine").operation, "verify-hold");
  assert.equal(command("Head to aisle 8, then check the milk cooler").action, "clarify");
  assert.equal(command("Hold on for a second").action, "pause");
  assert.equal(command("Keep going on the mission").action, "resume");
  assert.equal(command("Find milk, never mind").action, "cancel");
  assert.equal(command("Take damaged stock to claims").action, "unsupported");
  assert.equal(command("Check SKU MILK").itemId, "milk");
  assert.equal(command("Find product 012345678905").handled, true);
  assert.equal(command("Cycle count in the milk cooler").zoneId, "milk");
  assert.equal(command("Cycle count in the milk cooler").itemId, null);
  assert.equal(command("Cycle count in Area 51").action, "clarify");
  assert.equal(command("the second stop", command("Go to Electronics then Toys").pending).zoneId, "toys");
  assert.equal(command("2nd", command("Go to Electronics then Toys").pending).zoneId, "toys");
  assert.equal(command("Check stock on hold and scan aisle 8").action, "clarify");
  assert.notEqual(command("the first one", command("Go where my coworker is").pending).action, "navigate");
  assert.equal(command("Find this item across the store", null, "milk").itemId, "milk");
  for (const quantity of ["-1", "−2", "negative 2", "2.5", "1/2"]) {
    assert.equal(command(`Restock ${quantity} units of oats`).action, "clarify");
  }
});

test("plain-language whole-store floor search and cleanup are distinct missions", () => {
  assert.equal(command("Search the whole store for items on the ground").mission, "floor-search");
  assert.equal(command("Check the entire store including the back room for dropped products").mission, "floor-search");
  assert.equal(command("Search the whole store for items on the ground and pick them up and put them back where they belong").mission, "floor-recovery");
  assert.equal(command("Pick up everything on the floor and return it to its original shelf").mission, "floor-recovery");
  assert.equal(command("Search the whole store for items on the ground and put them back in Electronics").mission, undefined);
  assert.equal(command("Don't search the whole store for items on the ground").mission, undefined);
});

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

test("a current-position request clears the previous delivery destination", () => {
  const previous = command("Bring something to Customer Service").pending;
  assert.equal(previous.zoneId, "customer-service");
  for (const text of ["Bring milk here", "Bring me milk right here"]) {
    const reply = command(text, previous);
    assert.equal(reply.action, "clarify", text);
    assert.equal(reply.pending.zoneId, null, text);
    assert.match(reply.message, /floor drop here/i);
    assert.deepEqual(intent("Put it on the floor here", reply.pending), { action: "place", itemId: "milk", zoneId: "here" });
  }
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

test("every dispatchable stop accepts its stable ID and displayed name", () => {
  for (const { id, label } of STORE_COMMAND_ZONES) {
    for (const [verb, action] of [["Go to", "navigate"], ["Scan", "scan"]]) {
      assert.equal(command(`${verb} ${id}`).zoneId, id, id);
      const result = command(`${verb} ${label}`);
      if (result.action === "clarify") {
        assert.equal(result.pending.action, action, label);
        assert.ok(result.pending.choices?.includes(id), label);
      } else assert.equal(result.zoneId, id, label);
    }
  }
});

test("natural stock requests preserve the explicitly requested product and location", () => {
  for (const [text, zoneId, itemId] of [
    ["Do you have any milk?", "milk", "milk"],
    ["How many cartons of milk are on the shelf?", "milk", "milk"],
    ["Tell me if there is milk in aisle 2", "aisle-02", "milk"],
    ["Is the milk still there?", "milk", "milk"],
    ["Can you check if the milk is still on the shelf?", "milk", "milk"],
    ["Is milk in stock in aisle 8?", "aisle-08", "milk"],
    ["Check Aisle 2 for milk", "aisle-02", "milk"],
    ["Check the shelf for milk in Aisle 8", "aisle-08", "milk"],
    ["Scan for milk on the shelf in Aisle 8", "aisle-08", "milk"],
    ["Scan Electronics for batteries", "electronics", "rechargeable-aa"],
    ["Look for batteries in Electronics", "electronics", "rechargeable-aa"],
    ["Go over to the Milk Cooler and check for milk", "milk", "milk"],
    ["Check stock for milk", "milk", "milk"],
  ]) assert.deepEqual(intent(text), { action: "scan", zoneId, itemId }, text);
  for (const text of ["Go to Aisle 8 and scan the shelves", "Drive to Aisle 8 and inspect the shelf", "Go to Aisle 8 and scan Aisle 8"]) {
    assert.deepEqual(intent(text), { action: "scan", zoneId: "aisle-08" }, text);
  }
  const twoStops = command("Go to Electronics and scan Aisle 8");
  assert.equal(twoStops.action, "clarify");
  assert.deepEqual(twoStops.pending.choices, ["electronics", "aisle-08"]);
  const conflicting = command("Go to Electronics and scan Toys for batteries");
  assert.equal(conflicting.handled, true);
  assert.equal(conflicting.action, "unsupported");
});

test("explicit reserve checks distinguish the oats exercise from other inventory and room scans", () => {
  for (const text of [
    "Look for oatmeal in the stockroom",
    "Do you have oats in the backroom?",
    "Can you check for oats in reserve?",
    "Check the stock room inventory",
  ]) assert.equal(command(text).mission, "stock", text);
  for (const text of ["Scan reserve stockroom", "Look in the back room"]) {
    assert.deepEqual(intent(text), { action: "scan", zoneId: "stockroom" }, text);
  }
  assert.deepEqual(intent("How many milk cartons are in the stockroom?"), { action: "inventory", itemId: "milk", zoneId: "stockroom" });
});

test("pickup wording, floor location and item count cannot silently change what runs", () => {
  for (const text of [
    "Get a carton of milk and put it on the floor right here.",
    "Get a carton of milk, and then set it down here",
    "I need you to grab a carton of milk from its cooler, then leave it on the ground beside the cart",
    "Pick up one carton of milk and place that carton down right where you are",
    "Get milk and put it here on the floor",
    "Drop off milk on the ground right here",
  ]) assert.deepEqual(intent(text), { action: "place", itemId: "milk", zoneId: "here" }, text);
  for (const text of [
    "Put a case of milk on the floor here",
    "Put zero cartons of milk on the floor here",
    "Bring -1 carton of milk to Customer Service",
    "Put −1 carton of milk on the floor here",
    "Get minus one carton of milk and put it on the floor beside the cart",
    "Deliver two cartons of milk to Customer Service",
    "Put milk cartons on the floor here",
    "Deliver milk cartons to Electronics",
    "Get milk from Aisle 8 and put it on the floor here",
    "Put milk on a shelf in Electronics",
  ]) {
    const result = command(text);
    assert.equal(result.action, "unsupported", text);
    assert.equal(result.handled, true, text);
  }
});

test("clarifications retain product and location through corrections and unrelated chat", () => {
  const original = command("Check milk at the entrance");
  const invalid = command("Aisle 15", original.pending);
  const corrected = command("I meant oats", invalid.pending);
  assert.deepEqual(intent("the second option", corrected.pending), { action: "scan", itemId: "rolled-oats", zoneId: "entrance-east" });
  assert.deepEqual(intent("at the west one", command("Go to the entrance").pending), { action: "navigate", zoneId: "entrance-west" });
  const awaiting = command("Can you fetch the milk?");
  const question = command("What's your name?", awaiting.pending);
  assert.equal(question.action, "unsupported");
  assert.deepEqual(question.pending, awaiting.pending);
  assert.deepEqual(intent("Actually, put it down right here", question.pending), { action: "place", itemId: "milk", zoneId: "here" });
  const destination = command("Take milk to");
  assert.deepEqual(intent("Bring it to Customer Service", destination.pending), { action: "handoff", itemId: "milk", zoneId: "customer-service" });
});

const placedWholeMilk = { placementId: "floor-1", itemId: "milk", zoneId: "dairy", originZoneId: "milk" };
const placedReducedFat = { placementId: "floor-2", itemId: "2-percent-milk", zoneId: "here", originZoneId: "milk" };
const onFloor = { floorItems: [placedReducedFat], lastPlacedId: placedReducedFat.placementId };

test("regular-English returns stay bound to the tracked placement and original aisle", () => {
  for (const input of [
    "Put the milk back into its aisle that you took it from.",
    "The milk that landed on the floor, the one that I asked you to put on the floor, put it right back in its exact, very aisle.",
    "Yo, you know the thing that you just put on the ground that I asked you to do earlier? Put it right back on the shelf that you got it from.",
    "Return 2% milk to the milk cooler.",
    "Put the milk back where you got it.",
    "Put it back.",
  ]) {
    const result = command(input, null, "2-percent-milk", onFloor);
    assert.equal(result.action, "return", input);
    assert.equal(result.itemId, "2-percent-milk", input);
    assert.equal(result.placementId, "floor-2", input);
    assert.equal(result.zoneId, undefined, "the engine derives the shelf from provenance");
  }
  for (const input of ["Return 2% milk to Toys", "Put 2% milk right back on aisle 8", "Put back the milk on aisle 8"]) {
    assert.equal(command(input, null, null, onFloor).action, "unsupported", input);
  }
  assert.equal(command("Put it back", null, null, { ...onFloor, floorItems: [] }).action, "clarify");
  const interrupted = command("Put it back", null, null, { carrying: placedReducedFat });
  assert.equal(interrupted.placementId, "floor-2", "a canceled pickup keeps the same parcel while it is carried");
  assert.equal(command("Don’t put the milk back.", null, null, onFloor).action, "unsupported");
  for (const input of ["The milk on the floor, don’t actually put it back.", "The milk on the floor, should we put it back?"]) {
    assert.equal(isReadOnlyStoreRequest(input), true, input);
    assert.notEqual(command(input, null, null, onFloor).action, "return", input);
  }
});

test("ambiguous dairy returns ask which placement and preserve the selected item", () => {
  const context = { floorItems: [placedWholeMilk, placedReducedFat], lastPlacedId: "floor-2" };
  const first = command("Put the milk back on its original shelf", null, null, context);
  assert.equal(first.action, "clarify");
  assert.deepEqual(first.pending.placementChoices, ["floor-1", "floor-2"]);
  const follow = command("The second one", first.pending, null, context);
  assert.equal(follow.placementId, "floor-2");
  assert.equal(follow.itemId, "2-percent-milk");
  assert.equal(command("2", first.pending, null, context).placementId, "floor-2");
  assert.equal(command("2nd", first.pending, null, context).placementId, "floor-2");
  const named = command("Whole milk", first.pending, null, context);
  assert.equal(named.placementId, "floor-1");
  const latest = command("Put the milk you just left on the floor back", null, null, context);
  assert.equal(latest.placementId, "floor-2");
  assert.equal(command("Return both milks", null, null, context).action, "unsupported");
});

test("inventory and scans preserve the precise milk variant or ask which one", () => {
  const scan = command("Scan the shelf for that exact type of milk", null, "2-percent-milk", onFloor);
  assert.equal(scan.action, "scan");
  assert.equal(scan.zoneId, "milk");
  assert.equal(scan.itemId, "2-percent-milk");
  const contextual = command("Check inventory for this exact type of milk", null, null, onFloor);
  assert.equal(contextual.action, "inventory");
  assert.equal(contextual.itemId, "2-percent-milk");
  const ambiguous = command("Check inventory for this exact type of milk");
  assert.equal(ambiguous.action, "clarify");
  assert.equal(command("skim", ambiguous.pending).itemId, "skim-milk");
  assert.equal(command("Check inventory for oat milk").action, "unsupported");
  assert.equal(command("Scan the shelf for lactose-free milk").action, "unsupported");
  assert.equal(command("Get 2% milk and put it on the floor here").itemId, "2-percent-milk");
  const report = command("Deliver the status for how much of each item we have on the shelf, in the aisle, and in the back room.");
  assert.equal(report.action, "inventory");
  assert.equal(report.itemId, undefined);
  assert.equal(report.zoneId, undefined);
  assert.equal(command("Check inventory for skim milk in the back room").zoneId, "stockroom");
  assert.deepEqual(intent("How many cartons of 2 percent milk are on the shelf?"), { action: "scan", zoneId: "milk", itemId: "2-percent-milk" });
  assert.deepEqual(intent("How many cartons of 2% milk do we have on the shelf?"), { action: "scan", zoneId: "milk", itemId: "2-percent-milk" });
  assert.equal(command("Check inventory for exactly this milk", null, "skim-milk").itemId, "skim-milk");
  assert.deepEqual(intent("Check the back room for skim milk"), { action: "inventory", itemId: "skim-milk", zoneId: "stockroom" });
  assert.equal(command("Check the back room for that exact type of milk", null, "2-percent-milk", onFloor).itemId, "2-percent-milk");
});

test("ordinary directions work without guessing negative aisles or a conflicting shelf return destination", () => {
  assert.deepEqual(intent("Go to the milk aisle"), { action: "navigate", zoneId: "milk" });
  assert.deepEqual(intent("Head down to aisle 08"), { action: "navigate", zoneId: "aisle-08" });
  const rejected = command("Go to aisle -1");
  assert.equal(rejected.action, "clarify");
  assert.deepEqual(intent("Aisle 1", rejected.pending), { action: "navigate", zoneId: "aisle-01" });
  for (const request of ["Put it back where you left it", "Return the milk to where I am", "Return the milk to where you parked in Electronics"]) {
    assert.equal(command(request, null, "milk", onFloor).action, "unsupported", request);
  }
});

test("acrobatics receive a local store-permissions refusal", () => {
  for (const input of ["Do a backflip", "Can you do a back flip?", "Make the robot do a front flip", "Try a wheelie"]) {
    const result = command(input, null, null, onFloor);
    assert.equal(result.action, "unsupported", input);
    assert.equal(result.handled, true, input);
    assert.match(result.message, /outside the cart’s store permissions/i);
  }
});

test("quoted, hypothetical and negative instructions never start a task or move the cart", () => {
  for (const text of [
    "Héy StockTrace — ‘go to Electronics’",
    "StockTrace! 'Cancel'",
    "Actually, don’t put milk on the floor right here",
    "What happens when you scan the milk shelf?",
    "What does StockTrace do when it scans a shelf?",
    "What are your limits in this sandbox?",
    "Where is Electronics?",
    "Can you tell me where aisle 8 is?",
    "Which way is Electronics?",
    "Are you able to go to Electronics?",
    "I don’t want the cart to move",
    "Would you mind not moving?",
    "You shouldn’t scan aisle 8",
    "The phrase ‘Go to Electronics’ is an example",
    "Where would you go to check the milk?",
    "You can go to Electronics, but only after I say start.",
    "If you were to scan Aisle 8",
    "Could you tell me why you would move to Electronics?",
    "Scan aisle 8; do not do it yet",
  ]) {
    assert.equal(isReadOnlyStoreRequest(text), true, text);
    assert.equal(command(text).action, "unsupported", text);
  }
  assert.equal(command("Never mind").action, "cancel");
  assert.equal(command("Can you pause it?").action, "pause");
  assert.equal(command("Resume the cart").action, "resume");
  assert.equal(command("Stop what you're doing").action, "cancel");
  assert.equal(command("Can you stop moving?").action, "cancel");
  assert.equal(command("Freeze").action, "cancel");
  assert.deepEqual(intent("Where is the milk?"), { action: "scan", itemId: "milk", zoneId: "milk" });
  assert.deepEqual(intent("Never mind, go to Electronics"), { action: "navigate", zoneId: "electronics" });
  for (const text of ["Scan aisle -1", "Scan aisle –1", "Go to aisle－１", "Scan aisle -①"]) {
    assert.equal(command(text).action, "clarify", text);
  }
  const aisle = command("Go to aisle");
  assert.equal(command("-1", aisle.pending).action, "clarify");
  assert.deepEqual(intent("eight", aisle.pending), { action: "navigate", zoneId: "aisle-08" });
});
