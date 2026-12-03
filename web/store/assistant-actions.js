import { floorPlacementIntent, interpretStoreCommand, isReadOnlyStoreRequest, shelfReturnIntent, storeInventoryIntent } from "./commands.js";
import { STORE_COMMAND_ITEMS, STORE_COMMAND_ZONES, STORE_MISSIONS } from "./mission.js";
import { PILOT_OPERATIONS, validatePilotTask } from "./pilot-actions.js";

const channels = new Set(["voice", "text", "phone"]);
const controls = {
  help: "Try an example command to dispatch a simulated mission.",
  status: "Checking mission status.",
  pause: "Pausing the cart.",
  resume: "Resuming the mission.",
  cancel: "Canceling the current request.",
};
const zones = new Map(STORE_COMMAND_ZONES.map(({ id, label }) => [id, label]));
const items = new Map(STORE_COMMAND_ITEMS.map(({ id, label }) => [id, label]));
const missions = new Set([...Object.keys(STORE_MISSIONS), "restock"]);

function proposal(action, message, options = {}) {
  return { action, message, pending: null, ...options };
}

function associateMessage(channel, text, explicit = false) {
  const instruction = channel === "voice"
    ? "Preparing a simulated voice exchange with Jordan."
    : channel === "phone"
      ? "Preparing a simulated phone message for Jordan."
      : "Preparing a simulated text exchange with Jordan.";
  return proposal("associate", instruction, { channel, text, ...(explicit && { explicit: true }) });
}

export function describeAssistantIntent(intent) {
  const zone = zones.get(intent.zoneId);
  const label = items.get(intent.itemId);
  switch (intent.action) {
    case "navigate": return `drive to ${zone}`;
    case "scan": return label ? `check ${zone} for ${label}` : `scan ${zone}`;
    case "handoff": return `deliver a sample of ${label} to ${zone}`;
    case "place": return `set down one ${intent.itemId === "milk" ? "carton of milk" : "unit of " + label} on the floor ${zone ? "at " + zone : "beside the cart"}`;
    case "return": return `put ${label} back on its original shelf`;
    case "inventory": return `report the inventory for ${label ?? "the demo catalog"}${zone ? ` at ${zone}` : ""}`;
    case "pilot": return `${PILOT_OPERATIONS[intent.operation].label.toLowerCase()}${label ? ` for ${label}` : ""}${intent.ref ? ` (${intent.ref})` : ""}${zone ? ` at ${zone}` : ""}${intent.qty ? ` using ${intent.qty} units` : ""}`;
    case "mission": return intent.mission === "restock" ? "open the pitch restock demo" : `run ${STORE_MISSIONS[intent.mission].label.toLowerCase()}`;
    case "associate": return `send Jordan a simulated ${intent.channel} message saying “${intent.text}”`;
    default: return `${intent.action} the current task`;
  }
}

const greeting = /^(?:(?:hey|ok|okay)\s+)?stock\s?trace(?:\s*[,;:]\s*|\s+)/i;
const politeRequest = /^(?:(?:can|could|would|will) you\s+)?(?:please\s+)?/i;
const correction = /^(?:actually|instead|i meant|no)(?:\s*[,;:]\s*|\s+)/i;
const associateRequest = /^(ask|tell|message|text|notify|talk to|speak to|say to|send (?:a )?(?:message|text|notification) to)\s+(?:(?:the|an?|my)\s+)?(?:associate|colleague|co[ -]?worker|staff member|jordan)\b(?:[\s,.:!?—-]+(.*))?$/is;
const associatePronoun = /^(ask|tell|message|text|notify|talk to|speak to|say to)\s+(?:them|him|her)\b(?:[\s,.:!?—-]+(.*))?$/is;
const payloadPrefix = /^(?:say|message|send|tell (?:them|jordan))\s*:\s*(.*)$/is;
const otherStoreActions = new Set(["scan", "navigate", "handoff", "place", "return", "inventory", "mission", "pilot"]);
const abandonMessage = /^(?:(?:no|not yet|hold off|forget it|scratch that|never mind)(?:[.!?]*$|[,;:]\s*\S)|(?:cancel|discard|clear) (?:the |that )?(?:message|draft)\b|stop (?:sending|typing|messaging)\b|(?:(?:can|could|would|will) you (?:please )?not|(?:please )?(?:don['’]t|do not|never))\s+(?:send|tell|ask|message|text|notify|call|say)\b)/i;
const empty = text => !text || /^[\s.,!?;:—-]+$/.test(text);

/** Parse a request directed at the simulation's seeded associate without changing its text. */
export function interpretAssociateAction(input, pending = null, { lastItemId, stockContext } = {}) {
  const source = String(input ?? "").trim();
  const text = source.replace(greeting, "").replace(politeRequest, "").replace(correction, "");
  const awaiting = pending?.action === "associate" && channels.has(pending.channel);
  const match = associateRequest.exec(text) ?? (awaiting ? associatePronoun.exec(text) : null);

  if (match) {
    const verb = match[1].toLowerCase();
    const channel = /^(?:message|text|notify|send)\b/.test(verb) ? "phone" : "voice";
    let payload = (match[2] ?? "").trim();
    const addressedPayload = match[2] && /[,:—]\s*$/.test(text.slice(0, -match[2].length));
    const namedRecipient = addressedPayload ? null : /^([\p{L}][\p{L}'-]+)\s+((?:that|to|if|whether)\s+.+)$/isu.exec(payload);
    const recipient = namedRecipient?.[1].toLowerCase();
    if (recipient === "jordan") payload = namedRecipient[2];
    if (!addressedPayload && (/^[A-Z][\w'-]*(?: [A-Z][\w'-]*){0,2}\s*:/.test(payload)
        || (recipient && recipient !== "jordan" && !/^(?:go|move|head|drive|speak|talk|walk|remember|confirm|check|try|need|make sure)\b/i.test(payload))
        || /^(?:on|at|via|using|to)\b[^:,.]{0,60}\b(?:(?:real|actual|personal)\s+(?:phone|number|email)|sms|whatsapp|phone number|email)\b/i.test(payload)
        || /^(?:at|on|to)\s+\+?\(?\d[\d(). -]{5,}\d\b/.test(payload))) {
      return proposal("unsupported", "I can reach the virtual associate Jordan inside the simulation. Address the message to Jordan and tell me what to say.", { handled: true, pending });
    }
    if (/^and\s/i.test(payload)) return proposal("clarify", "I can take one instruction at a time. What should I tell Jordan?", { pending: { action: "associate", channel } });
    return empty(payload)
      ? proposal("clarify", "What should I tell Jordan? To send words that sound like a cart command, start with ‘Say:’. Say Cancel to clear the message.", { pending: { action: "associate", channel } })
      : associateMessage(channel, payload, Boolean(addressedPayload));
  }

  if (!awaiting) return null;
  const explicitPayload = payloadPrefix.exec(text);
  const payload = explicitPayload ? explicitPayload[1].trim() : source;
  if (!explicitPayload) {
    if (abandonMessage.test(source) || abandonMessage.test(text)) {
      const corrected = source.replace(/^(?:no|never mind)\s*[,;:]\s*/i, "");
      const next = corrected === source ? null : interpretStoreCommand(corrected, null, lastItemId, stockContext).action;
      if (next === null || !(Object.hasOwn(controls, next) || otherStoreActions.has(next))) {
        return proposal("clarify", "Message cleared.");
      }
    }
    const storeRequest = interpretStoreCommand(text, null, lastItemId, stockContext);
    if (storeRequest.handled || Object.hasOwn(controls, storeRequest.action) || otherStoreActions.has(storeRequest.action) ||
        otherStoreActions.has(storeRequest.pending?.action)) return null;
    if (isReadOnlyStoreRequest(source) || /^(?:what|how|why|where|when|which|who|does|did|is|are|maybe|perhaps)\b/i.test(text)) return null;
    if (/^(?:ask|call|email|message|notify|phone|send|speak to|talk to|tell|text)\b/i.test(text)) {
      return proposal("clarify", "I can contact Jordan by simulated voice or notification. To send those exact words, start with “Say:”.", { pending });
    }
  }
  return empty(payload)
    ? proposal("clarify", "What should I tell Jordan?", { pending })
    : { ...associateMessage(pending.channel, payload, Boolean(explicitPayload)), ...(!explicitPayload && { confirm: true }) };
}

const allowedFields = new Set(["action", "mission", "zoneId", "itemId", "placementId", "message", "text", "channel", "operation", "ref", "qty"]);

function unused(intent, names) {
  return names.every(name => intent[name] === undefined || intent[name] === null);
}

/** Resolve a model proposal to the original dispatcher's narrow, simulated action contract. */
export function validateAssistantIntent(intent, pending = null, stockContext = {}) {
  if (!intent || typeof intent !== "object" || Array.isArray(intent)
      || Object.keys(intent).some(key => !allowedFields.has(key))
      || typeof intent.action !== "string"
      || (intent.message != null && typeof intent.message !== "string")) return null;

  const { action, mission, zoneId, itemId, placementId, channel, text } = intent;
  if (action === "pilot") {
    const task = unused(intent, ["mission", "placementId", "channel", "text"]) && validatePilotTask(intent, { zones, items });
    return task ? proposal("pilot", `${PILOT_OPERATIONS[task.operation].label}. I’ll check the simulator’s evidence as I go.`, task) : null;
  }
  if (!unused(intent, ["operation", "ref", "qty"])) return null;
  if (action === "unsupported") {
    return unused(intent, ["mission", "zoneId", "itemId", "placementId", "channel", "text"])
      ? proposal(action, "I’m not permitted to do that in this simulation. I can scan stock, drive to a mapped stop, or move a tracked item.", { pending })
      : null;
  }
  if (action === "help" || action === "status") {
    return proposal(action, controls[action], { pending });
  }
  if (action === "clarify") {
    const message = typeof intent.message === "string" ? intent.message.trim() : "";
    return message
      ? proposal("clarify", message, { pending })
      : proposal("clarify", "Please specify a store task, aisle, department, or sample item.", { pending });
  }
  if (action === "return") {
    return unused(intent, ["mission", "zoneId", "channel", "text"]) && typeof placementId === "string"
      ? shelfReturnIntent(placementId, itemId, stockContext)
      : null;
  }
  if (placementId != null) return null;
  if (action === "inventory") {
    return unused(intent, ["mission", "channel", "text"]) ? storeInventoryIntent(itemId, zoneId) : null;
  }
  if (action === "associate") {
    if (!unused(intent, ["mission", "zoneId", "itemId"]) || !channels.has(channel)
        || typeof text !== "string" || text.length > 180 || empty(text.trim())) return null;
    return associateMessage(channel, text.trim());
  }
  if (!unused(intent, ["text", "channel"])) return null;

  if (action === "mission") {
    if (!missions.has(mission) || !unused(intent, ["zoneId"])
        || (itemId != null && (mission !== "stock" || itemId !== "rolled-oats"))) return null;
    if (mission === "stock") return proposal("mission", "I’ll check the shelf and reserve bin for whole grain oats.", { mission, itemId: "rolled-oats" });
    if (mission === "restock") return proposal("mission", "I’ll open the pitch restock demo.", { mission });
    return proposal("mission", `I’m starting ${STORE_MISSIONS[mission].label.toLowerCase()}.`, { mission });
  }

  if (action === "place") return unused(intent, ["mission"]) ? floorPlacementIntent(itemId, zoneId) : null;

  if (["scan", "navigate", "handoff"].includes(action)) {
    if (!zones.has(zoneId) || !unused(intent, ["mission"]) || (itemId != null && !items.has(itemId))) return null;
    const zone = zones.get(zoneId);
    if (action === "navigate") {
      return itemId == null ? proposal(action, `I’m heading to ${zone}.`, { zoneId }) : null;
    }
    if (action === "handoff") {
      return itemId == null ? null : proposal(action, `I’ll take a sample of ${items.get(itemId)} to ${zone} for a simulated handoff.`, { zoneId, itemId });
    }
    if (zoneId === "milk" && itemId === "milk") {
      return proposal(action, "I’m heading to the milk cooler. I’ll scan the shelf and tell you what I find.", { zoneId, itemId });
    }
    return itemId == null
      ? proposal(action, `I’m heading to ${zone} for a scan.`, { zoneId })
      : proposal(action, `I’ll go to ${zone} and check the shelf for ${items.get(itemId)}.`, { zoneId, itemId });
  }

  if (!unused(intent, ["mission", "zoneId", "itemId"])) return null;
  if (!Object.hasOwn(controls, action)) return null;
  return proposal(action, controls[action], { pending: action === "cancel" ? null : pending });
}
