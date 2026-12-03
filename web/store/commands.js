import { AISLES, DEPARTMENTS } from "./layout.js";
import { CURRENT_CART_SPOT, STORE_COMMAND_ITEMS as missionItems, STORE_COMMAND_ZONES } from "./mission.js";

export const storeCommandHelp = [
  "Scan the whole store",
  "Scan aisle eight",
  "Go to Electronics",
  "Patrol the pathway",
  "Check reserve stock for oats",
  "Find rechargeable AA batteries",
  "Check if the milk is in stock",
  "Get milk and put it on the floor right here",
  "Drop off oats at Customer Service",
  "Assist a customer",
  "Run the pitch restock demo",
  "Status",
];

const itemAliases = {
  "rolled-oats": ["oat", "oats", "wholegrain oats", "oatmeal"],
  "rechargeable-aa": ["battery", "batteries", "aa", "aa battery", "aa batteries", "a a batteries", "double a batteries", "rechargeable battery", "rechargeable batteries", "rechargeable aa", "rechargeable aa battery", "rechargeable double a batteries"],
  cereal: ["demo cereal"],
  milk: ["carton of milk", "milk cartons"],
};

export const STORE_COMMAND_ITEMS = Object.fromEntries(missionItems.map(({ id, label, zoneId }) => [
  id, { label, zoneId, aliases: itemAliases[id] ?? [] },
]));

const extraZones = [
  { id: "dock", name: "Service dock", aliases: ["dock", "start point", "staging", "staging area"] },
  { id: "entrance-west", name: "West entrance", aliases: ["entrance", "front entrance", "left entrance", "entrance left", "entrance west"] },
  { id: "entrance-east", name: "East entrance", aliases: ["entrance", "front entrance", "right entrance", "entrance right", "entrance east"] },
  { id: "cross-aisle", name: "Main cross-aisle", aliases: ["cross aisle", "main corridor"] },
];

const zoneAliases = {
  "bakery-deli": ["bakery", "bakery and deli", "deli"],
  "car-care": ["auto care", "automotive"],
  "customer-service": ["service desk", "customer desk", "customer service desk", "returns desk", "returns"],
  "deli-meat": ["deli counter", "meat and cheese", "deli"],
  "fabric-crafts": ["fabric", "crafts"],
  "garden": ["garden", "garden centre", "gardening"],
  "hardware": ["hardware", "paint", "paint department"],
  "health": ["health", "health and beauty"],
  "home-decor": ["home decoration"],
  "ladies": ["ladies", "womens wear", "women", "womens clothing", "ladies clothing"],
  "mens-north": ["north mens wear", "mens wear north", "north mens", "mens north", "mens clothing", "mens"],
  "mens-south": ["south mens wear", "mens wear south", "south mens", "mens south", "mens clothing", "mens"],
  "mens-workwear": ["workwear", "mens workwear"],
  "pet-foods": ["pet food", "pets", "pet supplies"],
  "photo": ["photo", "one hour photo"],
  "registers": ["register", "checkout", "checkouts", "cash registers"],
  "restrooms-north": ["restroom", "bathroom", "bathrooms", "north bathrooms", "north restrooms", "north restroom"],
  "restrooms-south": ["restroom", "bathroom", "bathrooms", "south bathrooms", "south restrooms", "south restroom"],
  "sporting-goods": ["sports", "sporting", "sports gear"],
  "stockroom": ["stock room", "backroom", "back room", "back of house", "reserve room", "reserve stockroom"],
  "tire-lube": ["tire and lube", "tire center", "tire centre", "tire shop", "tyre centre"],
};

function normalize(text) {
  return String(text ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/['’]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
}

const mappedZoneIds = new Set(STORE_COMMAND_ZONES.map(zone => zone.id));
const zones = [...AISLES, ...DEPARTMENTS, ...extraZones].filter(zone => mappedZoneIds.has(zone.id));
const byZoneId = new Map(zones.map(zone => [zone.id, zone]));
const zoneIndex = new Map();
for (const zone of zones) {
  const alternatives = [zone.id, zone.name, ...(zone.aliases ?? zoneAliases[zone.id] ?? [])];
  for (const label of new Set(alternatives.map(normalize))) {
    const matching = zoneIndex.get(label) ?? [];
    matching.push(zone);
    zoneIndex.set(label, matching);
  }
}
const itemIndex = new Map(
  Object.entries(STORE_COMMAND_ITEMS).flatMap(([id, item]) =>
    [id, item.label, ...item.aliases].map(label => [normalize(label), id])),
);

const cardinal = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen".split(" ");
const ordinal = "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth".split(" ");

function bare(text) {
  return text.trim().replace(/^(?:the|some|a|an)\s+/, "");
}

function destination(raw) {
  const text = bare(bare(raw).replace(/^(?:at|to|in|by|into|near|towards?)\s+/, ""));
  const aisle = /^(?:aisle|isle)\s+(?:number\s+)?([a-z]+|\d+(?:st|nd|rd|th)?)$/.exec(text) ??
    /^([a-z]+|\d+(?:st|nd|rd|th)?)\s+(?:aisle|isle)$/.exec(text);
  if (aisle) {
    const digit = /^\d+/.exec(aisle[1]);
    const number = digit ? Number(digit[0]) : Math.max(cardinal.indexOf(aisle[1]), ordinal.indexOf(aisle[1])) + 1;
    return AISLES[number - 1] ? [AISLES[number - 1]] : [];
  }
  return zoneIndex.get(text) ?? zoneIndex.get(text.replace(/\s+(?:department|section|zone|area|shelves|shelf)$/, "")) ?? [];
}

function itemId(text) {
  return itemIndex.get(bare(text).replace(/^(?:case|box|pack)\s+of\s+/, ""));
}

function zoneLabel(zone) {
  if (Number.isInteger(zone.number)) return `Aisle ${zone.number}`;
  const direction = /-(north|south)$/.exec(zone.id);
  return direction ? `${zone.name} (${direction[1]})` : zone.name;
}

function reply(action, message, options = {}) {
  return { action, message, pending: null, ...options };
}

function forZone(action, input) {
  const matches = destination(input);
  if (matches.length === 1) {
    const [zone] = matches;
    const message = action === "scan" ? `Scanning ${zoneLabel(zone)}.` : `Navigating to ${zoneLabel(zone)}.`;
    return reply(action, message, { zoneId: zone.id });
  }
  const vague = /^(?:(?:the )?(?:aisle|department|shelves|shelf)|to|there)?$/.test(input);
  const message = matches.length > 1
    ? `Which one did you mean? ${matches.map(zoneLabel).join(" or ")}.`
    : vague ? "Which aisle or department?" : "I couldn’t match that to a mapped stop. Name an aisle from 1 to 14 or a department.";
  return reply("clarify", message, { pending: { action } });
}

function scanItem(raw, source = "") {
  const id = itemId(normalize(raw).replace(/^any /, ""));
  const item = STORE_COMMAND_ITEMS[id];
  if (!item) return null;
  if (!item.zoneId) return reply("unsupported", `${item.label} is available for a simulated handoff. Its shelf is outside this map.`);
  const generalArea = /^(?:the )?(?:aisle|shelf|store|department)$/.test(source);
  if (source && !generalArea) {
    const matches = destination(source);
    if (matches.length !== 1) return reply("clarify", `Which mapped aisle or department should I check for ${item.label}?`, { pending: { action: "scan", itemId: id } });
    return reply("scan", `I’ll go to ${zoneLabel(matches[0])} and look for ${item.label}.`, { itemId: id, zoneId: matches[0].id });
  }
  const place = id === "milk" ? "the milk cooler" : zoneLabel(byZoneId.get(item.zoneId));
  return reply("scan", `I’ll go to ${place} and check ${id === "milk" ? "what’s on the shelf" : `for ${item.label}`}.`, {
    itemId: id, zoneId: item.zoneId,
  });
}

export function isReadOnlyStoreRequest(input) {
  const text = normalize(input).replace(/^(?:hey |ok |okay )?stock\s?trace\s+/, "").replace(/^please /, "");
  return /^(?:what (?:would|could) happen|what if|suppose|hypothetically|(?:show me|explain) how to|repeat|quote)\b/.test(text)
    || /^(?:(?:could|would|can|will) you )?(?:dont|do not|never|i dont want you to|i do not want you to) (?:actually )?(?:go|move|drive|navigate|check|scan|find|get|fetch|deliver|bring|take|put|set|place|leave|contact|message|notify|run|start)\b/.test(text);
}

function placementZone(raw) {
  const text = bare(raw.replace(/^(?:at|by|in|to)\s+/, ""));
  if (/^(?:(?:right |ight )?here(?: now)?|where (?:you are|youre)(?: parked)?(?: (?:right |ight )?now)?|your current (?:spot|position|location))$/.test(text)) {
    return CURRENT_CART_SPOT;
  }
  const matches = destination(raw);
  return matches.length === 1 ? matches[0].id : null;
}

function placeOnFloor(rawItem, rawZone, { previous, lastItemId } = {}) {
  const reference = /^(?:some|it|them|one|the item|that|this)$/.test(rawItem);
  const chosenItem = rawItem
    ? itemId(rawItem) ?? (reference ? previous?.itemId ?? lastItemId : null)
    : previous?.itemId;
  const item = STORE_COMMAND_ITEMS[chosenItem]?.zoneId ? chosenItem : null;
  const zone = rawZone ? placementZone(rawZone) : previous?.zoneId ?? null;
  const pending = { action: "place", itemId: item, zoneId: zone };
  if (!item) return reply("clarify", "Which product should I pick up from the shelf?", { pending });
  const label = item === "milk" ? "a carton of milk" : `one unit of ${STORE_COMMAND_ITEMS[item].label}`;
  if (!zone) return reply("clarify", `Where should I set ${label} down? Say “right here” or name a mapped aisle or department.`, { pending });
  return floorPlacementIntent(item, zone);
}

export function floorPlacementIntent(itemId, zoneId) {
  const item = STORE_COMMAND_ITEMS[itemId];
  const zone = byZoneId.get(zoneId);
  if (!item?.zoneId || (!zone && zoneId !== CURRENT_CART_SPOT)) return null;
  const label = itemId === "milk" ? "a carton of milk" : `one unit of ${item.label}`;
  const spot = zone ? `at ${zoneLabel(zone)}` : "beside the spot where I’m parked";
  return reply("place", `I’ll get ${label} and set it on the floor ${spot}.`, { itemId, zoneId });
}

function delivery(text, previous = {}) {
  let item = Object.hasOwn(STORE_COMMAND_ITEMS, previous.itemId) ? previous.itemId : null;
  let zone = byZoneId.has(previous.zoneId) ? previous.zoneId : null;
  const address = /(?:^|\s)(?:at|in|into|to|by)\s+(.+)$/.exec(text);
  const rawItem = address ? text.slice(0, address.index).trim() : text;
  const statedDestination = address ? destination(address[1]) : destination(text);
  const statedItem = itemId(rawItem);
  const omittedItem = !rawItem || /^(?:it|the item|item|something|this|that)$/.test(rawItem);
  if (address || statedDestination.length) zone = statedDestination.length === 1 ? statedDestination[0].id : null;
  if (statedItem) item = statedItem;
  else if (!omittedItem && (address || !statedDestination.length)) item = null;

  if (item && zone) {
    return reply("handoff", `Taking ${STORE_COMMAND_ITEMS[item].label} to ${zoneLabel(byZoneId.get(zone))} for a simulated handoff.`, {
      itemId: item, zoneId: zone,
    });
  }

  const pending = { action: "handoff", itemId: item ?? null, zoneId: zone ?? null };
  if (statedDestination.length > 1) {
    return reply("clarify", `Which destination? ${statedDestination.map(zoneLabel).join(" or ")}.`, { pending });
  }
  const supported = "whole grain oats or rechargeable AA batteries";
  if (!item && !zone) return reply("clarify", `What should I drop off, and where? Try a sample item such as ${supported}.`, { pending });
  if (!item) return reply("clarify", `Which item should I take to ${zoneLabel(byZoneId.get(zone))}? Try ${supported}.`, { pending });
  return reply("clarify", `Where should I drop off ${STORE_COMMAND_ITEMS[item].label}? Name a mapped aisle or department.`, { pending });
}

function reserve(text) {
  const portion = /\sfor\s(.+)$/.exec(text)?.[1] ?? "";
  const mentioned = portion || text
    .replace(/^(?:check|find|scan|look for|look in|do we have|is there|are there)\s+/, "")
    .replace(/^(?:(?:if|whether) )?(?:(?:theres|there is|there are) )?(?:any )?/, "")
    .replace(/\s+(?:in|from|at)\s+(?:the )?(?:back room|backroom|stock room|stockroom|reserve(?: bin| stock)?)$/, "");
  const item = itemId(mentioned);
  const generic = /^(?:the )?(?:stock|inventory|reserve(?: stock| bin| inventory)?|back room(?: stock| inventory)?|backroom(?: stock| inventory)?|stock room|stockroom)$/.test(mentioned);
  if (item === "rolled-oats" || generic && !portion) {
    return reply("mission", "Starting the reserve-stock check for whole grain oats.", { mission: "stock", itemId: "rolled-oats" });
  }
  return reply("unsupported", "The reserve inventory demo is configured for whole grain oats. Ask to check reserve stock for oats or request a shelf scan.");
}

const missions = [
  ["sweep", /^(?:(?:run|start|do) (?:the |a )?(?:full store |store )?sweep|(?:scan|sweep) (?:the )?(?:(?:whole|entire|full) store|store|all (?:the )?(?:shelves|aisles)|everything)|sweep)$/, "Starting the full-store sweep."],
  ["path", /^(?:(?:run|start) (?:the )?(?:path|pathway) patrol|(?:patrol|scan|check) (?:the )?(?:path|paths|pathway|pathways|walkway|walkways|corridor)|pathway patrol)$/, "Starting the pathway patrol."],
  ["assist", /^(?:(?:run|start) (?:the )?customer (?:assist|assistance|demo)|(?:assist|help) (?:a|the) customer|customer (?:assist|assistance|demo))$/, "Starting the simulated customer assistance mission."],
  ["restock", /^(?:(?:run|start|play|show) (?:me )?(?:the )?(?:pitch |standard )?restock(?: demo| mission)?|pitch(?: restock)? demo|restock demo)$/, "Opening the pitch restock demo."],
];

export function interpretStoreCommand(input, pending = null, lastItemId = null) {
  const text = normalize(input)
    .replace(/^(?:hey |ok |okay )?stock\s?trace\s+/, "")
    .replace(/^(?:(?:can|could|would|will) you\s+)?(?:please\s+)?/, "")
    .replace(/\s+(?:please|for me|thanks|thank you)$/, "")
    .replace(/^(?:actually|no|instead|make that|i meant)\s+/, "");

  if (!text) return reply("clarify", "Type or say a command. Try “Scan aisle 8” or “Help.”", { pending });
  if (/^(?:help|commands|what can you do|what (?:can|should) i (?:say|ask)|show (?:me )?(?:the )?commands)$/.test(text)) {
    return reply("help", "Try an example command to dispatch a store mission. You can also say pause, resume, or cancel.", { pending });
  }
  if (/^(?:status|(?:mission|current|cart) status|whats (?:the )?(?:status|progress)|where are you|what are you doing)$/.test(text)) {
    return reply("status", "Checking mission status.", { pending });
  }
  if (/^(?:pause|hold|wait)(?: (?:the )?(?:mission|cart|robot|there))?$/.test(text)) return reply("pause", "Pausing the cart.", { pending });
  if (/^(?:resume|continue|carry on)(?: (?:the )?mission)?$/.test(text)) return reply("resume", "Resuming the mission.", { pending });
  if (/^(?:cancel|stop|abort|never mind|nevermind)(?: (?:the )?(?:mission|cart|command|request|that))?$/.test(text)) {
    return reply("cancel", "Canceling the current request.");
  }

  for (const [mission, pattern, message] of missions) {
    if (pattern.test(text)) return reply("mission", message, { mission });
  }

  const floorRequest = /^(?:go )?(?:get|grab|pick up|fetch|collect) (.+?) (?:and|then) (?:put|set|place|leave) (?:it|them|some) (?:on|onto) (?:the )?floor(?: (.+))?$/.exec(text)
    ?? /^(?:put|set|place|leave) (.+?) (?:on|onto) (?:the )?floor(?: (.+))?$/.exec(text);
  if (floorRequest) {
    return placeOnFloor(floorRequest[1], floorRequest[2] ?? "", { lastItemId });
  }

  const drop = /^(?:drop\s*off|deliver|bring|hand\s*off|take)(?:\s+(.+))?$/.exec(text);
  const splitDrop = /^drop\s+(.+?)\s+off(?:\s+(.*))?$/.exec(text);
  if (splitDrop) return delivery([splitDrop[1], splitDrop[2]].filter(Boolean).join(" "));
  if (drop && !/^me(?:\s|$)/.test(drop[1] ?? "")) return delivery(drop[1] ?? "");

  const move = /^(?:(?:go|move|drive|navigate|head|return)(?: back)?|take me|bring me|route me)(?:\s+(?:(?:to|toward|towards)\s+)?(.+))?$/.exec(text);
  if (move) return forZone("navigate", move[1] ?? "");

  const backroom = /\b(?:reserve (?:stock|bin|inventory)|reserve|back room|backroom|stock room|stockroom)\b/.test(text);
  const plainRoom = /^(?:scan|check|inspect) (?:the )?(?:stockroom|stock room|backroom|back room)$/.test(text);
  if (backroom && !plainRoom && /^(?:check|find|scan|look (?:in|for)|do we have|is there|are there)\b/.test(text)) return reserve(text);

  const stockCheck = /^(?:get|fetch) (.+?)(?: from (.+?))? and (?:check|see|tell me) (?:if|whether) (?:its|it is|theyre|they are) (?:there|available|in stock)$/.exec(text)
    ?? /^(?:(?:check|see) (?:if|whether)|is|are) (.+?)(?: is| are)? (?:there|available|in stock|on the shelf)$/.exec(text)
    ?? /^(?:check for|do we have|(?:is|are) there) (.+)$/.exec(text);
  if (stockCheck) {
    const item = scanItem(stockCheck[1], stockCheck[2]);
    if (item) return item;
  }
  const find = /^(?:(?:find|locate|search for|look for)|where (?:is|are)|where can i find)(?:\s+(.+))?$/.exec(text);
  if (find) {
    return scanItem(find[1] ?? "") ?? reply("unsupported", "I couldn’t find that item in the simulated catalog. Try milk, whole grain oats, or a scan by aisle or department.");
  }

  const scan = /^(?:scan|check|inspect)(?:\s+(.+))?$/.exec(text);
  if (scan) {
    const place = (scan[1] ?? "").replace(/^(?:the\s+)?(?:shelves|shelf|labels)\s+(?:in|at|on|by|of)\s+/, "");
    return scanItem(place) ?? forZone("scan", place);
  }

  if (pending?.action === "place" && !isReadOnlyStoreRequest(input)) {
    const productReply = itemId(text);
    return placeOnFloor(productReply ? text : "", productReply ? "" : text, { previous: pending, lastItemId });
  }
  if (pending?.action === "handoff") return delivery(text, pending);
  if (pending?.action === "scan" && STORE_COMMAND_ITEMS[pending.itemId]) {
    return scanItem(STORE_COMMAND_ITEMS[pending.itemId].label, text);
  }
  if (pending?.action === "navigate" || pending?.action === "scan") return forZone(pending.action, text);
  return reply("unsupported", "Tell me which product you want checked or where you want the cart to go.");
}
