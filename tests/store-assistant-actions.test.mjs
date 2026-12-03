import assert from "node:assert/strict";
import { test } from "node:test";
import { interpretAssociateAction, validateAssistantIntent } from "../web/store/assistant-actions.js";
import { STORE_COMMAND_ITEMS, STORE_COMMAND_ZONES } from "../web/store/mission.js";

test("explicit simulated associate requests keep the original message and select a channel", () => {
  for (const [input, channel, text] of [
    ["Hey StockTrace, please tell Jordan: Aisle 8 needs 2 cases of Oats ASAP!", "voice", "Aisle 8 needs 2 cases of Oats ASAP!"],
    ["Ask the associate if the Oats are available.", "voice", "if the Oats are available."],
    ["Talk to the co-worker: Café delivery arrived at 3:10 PM.", "voice", "Café delivery arrived at 3:10 PM."],
    ["Text Jordan, Check the B3 label, please.", "phone", "Check the B3 label, please."],
    ["Send a notification to the associate: Two batteries left.", "phone", "Two batteries left."],
  ]) {
    const action = interpretAssociateAction(input);
    assert.equal(action.action, "associate", input);
    assert.equal(action.channel, channel, input);
    assert.equal(action.text, text, input);
    assert.match(action.message, /simulated/i);
  }
});

test("a missing message prompts and keeps its channel, but mission controls stay independent", () => {
  const prompt = interpretAssociateAction("Talk to the associate.");
  assert.equal(prompt.action, "clarify");
  assert.deepEqual(prompt.pending, { action: "associate", channel: "voice" });
  assert.equal(interpretAssociateAction("Cancel", prompt.pending), null);
  assert.equal(interpretAssociateAction("Status", prompt.pending), null);
  assert.equal(interpretAssociateAction("...", prompt.pending).action, "clarify");
  assert.equal(interpretAssociateAction("Check Aisle 8, please.", prompt.pending), null);
  assert.equal(interpretAssociateAction("Please check Aisle 8.", prompt.pending), null);
  assert.equal(interpretAssociateAction("Say: Please check Aisle 8.", prompt.pending).text, "Please check Aisle 8.");
  assert.equal(interpretAssociateAction("The oats are ready at Aisle 8.", prompt.pending).text, "The oats are ready at Aisle 8.");
  assert.equal(interpretAssociateAction("The oats are ready at Aisle 8.", prompt.pending).confirm, true);
  assert.equal(interpretAssociateAction("Say: The oats are ready at Aisle 8.", prompt.pending).confirm, undefined);
  assert.equal(interpretAssociateAction("Actually, text them: Send 2 Cases.", prompt.pending).channel, "phone");
  assert.equal(interpretAssociateAction("Actually, scan aisle eight.", prompt.pending), null);
});

test("a pending associate message yields to a new task or a question and can be discarded", () => {
  const { pending } = interpretAssociateAction("Text Jordan");
  for (const input of [
    "No, scan aisle 8", "Can you go to Electronics?", "How do you verify a restock?", "Don't scan Aisle 8",
    "Can you pause it", "Resume the cart", "Never mind, stop the cart", "Cancel my request",
    "Cancel the current task", "Can you stop what you are doing?", "Pause the current mission",
    "Take two cartons of milk to Electronics", "Put milk on the shelf", "Go to Electronics and scan Aisle 8",
  ]) {
    assert.equal(interpretAssociateAction(input, pending), null, input);
  }
  for (const input of [
    "Don’t send it", "Don’t tell Jordan yet", "Could you not send that?", "Forget it", "Hold off", "Not yet", "Cancel the message", "Stop sending",
  ]) {
    const action = interpretAssociateAction(input, pending);
    assert.equal(action?.action, "clarify", input);
    assert.equal(action.pending, null, input);
  }
  assert.equal(interpretAssociateAction("Tell Jordan: Don't block Aisle 8", pending).text, "Don't block Aisle 8");
  const quotedControl = interpretAssociateAction("Say: Cancel my request", pending);
  assert.equal(quotedControl.text, "Cancel my request");
  assert.equal(quotedControl.explicit, true);
  assert.equal(interpretAssociateAction("Tell Jordan: Check Aisle 8, but don't start yet").explicit, true);
  for (const input of ["Call Jordan", "Email Jordan", "Tell Alex instead", "Tell Jordan and Alex about milk"]) {
    assert.equal(interpretAssociateAction(input, pending).action, "clarify", input);
  }
});

test("associate parsing does not reinterpret other commands, negation, or unknown recipients", () => {
  for (const input of ["Scan the store", "Don't tell Jordan to reorder", "Message Charlie about oats", "Message Jordan@example.com about oats", "Email customer@example.com"]) {
    assert.equal(interpretAssociateAction(input), null, input);
  }
  for (const input of [
    "Text my coworker Alex: Ready.", "Text Jordan Smith: Ready.", "Text Jordan on their real phone: Ready.",
    "Tell Jordan via SMS: Ready.", "Tell Jordan on WhatsApp: Ready.", "Tell Jordan at 202-555-0100: Ready.",
    "Tell associate Charlie to check Dairy.", "Ask the coworker Alice to check the oats.", "Notify staff member Bob that the aisle is clear.",
  ]) {
    const result = interpretAssociateAction(input);
    assert.equal(result?.action, "unsupported", input);
    assert.equal(result.handled, true, input);
  }
  assert.equal(interpretAssociateAction("Tell Jordan: Don’t block Aisle 8.").text, "Don’t block Aisle 8.");
  assert.equal(interpretAssociateAction("Tell the associate Jordan to check Dairy.").text, "to check Dairy.");
});

test("an associate draft yields to a contextual shelf return, a question, or a prohibited stunt", () => {
  const { pending } = interpretAssociateAction("Tell Jordan");
  const stockContext = { floorItems: [{ itemId: "milk", originZoneId: "milk", placementId: "floor-1" }], lastPlacedId: "floor-1" };
  for (const input of ["Put it back where you got it", "Return the milk", "Try doing a kickflip", "Does it do a backflip?",
    "Could you maybe not go to Electronics?", "Maybe put the milk back", "No need to drive to aisle 8"]) {
    assert.equal(interpretAssociateAction(input, pending, { lastItemId: "milk", stockContext }), null, input);
  }
});

test("model intent validates every configured zone and item against mission metadata", () => {
  for (const { id } of STORE_COMMAND_ZONES) {
    assert.equal(validateAssistantIntent({ action: "navigate", zoneId: id })?.zoneId, id);
  }
  for (const { id, zoneId } of STORE_COMMAND_ITEMS) {
    assert.equal(validateAssistantIntent({ action: "handoff", itemId: id, zoneId: zoneId ?? "aisle-08" })?.itemId, id);
    if (zoneId) assert.equal(validateAssistantIntent({ action: "scan", itemId: id, zoneId })?.itemId, id);
  }
  assert.deepEqual(validateAssistantIntent({
    action: "mission", mission: "stock", zoneId: null, itemId: null, channel: null, text: null, message: "Actually checked physical reserve inventory.",
  }), {
    action: "mission", mission: "stock", itemId: "rolled-oats", pending: null,
    message: "I’ll check the shelf and reserve bin for whole grain oats.",
  });
});

test("model associate payload and operator wording serve different purposes", () => {
  const result = validateAssistantIntent({
    action: "associate", channel: "phone", text: "  Oats are ready at Aisle 8.  ", message: "I sent a physical phone notification.",
  });
  assert.deepEqual(result, {
    action: "associate", channel: "phone", text: "Oats are ready at Aisle 8.", pending: null,
    message: "Preparing a simulated phone message for Jordan.",
  });
});

test("model proposals cannot add recipients, incompatible targets, unknown IDs, or extra dispatch semantics", () => {
  for (const proposal of [
    null, [], "pause",
    { action: "unknown" },
    { action: "navigate", zoneId: "unmapped" },
    { action: "handoff", zoneId: "toys" },
    { action: "handoff", zoneId: "toys", itemId: "unlisted" },
    { action: "navigate", zoneId: "toys", itemId: "cereal" },
    { action: "mission", mission: "stock", itemId: "rechargeable-aa" },
    { action: "mission", mission: "restock", zoneId: "stockroom" },
    { action: "associate", message: "New message with no payload", channel: "voice" },
    { action: "associate", text: "Hi", channel: "sms" },
    { action: "associate", text: "Hi", channel: "voice", recipient: "Charlie" },
    { action: "associate", text: "Hi", channel: "voice", zoneId: "toys" },
    { action: "associate", text: "...", channel: "voice" },
    { action: "pause", zoneId: "toys" },
    { action: "pause", message: { command: "resume" } },
    { action: "status", pending: { action: "handoff" } },
  ]) {
    assert.equal(validateAssistantIntent(proposal), null, JSON.stringify(proposal));
  }
});

test("model clarification keeps caller-supplied pending state separate from executable fields", () => {
  const pending = { action: "associate", channel: "text" };
  assert.deepEqual(validateAssistantIntent({ action: "clarify", message: "What should I tell Jordan?" }, pending), {
    action: "clarify", message: "What should I tell Jordan?", pending,
  });
  assert.equal(validateAssistantIntent({ action: "cancel" }, pending).pending, null);
});

test("read-only model replies discard incidental action parameters", () => {
  for (const action of ["help", "status", "clarify"]) {
    const result = validateAssistantIntent({ action, itemId: "milk", zoneId: "milk", message: "I saw two cartons." });
    assert.equal(result.action, action);
    assert.equal(result.itemId, undefined);
    assert.equal(result.zoneId, undefined);
  }
});

test("only floor placement can target the cart’s current position, for a mapped shelf product", () => {
  const place = validateAssistantIntent({ action: "place", zoneId: "here", itemId: "milk" });
  assert.equal(place?.action, "place");
  assert.equal(place?.zoneId, "here");
  for (const action of ["scan", "navigate", "handoff"]) {
    assert.equal(validateAssistantIntent({ action, zoneId: "here" }), null);
  }
  assert.equal(validateAssistantIntent({ action: "place", zoneId: "here", itemId: "cereal" }), null);
});

test("a model return requires the exact active placement and cannot override its source", () => {
  const context = { floorItems: [{ placementId: "floor-2", itemId: "2-percent-milk", originZoneId: "milk" }] };
  const release = { action: "return", placementId: "floor-2", itemId: "2-percent-milk" };
  assert.equal(validateAssistantIntent(release, null, context).placementId, "floor-2");
  assert.equal(validateAssistantIntent(release, null), null);
  for (const proposed of [
    { ...release, placementId: "floor-3" },
    { ...release, itemId: "skim-milk" },
    { ...release, zoneId: "toys" },
    { ...release, zoneId: "milk" },
    { ...release, action: "scan", zoneId: "milk" },
  ]) assert.equal(validateAssistantIntent(proposed, null, context), null, JSON.stringify(proposed));
});

test("inventory proposals are scoped to known locations and products", () => {
  assert.equal(validateAssistantIntent({ action: "inventory" })?.action, "inventory");
  const proposal = { action: "inventory", itemId: "skim-milk", zoneId: "stockroom" };
  assert.equal(validateAssistantIntent(proposal)?.zoneId, "stockroom");
  assert.equal(validateAssistantIntent({ ...proposal, zoneId: "here" }), null);
  assert.equal(validateAssistantIntent({ ...proposal, itemId: "oat-milk" }), null);
  assert.equal(validateAssistantIntent({ ...proposal, channel: "phone" }), null);
});
