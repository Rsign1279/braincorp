import { AISLES, DEPARTMENTS } from "./layout.js";
import { CURRENT_CART_SPOT, STORE_COMMAND_ITEMS as missionItems, STORE_COMMAND_ZONES } from "./mission.js";
import { PILOT_OPERATIONS, validatePilotTask } from "./pilot-actions.js";
import { matchPilotOperation } from "./pilot-language.js";
import { pilotCatalogByBarcode } from "./pilot-inventory.js";

export const storeCommandHelp = [
  "Scan the whole store",
  "Search the whole store for items on the ground",
  "Search the whole store for floor items and put them back where they belong",
  "Find whole grain oats across all locations",
  "Run a cycle count in Electronics",
  "Restock whole grain oats",
  "Audit receiving for shipment SHIP-101",
  "Scan aisle eight",
  "Go to Electronics",
  "Patrol the pathway",
  "Check reserve stock for oats",
  "Find rechargeable AA batteries",
  "Check if the milk is in stock",
  "Get milk and put it on the floor right here",
  "Put it back on its original shelf",
  "Report inventory for each item on the shelf and in the back room",
  "Drop off oats at Customer Service",
  "Assist a customer",
  "Run the pitch restock demo",
  "Look up barcode 0291042600031",
  "Trace shipment SHIP-101",
  "Show the manager task board",
  "Status",
];

const itemAliases = {
  "rolled-oats": ["oat", "oats", "wholegrain oats", "oatmeal"],
  "rechargeable-aa": ["battery", "batteries", "aa", "aa battery", "aa batteries", "a a batteries", "double a batteries", "rechargeable battery", "rechargeable batteries", "rechargeable aa", "rechargeable aa battery", "rechargeable double a batteries"],
  cereal: ["demo cereal"],
  milk: ["carton of milk", "cartons of milk", "milk carton", "milk cartons", "whole milk", "whole dairy milk", "carton of whole milk"],
  "2-percent-milk": ["2 percent milk", "two percent milk", "2 milk", "reduced fat milk", "carton of 2 percent milk", "carton of two percent milk", "carton of 2 milk"],
  "skim-milk": ["skim", "skimmed milk", "nonfat milk", "non fat milk", "fat free milk", "carton of skim milk"],
  puzzle: ["jigsaw puzzle", "jigsaw puzzles", "landscape jigsaw", "500 piece puzzle", "500 piece jigsaw puzzle"],
};

export const STORE_COMMAND_ITEMS = Object.fromEntries(missionItems.map(({ id, label, zoneId }) => [
  id, { label, zoneId, aliases: itemAliases[id] ?? [] },
]));

const extraZones = [
  { id: "dock", name: "Service dock", aliases: ["dock", "receiving", "receiving dock", "start point", "starting point", "staging", "staging area"] },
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
  milk: ["milk cooler", "milk fridge", "milk section", "milk aisle"],
  "pet-foods": ["pet food", "pets", "pet supplies"],
  "photo": ["photo", "one hour photo"],
  "registers": ["register", "checkout", "checkouts", "cash registers"],
  "restrooms-north": ["restroom", "bathroom", "bathrooms", "north bathrooms", "north restrooms", "north restroom"],
  "restrooms-south": ["restroom", "bathroom", "bathrooms", "south bathrooms", "south restrooms", "south restroom"],
  "sporting-goods": ["sports", "sporting", "sports gear"],
  "stockroom": ["stock room", "backroom", "back room", "back", "back of house", "reserve", "reserve room", "reserve stockroom"],
  "tire-lube": ["tire and lube", "tire center", "tire centre", "tire shop", "tyre centre"],
};

function normalize(text) {
  return String(text ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/['’]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
}

function commandText(input) {
  return normalize(String(input ?? "").replace(/^\s*never mind\s*[,;.!]\s*(?=\S)/i, ""))
    .replace(/^(?:(?:(?:hey|ok|okay) )?stock\s?trace |(?:actually|no(?! need to\b)|instead|make that|i meant) |(?:can|could|would|will) you |i (?:need|want|would like|d like) you to |please )+/, "")
    .replace(/(?:\s+(?:please|for me|thanks|thank you|(?:(?:right|ight) )?now))+$/, "")
    .trim();
}

const mappedZoneIds = new Set(STORE_COMMAND_ZONES.map(zone => zone.id));
const mappedZoneLabels = new Map(STORE_COMMAND_ZONES.map(({ id, label }) => [id, label]));
const zones = [...AISLES, ...DEPARTMENTS, ...extraZones].filter(zone => mappedZoneIds.has(zone.id));
const byZoneId = new Map(zones.map(zone => [zone.id, zone]));
const zoneIndex = new Map();
for (const zone of zones) {
  const alternatives = [zone.id, zone.name, mappedZoneLabels.get(zone.id), ...(zone.aliases ?? zoneAliases[zone.id] ?? [])];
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

function bareZone(raw) {
  return bare(bare(raw).replace(/^(?:at|to|in|by|into|near|towards?)\s+/, ""));
}

function destination(raw) {
  const text = bareZone(raw).replace(/^(aisle|isle) zero /, "$1 ");
  const aisle = /^(?:aisle|isle)\s+(?:(?:number|no)\s+)?([a-z]+|\d+(?:st|nd|rd|th)?)$/.exec(text) ??
    /^([a-z]+|\d+(?:st|nd|rd|th)?)\s+(?:aisle|isle)$/.exec(text);
  if (aisle) {
    const digit = /^\d+/.exec(aisle[1]);
    const number = digit ? Number(digit[0]) : Math.max(cardinal.indexOf(aisle[1]), ordinal.indexOf(aisle[1])) + 1;
    if (AISLES[number - 1]) return [AISLES[number - 1]];
  }
  return zoneIndex.get(text) ?? zoneIndex.get(text.replace(/\s+(?:department|section|zone|area|shelves|shelf)$/, "")) ?? [];
}

function itemId(text) {
  return itemIndex.get(bare(text).replace(/^(?:one|1|any)\s+/, "").replace(/^(?:case|box|pack)\s+of\s+/, ""));
}

const milkItem = id => ["milk", "2-percent-milk", "skim-milk"].includes(id);
const milkReference = /^(?:(?:this|that|the|same|exact|specific|very)\s+)+(?:milk|(?:type|kind|variety) of milk)$/;
const exactMilkRequest = text => milkReference.test(text.replace(/^exactly /, "")) && /\b(?:exact|exactly|specific|same|type|kind|variety)\b/.test(text);
const inventoryItem = text => itemId(bare(text).replace(/^(?:cartons?|jugs?) of /, ""));

function referencedMilk(lastItemId, context) {
  return [context.carrying?.itemId, lastItemId,
    context.floorItems?.find(row => row.placementId === context.lastPlacedId)?.itemId]
    .find(id => milkItem(id) && Object.hasOwn(STORE_COMMAND_ITEMS, id));
}

function zoneLabel(zone) {
  if (Number.isInteger(zone.number)) return `Aisle ${zone.number}`;
  const direction = /-(north|south)$/.exec(zone.id);
  return direction ? `${zone.name} (${direction[1]})` : zone.name;
}

function reply(action, message, options = {}) {
  return { action, message, pending: null, ...options };
}

const floorPlacementId = /^floor-[1-9]\d{0,8}$/;

function returnablePlacements({ floorItems, carrying } = {}) {
  const floor = Array.isArray(floorItems) ? floorItems.filter(Boolean) : [];
  return [...floor, ...(carrying?.placementId && !floor.some(row => row.placementId === carrying.placementId) ? [carrying] : [])]
    .filter(row => typeof row.placementId === "string" && floorPlacementId.test(row.placementId) && Object.hasOwn(STORE_COMMAND_ITEMS, row.itemId)
      && STORE_COMMAND_ITEMS[row.itemId].zoneId === row.originZoneId && byZoneId.has(row.originZoneId));
}

export function shelfReturnIntent(placementId, itemId, context) {
  const placed = returnablePlacements(context).find(row => row.placementId === placementId);
  if (!placed || (itemId != null && placed.itemId !== itemId)) return null;
  const label = STORE_COMMAND_ITEMS[placed.itemId].label;
  return reply("return", `I’ll put the ${label.toLowerCase()} back on its original shelf in ${zoneLabel(byZoneId.get(placed.originZoneId))}.`, {
    placementId: placed.placementId, itemId: placed.itemId,
  });
}

export function storeInventoryIntent(itemId = null, zoneId = null) {
  if ((itemId != null && !Object.hasOwn(STORE_COMMAND_ITEMS, itemId)) || (zoneId != null && !byZoneId.has(zoneId))) return null;
  const product = itemId == null ? "the demo catalog" : STORE_COMMAND_ITEMS[itemId].label;
  const zone = zoneId == null ? "" : ` at ${zoneLabel(byZoneId.get(zoneId))}`;
  return reply("inventory", `I’ll check ${product}${zone} and report the verified counts.`, {
    ...(itemId != null && { itemId }), ...(zoneId != null && { zoneId }),
  });
}

const retrievalOrigin = /^(?:you|we) (?:(?:first|originally) )?(?:(?:got|took|picked up|grabbed|collected) (?:it|that|them)(?: from)?|found (?:it|that|them))$/;

function describesOrigin(text) {
  if (text.startsWith("where ")) return retrievalOrigin.test(text.slice(6));
  const match = /^(?:(?:its|the) )?(?:(?:same|exact|very|original) )*(?:shelf|aisle|slot|bay|spot|place|cooler)(?: (.+))?$/.exec(text);
  return Boolean(match && (!match[1] || retrievalOrigin.test(match[1].replace(/^(?:that|where) /, ""))));
}
const unqualifiedReturn = /^(?:(?:(?:the|this|that) )?(?:item|thing|product|carton|one)|it|this|that|what)$/;
const backVerbs = /\b(?:put|place|set|bring|take|return|restore)\b/g;

function returnRequest(text) {
  function command(source, description = "") {
    const back = /^(?:put|place|set|bring|take) (.+?) (?:(?:right|straight|exactly) )?back(?: (?:(?:to|into|in|on|onto|at) (.+)|(where .+)))?$/.exec(source);
    if (back) return { subject: back[1], destination: back[2] ?? back[3], description };
    const reverse = /^(?:(?:put|place|set|bring|take) back|return|restore) (?!to\b)(.+?)(?: (?:to|into|in|onto|at|on) (.+))?$/.exec(source);
    if (reverse) return { subject: reverse[1], destination: reverse[2], description };
    return null;
  }
  const direct = command(text);
  if (direct || !/^(?:(?:yo|hey) )?(?:you know|remember|do you remember|about|the |this |that )\b/.test(text)) return direct;
  for (const match of [...text.matchAll(backVerbs)].reverse()) {
    if (match.index === 0) continue;
    const description = text.slice(0, match.index).trim();
    if (/\b(?:dont|do not|not|never|avoid|should (?:i|we|you)|(?:asked|told) (?:you|me|us) to|(?:i|we|they) said|how to)(?: (?:actually|please))?$/.test(description)) continue;
    const request = command(text.slice(match.index), description);
    if (request) return request;
  }
  return null;
}

function requestedReturnName(text) {
  return text.trim()
    .replace(/^(?:(?:yo|hey) )?(?:(?:you know|remember|do you remember|about) )?/, "")
    .replace(/^(?:(?:the|this|that|a|an|one) |(?:most recent|latest|last) )+/, "")
    .split(/\s+(?:that|which|who|you|we|i|on|from|off|in|at)\b/, 1)[0].trim();
}

function placementNumber(row) {
  return row.placementId.slice("floor-".length);
}

function returnChoice(text, pending) {
  const named = /^(?:floor|placement|number) ([1-9]\d*)$/.exec(text);
  if (named) return `floor-${named[1]}`;
  if (pending?.action !== "return" || !pending.placementChoices) return null;
  if (/^[1-9]\d*$/.test(text)) return `floor-${text}`;
  const choice = text.replace(/ (?:one|placement)$/, "");
  const numbered = /^([1-9]\d*)(?:st|nd|rd|th)$/.exec(choice);
  const index = numbered ? Number(numbered[1]) - 1 : ordinal.indexOf(choice);
  return pending.placementChoices[index] ?? null;
}

function chooseReturn({ subject, destination: rawDestination, description = "" }, context, pending) {
  const selector = requestedReturnName(subject);
  const confirmedId = returnChoice(selector, pending);
  if (!confirmedId && asksForMultipleUnits(subject)) return oneItemOnly();
  const candidates = returnablePlacements(context);
  if (!candidates.length) return reply("clarify", "Pick up and set down a tracked item first. Then I can put it back on its original shelf.");

  const described = requestedReturnName(description);
  const namedProduct = unqualifiedReturn.test(selector) && described && !unqualifiedReturn.test(described) ? described : selector;
  const productId = itemId(namedProduct);
  const generic = unqualifiedReturn.test(namedProduct);
  if (!confirmedId && !productId && !generic) {
    return reply("clarify", "Which tracked item should I return? Name the product or placement number.", { pending: { action: "return" } });
  }
  let matching = candidates.filter(row => {
    if (confirmedId) return row.placementId === confirmedId;
    if (namedProduct === "milk") return milkItem(row.itemId);
    return generic || row.itemId === productId;
  });
  const requestedLocation = rawDestination && !describesOrigin(rawDestination) ? destination(rawDestination) : null;
  if (requestedLocation) {
    matching = matching.filter(row => requestedLocation.length === 1 && row.originZoneId === requestedLocation[0].id);
    if (!matching.length) return reply("unsupported", "A tracked item can only go back to the exact shelf it came from. Ask me to put it back on its original shelf.", { handled: true });
  }
  const latest = matching.find(row => row.placementId === context.lastPlacedId);
  const recent = /\b(?:just|last|latest|most recent)\b/.test(`${subject} ${description}`);
  if (latest && (generic || recent)) matching = [latest];
  if (matching.length === 1) return shelfReturnIntent(matching[0].placementId, matching[0].itemId, context);
  if (!matching.length) {
    return reply("clarify", "That item doesn’t match a tracked placement on the floor. Which tracked placement should I return?", { pending: { action: "return" } });
  }
  const options = matching.map(row => {
    const location = byZoneId.get(row.zoneId);
    return `placement ${placementNumber(row)}, ${STORE_COMMAND_ITEMS[row.itemId].label}${location ? ` at ${zoneLabel(location)}` : ""}`;
  });
  return reply("clarify", `Which one should I return? ${options.join(" or ")}.`, {
    pending: { action: "return", placementChoices: matching.map(row => row.placementId) },
  });
}

const allItems = /^(?:(?:each|every|all) (?:of the )?(?:(?:demo|tracked|catalog) )?(?:items?|products?)|everything|(?:the )?(?:demo |store )?inventory)\b/;
function inventoryRequest(text) {
  const inventory = /^(?:(?:check|report|show(?: me)?|give me|deliver|get|look up|take) (?:me )?(?:the |an? )?)?inventory(?: (?:status|report|count|counts))?(?: (?:for|of|at|in) (.+))?$/.exec(text);
  if (inventory) return { subject: inventory[1] ?? "" };
  const aggregate = /^(?:(?:show me|tell me|give me|report|deliver) (?:(?:the )?(?:stock |inventory )?(?:status|count|counts) (?:for|of) )?)?how (?:many|much) (?:of )?(.+)$/.exec(text);
  if (aggregate && allItems.test(aggregate[1])) return { subject: aggregate[1] };
  return null;
}

function resolveInventory({ subject }, lastItemId, context, previous) {
  if (!subject || allItems.test(subject)) return storeInventoryIntent(null, previous?.zoneId);
  const [, name, source] = /^(.+?)(?: (?:at|in|on|across) (.+))?$/.exec(subject);
  const location = source && !generalArea.test(source) ? choicesFor(source) : [];
  const zoneId = location[0]?.id ?? previous?.zoneId;
  const exactType = exactMilkRequest(name);
  const directId = inventoryItem(name) ?? (previous?.milkOptions ? itemId(`${name} milk`) : null);
  const id = directId ?? (exactType ? referencedMilk(lastItemId, context) : itemReference.test(name) ? lastItemId : null);
  if (!id && exactType) {
    return reply("clarify", "Which milk should I check? Whole, 2 percent, or skim?", { pending: { action: "inventory", milkOptions: true, zoneId } });
  }
  if (id && location.length <= 1 && (!source || generalArea.test(source) || zoneId)) return storeInventoryIntent(id, zoneId);
  if (!id && !source) {
    const matches = choicesFor(name);
    if (matches.length === 1) return storeInventoryIntent(null, matches[0].id);
  }
  return reply("unsupported", "Inventory checks cover tracked demo items and mapped locations. Try whole, 2 percent, or skim milk.", { handled: true });
}

function choicesFor(text, choices = []) {
  const matches = destination(text);
  if (matches.length) return matches;
  const choice = bareZone(text).replace(/\s+(?:one|option|stop)$/, "");
  const numeric = /^(\d{1,2})(?:st|nd|rd|th)$/.exec(choice);
  const index = numeric ? Number(numeric[1]) - 1 : ordinal.indexOf(choice);
  if (index >= 0) return choices[index] ? [byZoneId.get(choices[index])] : [];
  const candidates = choices.map(id => byZoneId.get(id)).filter(Boolean);
  if (choice === "last") return candidates.slice(-1);
  const byName = candidates.filter(zone => normalize(zone.id).split(" ").includes(choice));
  return byName.length || choices.length ? byName : destination(`aisle ${choice}`);
}

function forZone(action, input, previous) {
  const matches = choicesFor(input, previous?.choices);
  if (matches.length === 1) {
    const [zone] = matches;
    const message = action === "scan" ? `Scanning ${zoneLabel(zone)}.` : `Navigating to ${zoneLabel(zone)}.`;
    return reply(action, message, { zoneId: zone.id });
  }
  const vague = /^(?:(?:the )?(?:aisle|department|shelves|shelf)|to|there)?$/.test(input);
  const message = matches.length > 1
    ? `Which one did you mean? ${matches.map(zoneLabel).join(" or ")}.`
    : vague ? "Which aisle or department?" : "I couldn’t match that to a mapped stop. Name an aisle from 1 to 14 or a department.";
  const choices = matches.length > 1 ? matches.map(zone => zone.id) : previous?.choices;
  return reply("clarify", message, { pending: { action, ...(choices && { choices }) } });
}

const generalArea = /^(?:the |an? |its )?(?:aisle|shelf|shelves|store|department|cooler|fridge)$/;
const itemReference = /^(?:(?:(?:the|this|that|same|exact) )*(?:item|product|carton)|some|it|them|one|this|that|something)$/;

function scanItem(raw, source = "", previous) {
  const id = itemId(normalize(raw).replace(/^any /, ""));
  const item = STORE_COMMAND_ITEMS[id];
  if (!item) return null;
  if (!item.zoneId) {
    return reply("unsupported", `${item.label} is available for a simulated handoff. Its shelf is outside this map.`, { handled: true });
  }
  if (source && !generalArea.test(source)) {
    const matches = choicesFor(source, previous?.choices);
    if (matches.length !== 1) {
      const where = matches.length > 1 ? matches.map(zoneLabel).join(" or ") : "Which mapped aisle or department";
      const choices = matches.length > 1 ? matches.map(zone => zone.id) : previous?.choices;
      return reply("clarify", `${where} should I check for ${item.label}?`, {
        pending: { action: "scan", itemId: id, ...(choices && { choices }) },
      });
    }
    return reply("scan", `I’ll go to ${zoneLabel(matches[0])} and look for ${item.label}.`, { itemId: id, zoneId: matches[0].id });
  }
  const place = id === "milk" ? "the milk cooler" : zoneLabel(byZoneId.get(item.zoneId));
  return reply("scan", `I’ll go to ${place} and check ${id === "milk" ? "what’s on the shelf" : `for ${item.label}`}.`, {
    itemId: id, zoneId: item.zoneId,
  });
}

export function isReadOnlyStoreRequest(input) {
  const text = commandText(input);
  const raw = String(input ?? "");
  const openingQuote = raw.search(/["'“‘]/);
  const prefix = openingQuote >= 0 ? normalize(raw.slice(0, openingQuote)) : null;
  const quoted = prefix === "" || prefix && /^(?:(?:(?:hey|ok|okay) )?stock\s?trace |(?:actually|please|(?:can|could|would|will) you) )+$/.test(`${prefix} `);
  const asksLocation = /^(?:where (?:is|are)|tell me where)\b/.test(text)
    && !/^(?:where are you|where is (?:the )?(?:cart|robot))$/.test(text)
    && !itemId(stockSubject(text)?.product ?? "");
  return Boolean(quoted) || asksLocation
    || /^(?:what (?:would|could|will) happen|what happens|what if|if (?:i|you|the cart)|(?:would|can|could) (?:the cart|stocktrace)|is (?:the cart|stocktrace) allowed|suppose|imagine|hypothetically|(?:just )?(?:repeat|quote|say)|i (?:said|did not say)|for example|without (?:moving|doing))\b/.test(text)
    || (/^what (?:do|does|are|is|can)\b/.test(text) && !/^(?:what can you do|what are you doing|what can i (?:say|ask))$/.test(text))
    || /^(?:(?:show me|tell me|explain(?: to me)?|describe) )?(?:why|how\b(?! (?:many|much)\b))\b/.test(text)
    || /^(?:whats your (?:name|purpose)|who are you|tell me about (?:yourself|stocktrace)|(?:hello|hi|hey|thanks|thank you|good (?:morning|afternoon|evening))$)\b/.test(text)
    || /^(?:where (?:would|should|could) you|which way|are you (?:able|allowed)|the (?:phrase|command|request)|mind not|you (?:shouldnt|mustnt|neednt)|i (?:dont|do not) want (?:the )?(?:cart|robot|stocktrace) to)\b/.test(text)
    || /^(?:(?:maybe |perhaps )?not|dont|do not|never(?! mind$)|i (?:dont|do not) (?:want|need) you to|no need to|hold off)\b/.test(text)
    || /\b(?:dont|do not|never|avoid|should (?:i|we)|(?:i|we|they) said)(?: (?:actually|please))? (?:put|place|set|bring|take|return|restore)\b.+\bback\b/.test(text)
    || /\bbut (?:dont|do not|never) (?:actually )?(?:do it|start|run it|move|execute)\b/.test(text)
    || /\b(?:only )?after (?:i|we) (?:say|confirm|tell you|give you)\b/.test(text)
    || /[;,]\s*(?:don['’]t|do not|never) (?:actually )?(?:do it|start|run it|move|execute)\b/i.test(raw);
}

const herePattern = /^(?:(?:right |ight |over )?here(?: now)?|(?:right |exactly )?where (?:you are|youre|you started)(?: (?:parked|standing))?(?: (?:right |ight )?now)?|(?:beside|next to) (?:you|the cart)|your current (?:spot|position|location))$/;
const multipleUnits = /^(?:(?:a |an |one |1 )?(?:case|box|pack|bundle) of |(?:0|[2-9]\d*|1\d+|zero|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|several|both|all|a (?:few|couple(?: of)?))\b)/;
const asksForMultipleUnits = text => /\b(?:cartons|jugs|cases)\b/.test(text)
  || (multipleUnits.test(text) && !/^(?:2(?: percent)?|two percent) milk$/.test(text));

function oneItemOnly() {
  return reply("unsupported", "The cart can carry one item per trip. Tell me which single item to move.", { handled: true });
}

function placementZone(raw, choices) {
  const text = bare(raw.replace(/^(?:(?:down )?(?:on|onto) (?:the )?(?:floor|ground) |(?:at|by|in|to) )/, ""));
  if (herePattern.test(text)) {
    return CURRENT_CART_SPOT;
  }
  const matches = choicesFor(text, choices);
  return matches.length === 1 ? matches[0].id : null;
}

function placeOnFloor(rawItem, rawZone, { previous, lastItemId } = {}) {
  const [, rawProduct, statedSource] = /^(.*?)(?:\s+from\s+(.+))?$/.exec(rawItem);
  const source = statedSource ?? previous?.source;
  const product = rawProduct.replace(/^me\s+/, "");
  if (asksForMultipleUnits(product)) return oneItemOnly();
  const chosenItem = product
    ? itemId(product) ?? (itemReference.test(product) ? previous?.itemId ?? lastItemId : null)
    : previous?.itemId;
  const item = STORE_COMMAND_ITEMS[chosenItem]?.zoneId ? chosenItem : null;
  const zone = rawZone ? placementZone(rawZone, previous?.choices) : previous?.zoneId ?? null;
  const matches = zone || !rawZone ? [] : destination(rawZone);
  const choices = matches.length > 1 ? matches.map(value => value.id) : previous?.choices;
  const pending = { action: "place", itemId: item, zoneId: zone, ...(source && { source }), ...(choices && { choices }) };
  if (!item) return reply("clarify", "Which product should I pick up from the shelf?", { pending });
  const home = byZoneId.get(STORE_COMMAND_ITEMS[item].zoneId);
  if (source && !generalArea.test(source) && (destination(source).length !== 1 || destination(source)[0].id !== home.id)) {
    return reply("unsupported", `I can pick up ${STORE_COMMAND_ITEMS[item].label} from its mapped shelf at ${zoneLabel(home)}. Ask me to check a different aisle if needed.`, { handled: true });
  }
  const label = item === "milk" ? "a carton of milk" : `one unit of ${STORE_COMMAND_ITEMS[item].label}`;
  if (!zone) {
    const hint = matches.length > 1 ? matches.map(zoneLabel).join(" or ") : "Say “right here” or name a mapped aisle or department.";
    return reply("clarify", `Where should I set ${label} down? ${hint}`, { pending });
  }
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

function delivery(text, previous = {}, lastItemId) {
  let item = Object.hasOwn(STORE_COMMAND_ITEMS, previous.itemId) ? previous.itemId : null;
  let zone = byZoneId.has(previous.zoneId) ? previous.zoneId : null;
  const address = /(?:^|\s)(?:at|in|into|to|by)\s+(.+)$/.exec(text);
  const here = /^(.+?) ((?:right )?here)$/.exec(text);
  const requested = (address ? text.slice(0, address.index).trim() : here?.[1] ?? text).replace(/\s+(?:at|in|into|to|by)$/, "");
  const [, rawItem, source] = /^(.*?)(?:\s+from\s+(.+))?$/.exec(requested);
  if (asksForMultipleUnits(rawItem)) return oneItemOnly();
  if (source && destination(source)[0]?.id !== "dock") {
    return reply("unsupported", "Handoff samples load at the service dock. For shelf pickup, tell me where to set the item down on the floor.", { handled: true });
  }
  const statedDestination = choicesFor(address ? address[1] : text, previous.choices);
  const statedItem = itemId(rawItem);
  const omittedItem = !rawItem || itemReference.test(rawItem);
  if (address || statedDestination.length || here) zone = statedDestination.length === 1 ? statedDestination[0].id : null;
  if (statedItem) item = statedItem;
  else if (itemReference.test(rawItem) && rawItem !== "something") item ??= lastItemId;
  else if (!omittedItem && (address || !statedDestination.length)) item = null;

  if (item && zone) {
    return reply("handoff", `Taking ${STORE_COMMAND_ITEMS[item].label} to ${zoneLabel(byZoneId.get(zone))} for a simulated handoff.`, {
      itemId: item, zoneId: zone,
    });
  }

  const choices = statedDestination.length > 1 ? statedDestination.map(value => value.id) : here ? null : previous.choices;
  const pending = { action: "handoff", itemId: item ?? null, zoneId: zone ?? null, ...(choices && { choices }) };
  if (here && item) {
    return reply("clarify", `For a floor drop here, say “Put ${STORE_COMMAND_ITEMS[item].label} on the floor here.” For a handoff, name a mapped stop.`, { pending });
  }
  if (statedDestination.length > 1) {
    return reply("clarify", `Which destination? ${statedDestination.map(zoneLabel).join(" or ")}.`, { pending });
  }
  const supported = "whole grain oats or rechargeable AA batteries";
  if (!item && !zone) return reply("clarify", `What should I drop off, and where? Try a sample item such as ${supported}.`, { pending });
  if (!item) return reply("clarify", `Which item should I take to ${zoneLabel(byZoneId.get(zone))}? Try ${supported}.`, { pending });
  return reply("clarify", `Where should I drop off ${STORE_COMMAND_ITEMS[item].label}? Name a mapped aisle or department.`, { pending });
}

function reserve({ product, source }) {
  const item = itemId(product);
  const generic = /^(?:the )?(?:stock|inventory|(?:reserve|back room|backroom|stock room|stockroom)(?: stock| bin| inventory)?)$/.test(product);
  if (item === "rolled-oats" || generic && !source) {
    return reply("mission", "Starting the reserve-stock check for whole grain oats.", { mission: "stock", itemId: "rolled-oats" });
  }
  return reply("unsupported", "The reserve inventory demo is configured for whole grain oats. Ask to check reserve stock for oats or request a shelf scan.", { handled: true });
}

const missions = [
  ["sweep", /^(?:(?:run|start|do) (?:the |a )?(?:full store |store )?sweep|(?:go )?(?:scan|sweep|search) (?:the )?(?:(?:whole|entire|full) store|store|all (?:the )?(?:shelves|aisles)|every (?:aisle|shelf|department)|everything)|sweep)$/, "Starting the full-store sweep."],
  ["path", /^(?:(?:run|start) (?:the )?(?:path|pathway) patrol|(?:patrol|scan|check) (?:(?:all )?the |all )?(?:path|paths|pathway|pathways|walkway|walkways|corridor|corridors)|pathway patrol)$/, "Starting the pathway patrol."],
  ["assist", /^(?:(?:run|start) (?:the )?customer (?:assist|assistance|demo)|(?:assist|help) (?:a|the) customer|customer (?:assist|assistance|demo))$/, "Starting the simulated customer assistance mission."],
  ["restock", /^(?:(?:run|start|play|show) (?:me )?(?:the )?(?:pitch |standard )?restock(?: demo| mission)?|pitch(?: restock)? demo|restock demo)$/, "Opening the pitch restock demo."],
];

const floorObjects = /^(?:(?:any |all |the |every )?(?:items?|products?|stock|stuff|anything|everything) (?:you find )?(?:on|off) (?:the )?(?:floor|ground)|(?:any |all |the |every )?(?:dropped|floor|fallen) (?:items?|products?|stock))$/;
const floorReturnClause = /^(?:pick (?:them|it) up and )?(?:(?:return|restore) (?:them|it|each(?: item)?|what you find)(?: to (?:the |its |their )?(?:original |correct |right )?(?:shelves|shelf|slots|aisles|(?:place|places) they belong))?|put (?:them|it|each(?: item)?|what you find)(?: right)? back(?: (?:where (?:they|it) belong(?:s)?|(?:on|in|onto|to) (?:their |its |the )?(?:original |right |correct )?(?:shelves|shelf|slots|aisles)))?)$/;

function floorPatrolCommand(text) {
  if (/^(?:(?:(?:run|start|do) (?:a |the )?)?(?:store )?floor (?:recovery|cleanup)|clean up (?:the )?(?:(?:whole|entire) )?(?:store|store floors))$/.test(text)) return "floor-recovery";
  const compound = /^(.+?) (?:and then|then|and) ((?:pick|put|return|restore|take|move|bring|throw|discard)\b.+)$/.exec(text);
  const request = compound?.[1] ?? text;
  const followup = compound?.[2];
  const search = /^(?:go and )?(?:search|scan|check|inspect|patrol|sweep|look (?:through|around)) (?:the )?(?:(?:whole|entire|full) store|store(?: wide)?|all (?:the )?(?:store )?aisles|every (?:aisle|department))(?: (?:and|including) (?:the )?(?:back ?room|stock ?room))? for (.+)$/.exec(request);
  const pickup = /^(?:go and )?(?:pick up|collect|recover|return) (.+)$/.exec(request);
  if (search && floorObjects.test(search[1])) {
    if (!followup) return "floor-search";
    if (floorReturnClause.test(followup)) return "floor-recovery";
  }
  if (pickup && floorObjects.test(pickup[1]) && (followup ? floorReturnClause.test(followup) : /^(?:recover|return)\b/.test(request))) return "floor-recovery";
  return null;
}

function pilotRequest(input, text, pending, lastItemId) {
  const matched = matchPilotOperation(text, PILOT_OPERATIONS, commandText);
  const draft = pending?.action === "pilot" ? pending : null;
  const operation = matched ?? draft?.operation;
  if (!operation) return null;
  if (matched && /\b(?:and then|then|and) (?:scan|inspect|count|move|transfer|navigate|pick|stage|receive|send|notify|restock|replenish|return)\b/.test(text)) {
    return reply("clarify", "I can run one store workflow at a time. Which one should I start with?");
  }
  if (!matched && /^(?:(?:go|move|navigate|scan|check|find|inspect|put|place|return|show|take|drop|tell|notify|run|search|help|where|what|how)\b)/.test(text)) return null;
  const policy = PILOT_OPERATIONS[operation];
  if (policy.qty) {
    const fractional = /(?:[-+−–—]\s*\d+|\b(?:negative|minus)\s+\d+|\b\d+\s*[.,/]\s*\d+|\b\d+e[+-]?\d+)\s+(?:units?|cases?|items?|cartons?|totes?|packs?)\b/i;
    const differentMeasure = /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|half|a)\s+(?:dozens?|hundred|thousand|kg|kilograms?|grams?|lbs?|pounds?|ounces?|litres?|liters?|cases?|totes?)\b/i;
    if (fractional.test(String(input)) || differentMeasure.test(text)) {
      return reply("clarify", "Give me a positive whole number of sellable units before I move stock.", { pending });
    }
  }
  const zones = new Map();
  const allLocations = operation === "find-stock" &&
    /\b(?:place|locations?|displays?|shelf|shelves|aisles?\b(?! \d)|endcaps?|sales floor)\b/.test(text) &&
    /\b(?:back room|stockroom|reserve|in the back)\b/.test(text);
  if (operation === "find-stock" && !allLocations && /\b(?:reserve (?:bins?|aisles?)|back room bins?|stockroom bins?)\b/.test(text)) zones.set("stockroom", byZoneId.get("stockroom"));
  let unknownZone = false;
  const zoneText = operation === "associate-request" ? text.replace(/ (?:to help|for help)$/, "")
    : operation === "waiting-stock" ? text.replace(/ including .+$/, "") : text;
  const productText = policy.zone ? zoneText.replace(/\b(at|in|to|inside|from|by|near) (.+?)(?= (?:at|in|to|inside|from|by|near|for|with|and)\b|$)/g, (clause, preposition, segment) => {
    const matches = destination(segment);
    for (const zone of matches) if (!allLocations) zones.set(zone.id, zone);
    const generalScope = /^(?:the )?(?:whole |entire )?(?:store|all locations|all aisles|quarantine|hold|hold area|overstock|reserve|reserve bins?)$/.test(segment);
    if (!matches.length && /^(?:at|in|inside|near)$/.test(preposition) && !generalScope
        && !(allLocations && /^(?:the )?(?:shelf|shelves|aisle|endcap|endcaps|sales floor)$/.test(segment))) {
      unknownZone = true;
    }
    return matches.length ? " " : clause;
  }) : text;
  if (policy.zone) {
    const answeringItem = draft && !matched && policy.item === "required" && !draft.itemId && itemId(text);
    const bareStop = draft && !matched && !answeringItem ? text : /\b(?:aisle|isle) (?:\d{1,2}|[a-z]+)\b/.exec(text)?.[0];
    for (const zone of bareStop ? destination(bareStop) : []) zones.set(zone.id, zone);
  }
  const words = productText.trim().split(/\s+/);
  const products = new Set();
  if (policy.item && (matched || !zones.size || draft.itemId === null && draft.zoneId !== null)) {
    for (let start = 0; start < words.length; start++) {
      for (let end = Math.min(words.length, start + 8); end > start; end--) {
        const id = itemIndex.get(words.slice(start, end).join(" "));
        if (id) { products.add(id); start = end - 1; break; }
      }
    }
    if (lastItemId && /\b(?:(?:same|that|this)(?: exact)? (?:item|product)|it)\b/.test(text) && !products.size) products.add(lastItemId);
    if (milkItem(lastItemId) && /\b(?:this|that|same|exact|specific) (?:(?:exact|same) )?(?:(?:type|kind) of )?milk\b/.test(text) && products.size === 1 && products.has("milk")) {
      products.delete("milk");
      products.add(lastItemId);
    }
  }
  const references = policy.ref ? [...new Set((String(input).toUpperCase().match(/\b(?:SHIP(?:MENT)?|TOTE|PALLET|CART|JACK|EQUIP(?:MENT)?|ORDER|LOT|MLK|OAT|RECALL|HOLD|TASK|REQUEST|HAZARD|DAMAGE|INCIDENT|WALK|GLASS|EXIT|FIX|STAGE|WORK|BIN|O|PO|CHK|GO|CASE|ALERT|REQ|SUPPLY|MISPLACED|REPLAY|DISP|SIGN|ACCESS|SPILL)-(?:[A-Z0-9]+)(?:-[A-Z0-9]+){0,2}\b/g) ?? []))] : [];
  const rawQuantity = policy.qty && /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten) (?:units?|items?|cartons?|packs?)\b/.exec(text)?.[1];
  const qty = rawQuantity ? /^\d+$/.test(rawQuantity) ? Number(rawQuantity) : cardinal.indexOf(rawQuantity) + 1 : null;
  if (!matched && !products.size && !zones.size && !references.length && !qty) return null;
  const same = draft?.operation === operation ? draft : {};
  const args = {
    operation, itemId: [...products][0] ?? same.itemId ?? null, zoneId: zones.keys().next().value ?? same.zoneId ?? null,
    ref: references[0] ?? same.ref ?? null, qty: qty ?? same.qty ?? null,
  };
  const clarify = (message, fields = args) => reply("clarify", message, { pending: { action: "pilot", ...fields } });
  if (products.size > 1) return clarify("Which exact product should I use?", { ...args, itemId: null });
  if (zones.size > 1) return clarify(`Which mapped stop should I use? ${[...zones.values()].map(zoneLabel).join(" or ")}.`, { ...args, zoneId: null });
  if (references.length > 1) return clarify("Which single reference should I use?", { ...args, ref: null });
  if (unknownZone) {
    return clarify("I couldn’t match that location. Which mapped aisle or department should I use?", { ...args, zoneId: null });
  }
  if (policy.item === "required" && !args.itemId) return clarify("Which exact product should I check?");
  if (policy.zone === "required" && !args.zoneId) return clarify("Which mapped aisle or department should I use?");
  if (policy.ref === "required" && !args.ref) return clarify("Which shipment, order, tote, or work reference should I use?");
  if (policy.qty === "required" && !args.qty) return clarify("How many units should I use? Include the word units with the number.");
  const result = validatePilotTask(args, { zones: byZoneId, items: { has: item => Object.hasOwn(STORE_COMMAND_ITEMS, item) } });
  return result ? reply("pilot", `${policy.label}. I’ll check the simulator’s evidence as I go.`, result)
    : clarify("I need a valid mapped stop, product, or reference to run that task.");
}

function floorClause(text) {
  const body = /^(?:put|set|place|leave|drop(?: off)?)\s+(.+)$/.exec(text)?.[1];
  if (!body) return null;
  const beforeFloor = body.replace(/ (?:on|onto) (?:the )?(?:floor|ground)$/, "");
  const near = / (?:right |over )?here$| (?:right |exactly )?where (?:you are|youre|you started)(?: parked)?$| (?:beside|next to) (?:you|the cart)$/.exec(beforeFloor);
  if (near && beforeFloor !== body) return [beforeFloor.slice(0, near.index), near[0].trim()];
  const floor = /^(.+?) (?:down |off )?(?:on|onto) (?:the )?(?:floor|ground)(?: (.+))?$/.exec(body);
  if (floor) return [floor[1], floor[2] ?? ""];
  const down = /^(.+?) down(?: (.+))?$/.exec(body);
  if (down) return [down[1], down[2] ?? ""];
  return near ? [beforeFloor.slice(0, near.index), near[0].trim()] : null;
}

function stockSubject(text, lastItemId) {
  const pickupAndCheck = /^(?:go )?(?:get|fetch|grab|find|locate) (.+?)(?: from (.+?))? (?:and then|and|then) (?:check|see|tell me) (?:if|whether) (?:its|it is|theyre|they are) (?:there|available|in stock)$/.exec(text);
  const zoneThenItem = /^(?:scan|check|inspect|search|look in) (.+?) for (.+)$/.exec(text);
  const query = /^(?:check (?:on|for|stock of)|(?:scan|look|search) for|(?:find|locate)|where can i find|where (?:is|are)|(?:do|does) (?:we|you|the store) have|(?:is|are) there|(?:(?:tell me|check) )?how (?:many|much)|(?:tell me|check|see) (?:if|whether)|verify|check|any) (.+)$/.exec(text);
  let product;
  let source;
  if (pickupAndCheck) [, product, source] = pickupAndCheck;
  else if (zoneThenItem) [, source, product] = zoneThenItem;
  else if (query || /^(?:is|are) .+ (?:there|available|in|at|on)(?: |$)/.test(text)) product = query?.[1] ?? text.replace(/^(?:is|are) /, "");
  else return null;
  if (/^(?:the )?(?:stock|inventory)$/.test(source)) source = "";
  const raw = product
    .replace(/^(?:there (?:is|are)|theres|(?:we|you) have) /, "")
    .replace(/ (?:do|does) (?:we|you|the store) have(?= (?:in|at|on|by) |$)/, "")
    .replace(/ (?:is |are )?(?:still )?(?:there(?: is| are)?|available|in stock)(?= (?:in|at|on|by) |$)/, "")
    .replace(/ on (?:the )?(?:shelf|shelves)(?= (?:in|at|by) )/, "");
  const located = /^(.+?) (?:in|at|from|on|by) (.+)$/.exec(raw);
  if (located) {
    const [, name, statedSource] = located;
    if (source && !generalArea.test(source) && destination(source)[0]?.id !== destination(statedSource)[0]?.id) return null;
    product = name;
    source = statedSource;
  } else product = raw;
  product = product.replace(/ (?:is|are)(?: still)?$/, "");
  if (/^(?:its|theyre)$/.test(product)) product = "it";
  if (itemReference.test(product) && lastItemId) product = STORE_COMMAND_ITEMS[lastItemId]?.label ?? product;
  return { product, source };
}

export function interpretStoreCommand(input, pending = null, lastItemId = null, stockContext = {}) {
  const text = commandText(input).replace(/^help me (?=find|locate|check|scan)/, "").replace(/^before i go (?=tell|show|give)/, "");

  if (!text) return reply("clarify", "Type or say a command. Try “Scan aisle 8” or “Help.”", { pending });
  if (/^(?:why did (?:you|the cart) (?:stop|pause|hold|verify|mark (?:it|that) verified)|why (?:did you |was (?:it|that) )?verif(?:y|ied)|what did you verify)\b/.test(text)) return reply("explain", "Checking the mission log.", { pending });
  if (isReadOnlyStoreRequest(input)) return reply("unsupported", "I’ll keep the cart where it is.", { pending });
  if (/\bmilk\b/.test(text) &&
      /\b(?:lactose free|lactose reduced|non dairy|oat milk|soy milk|almond milk|plant based|chocolate|vanilla|organic|1 percent|one percent|zero percent|\d+ gallon|half gallon|one gallon|pints?|quarts?|\d+ ml|(?:[2-9]|two|three|four) (?:l|litres?|liters?))\b/.test(text)) {
    return reply("unsupported", "That milk variant or pack size isn’t in the simulator’s catalog. The 1 L fixtures cover whole, 2%, and skim milk.", { handled: true, pending });
  }
  const barcode = /^(?:(?:find|check|scan|look up|identify) (?:(?:the|this|that) )?(?:(?:upc|gtin|barcode|product|sku) )?)?(\d{8,14})(?: and tell me (?:where it is|what it is|its location))?$/.exec(text)?.[1];
  if (barcode) {
    const product = pilotCatalogByBarcode(barcode);
    return product ? reply("pilot", "I’ll look up that exact barcode and check its mapped locations.", { operation: "catalog-product", itemId: product.itemId })
      : reply("unsupported", "That numeric barcode isn’t in the simulator’s catalog. Give me a product name or a registered StockTrace SKU.", { handled: true, pending });
  }
  const exactSku = /\bsku\s+([a-z\d]+(?:-[a-z\d]+)+)\b/i.exec(String(input))?.[1].toLowerCase();
  if (exactSku && !Object.hasOwn(STORE_COMMAND_ITEMS, exactSku)) {
    return reply("unsupported", "That exact SKU isn’t in the simulator’s catalog.", { handled: true, pending });
  }
  if (/^(?:let me |i (?:need|want) to )?(?:take over|manual hold|manual takeover)(?: (?:the |of the )?(?:cart|robot|steering|controls?))?$/.test(text)) {
    return reply("takeover", "Holding position for you.", { pending });
  }
  const reroute = /^(?:re ?route|change (?:the |my )?(?:route|destination)) (?:(?:the (?:cart|robot)|it) )?(?:to|towards?) (.+)$/.exec(text);
  if (reroute) {
    const locations = destination(reroute[1]);
    return locations.length === 1 ? reply("reroute", "I’ll replan to the requested stop.", { zoneId: locations[0].id })
      : reply("clarify", "Which single mapped location should I reroute to?");
  }
  if (/[,.;!–—]\s*(?:never mind|nevermind|scratch that)[.!?]*\s*$/i.test(String(input))) return reply("cancel", "Canceling the current request.");
  if (/^(?:help|commands|what can you do|what (?:can|should) i (?:say|ask)|show (?:me )?(?:the )?commands)$/.test(text)) {
    return reply("help", "Try an example command to dispatch a store mission. You can also say pause, resume, or cancel.", { pending });
  }
  if (/^(?:status|(?:mission|current|cart) status|whats (?:the )?(?:status|progress)|where are you|where is (?:the )?(?:cart|robot)|what are you doing)$/.test(text)) {
    return reply("status", "Checking mission status.", { pending });
  }
  const controlTarget = /^(?:the |my )?(?:current )?(?:mission|cart|robot|simulation|task|command|request|that|it)$/;
  const control = /^(pause|hold|wait|resume|continue|carry on|keep going|cancel|stop|halt|abort|never mind|nevermind|forget it)(?: (.+))?$/.exec(text);
  if (control) {
    const [, verb, target] = control;
    if (!target || controlTarget.test(target)) {
      if (/^(?:pause|hold|wait)$/.test(verb)) return reply("pause", "Pausing the cart.", { pending });
      if (/^(?:resume|continue|carry on|keep going)$/.test(verb)) return reply("resume", "Resuming the mission.", { pending });
      return reply("cancel", "Canceling the current request.");
    }
  }
  if (/^(?:(?:pause|hold|wait) (?:there|on|(?:on )?for (?:a|one) (?:second|moment))|stop there)$/.test(text)) return reply("pause", "Pausing the cart.", { pending });
  if (/^(?:keep going|carry on) (?:with|on) (?:the |this )?(?:mission|task|request)$/.test(text)) return reply("resume", "Resuming the mission.", { pending });
  if (/^(?:freeze|stop (?:moving|for now|what (?:youre|you are) doing))$/.test(text)) {
    return reply("cancel", "Canceling the current request.");
  }
  if (/^(?:take|move|bring|dispose of|throw away)\b.*\b(?:damaged|recalled|contaminated|leaking|expired)\b/.test(text)) {
    return reply("unsupported", "An associate must decide how to handle damaged, recalled, or expired stock. I can check the evidence and report it.", { handled: true, pending });
  }
  const signedText = String(input ?? "").normalize("NFKD");
  const signedItem = /\b(?:get|grab|fetch|pick up|collect|bring|take|deliver|drop(?: off)?|put|set|place|leave)\s+(?:me\s+)?(?:[-−–—]\s*|(?:minus|negative)\s+)(?:\d+|one|two|three)\b/i;
  if (signedItem.test(signedText)) return oneItemOnly();
  if (/\b(?:aisle|isle)(?:\s+[-−–—]|[−–—]|-(?!\d{2}\b))\s*\d/i.test(signedText)
      || ["scan", "navigate", "place", "handoff"].includes(pending?.action) && /^\s*[-−–—]\s*\d/.test(signedText)) {
    const action = /^(?:go|move|drive|navigate|head|return|take me|bring me|route me|visit)\b/.test(text) ? { action: "navigate" }
      : /^(?:scan|check|inspect|look in)\b/.test(text) ? { action: "scan" } : null;
    return reply("clarify", "Aisle numbers run from 1 to 14. Which aisle should I use?", { pending: pending ?? action });
  }

  const floorMission = floorPatrolCommand(text);
  if (floorMission) return reply("mission", floorMission === "floor-search"
    ? "I’ll search the mapped store and stockroom for floor items and report what I see."
    : "I’ll search the mapped store and stockroom, then return any floor items I can verify.", { mission: floorMission });

  for (const [mission, pattern, message] of missions) {
    if (pattern.test(text)) return reply("mission", message, { mission });
  }

  const pilot = pilotRequest(input, text, pending, lastItemId);
  if (pilot) return pilot;

  if (/^(?:(?:does|could|would|can) (?:it|you|(?:the )?(?:cart|robot)) |(?:make|have|get|let) (?:the )?(?:cart|robot|stocktrace|it) )?(?:(?:try(?: doing| to do)?|do|attempt|perform|show me) (?:me )?(?:a |an |some )?)?(?:(?:back|front|kick) ?flips?|somersaults?|wheelies?|stunts?)\b/.test(text)) {
    return reply("unsupported", "Acrobatics are outside the cart’s store permissions. Ask me to navigate, scan, or move a tracked item.", { handled: true, pending });
  }
  const returning = returnRequest(text);
  if (returning) return chooseReturn(returning, stockContext, pending);
  const inventory = inventoryRequest(text);
  if (inventory) return resolveInventory(inventory, lastItemId, stockContext);

  const previousPlacement = pending?.action === "place" ? pending : undefined;
  const pickup = /^(?:go (?:and )?)?(?:get|grab|pick up|fetch|collect|take) (.+?) (?:and then|and|then) (.+)$/.exec(text);
  const floorRequest = floorClause(pickup?.[2] ?? text);
  if (floorRequest) {
    if (pickup && !itemReference.test(floorRequest[0])) {
      return reply("unsupported", "Give me one product for the pickup and placement.", { handled: true, pending });
    }
    return placeOnFloor(pickup?.[1] ?? floorRequest[0], floorRequest[1], { previous: previousPlacement, lastItemId: pending?.itemId ?? lastItemId });
  }

  const backroom = /\b(?:reserve|back room|backroom|stock room|stockroom)\b/.test(text);
  const plainRoom = /^(?:scan|check|inspect|look in) (?:the )?(?:reserve )?(?:stockroom|stock room|backroom|back room)$/.test(text);
  const goAndCheck = /^(?:go|drive|head|navigate) (?:(?:over|down) )?(?:to )?(.+?) (?:and then|and|then) ((?:scan|inspect|check) (.+))$/.exec(text);
  if (goAndCheck) {
    const requested = [destination(goAndCheck[1]), destination(goAndCheck[3])];
    if (requested.every(matches => matches.length === 1) && requested[0][0].id !== requested[1][0].id) {
      return reply("clarify", "Which stop should I check first?", { pending: { action: "scan", choices: requested.map(matches => matches[0].id) } });
    }
  }
  const subject = stockSubject(goAndCheck?.[2] ?? text, lastItemId);
  if (subject) {
    if (goAndCheck) {
      if (subject.source && !generalArea.test(subject.source)
          && destination(goAndCheck[1])[0]?.id !== destination(subject.source)[0]?.id) {
        return reply("unsupported", "I can scan one location at a time. Which stop should I check?", { handled: true, pending });
      }
      subject.source = goAndCheck[1];
    }
    if (backroom && !plainRoom) {
      const explicitReserveDrill = /\breserve stock\b/.test(text);
      if (explicitReserveDrill || itemId(subject.product) === "rolled-oats") return reserve(subject);
      const exactType = exactMilkRequest(subject.product);
      const product = inventoryItem(subject.product) ?? (exactType ? referencedMilk(lastItemId, stockContext) : null);
      if (product) return storeInventoryIntent(product, "stockroom");
      if (exactType) return resolveInventory({ subject: `${subject.product} in the back room` }, lastItemId, stockContext);
      return reserve(subject);
    }
    if (exactMilkRequest(subject.product)) {
      const selected = referencedMilk(lastItemId, stockContext);
      if (selected) return scanItem(STORE_COMMAND_ITEMS[selected].label, subject.source);
      return reply("clarify", "Which milk should I scan for? Whole, 2 percent, or skim?", {
        pending: { action: "scan", milkOptions: true, source: subject.source },
      });
    }
    const subjectId = inventoryItem(subject.product);
    const check = scanItem(STORE_COMMAND_ITEMS[subjectId]?.label ?? subject.product, subject.source);
    if (check) return check;
    if (/\bmilk\b/.test(subject.product)) {
      return reply("unsupported", "That type of milk isn’t tracked in the demo catalog. I can scan for whole, 2 percent, or skim milk.", { handled: true });
    }
  }

  if (goAndCheck) {
    const stop = destination(goAndCheck[1]);
    const scanStop = destination(goAndCheck[3]);
    if (/^(?:it|there|(?:(?:the|its) )?(?:shelf|shelves|labels))$/.test(goAndCheck[3])
        || (stop.length === 1 && scanStop.length === 1 && scanStop[0].id === stop[0].id)) {
      return forZone("scan", goAndCheck[1]);
    }
    return reply("unsupported", "I can scan one location at a time. Give me one mapped aisle or department to check.", { handled: true, pending });
  }

  if (/^(?:put|set|place|leave|drop(?: off)?) .+ (?:on|onto) (?:a |an |the )?(?:shelf|shelves|counter|rack|table)\b/.test(text)) {
    return reply("unsupported", "The simulator can set an item on the floor or hand a sample to Jordan. Which should I do?", { handled: true, pending });
  }
  if (/^(?:teleport|fly|jump)\b/.test(text)) {
    return reply("unsupported", "That move is outside the cart’s store permissions. I can drive to a mapped aisle or department.", { handled: true, pending });
  }
  if (/^(?:(?:send|make) (?:a |an )?(?:real|actual|external) (?:sms|text|call|email|message|notification)|call (?:a |an |the )?(?:real|actual) (?:person|customer|associate|employee))\b/.test(text)) {
    return reply("unsupported", "Contact outside the simulation is beyond the cart’s store permissions. I can send Jordan a simulated notification.", { handled: true, pending });
  }

  if (/\b(?:and then|then|and) (?:go|move|drive|navigate|scan|check|find|pick up|fetch|deliver|bring|put|set|place|leave|tell|send|notify|start|run)\b/.test(text)) {
    return reply("unsupported", "I can run one task at a time. Which task should I start with?", { handled: true, pending });
  }

  const previousDelivery = pending?.action === "handoff" ? pending : undefined;
  const drop = /^(?:drop\s*off|deliver|bring|hand\s*off|take)(?:\s+(.+))?$/.exec(text);
  const splitDrop = /^drop\s+(.+?)\s+off(?:\s+(.*))?$/.exec(text);
  if (splitDrop) return delivery([splitDrop[1], splitDrop[2]].filter(Boolean).join(" "), previousDelivery, lastItemId);
  if (drop && !/^me(?:\s+(?:to|over to)\b|$)/.test(drop[1] ?? "")) {
    return delivery((drop[1] ?? "").replace(/^me\s+/, ""), previousDelivery, lastItemId);
  }

  const get = /^(?:go (?:and )?)?(?:get|fetch|grab|pick up|collect)(?: (?:me )?(.+))?$/.exec(text);
  if (get) return placeOnFloor(get[1] ?? "", "", { previous: previousPlacement, lastItemId });

  const move = /^(?:(?:go|move|drive|navigate|head|return)(?: back)?|take me|bring me|route me|visit)(?:\s+(?:(?:over|down) )?(?:(?:to|toward|towards)\s+)?(.+))?$/.exec(text);
  if (move) {
    const itinerary = move[1] && !destination(move[1]).length ? move[1].split(/ (?:and then|then|and) (?:to )?/) : null;
    if (itinerary?.length > 1) {
      const stops = itinerary.map(stop => destination(stop));
      if (stops.every(matches => matches.length === 1)) {
        const choices = [...new Set(stops.map(matches => matches[0].id))];
        if (choices.length > 1) return reply("clarify", "Which stop should I go to first?", { pending: { action: "navigate", choices } });
        return forZone("navigate", normalize(choices[0]));
      }
    }
    return forZone("navigate", move[1] ?? "", pending?.action === "navigate" ? pending : undefined);
  }

  const find = /^(?:(?:find|locate|search for|look for|check for)|where can i find)(?:\s+(.+))?$/.exec(text);
  if (find) {
    return reply("unsupported", "I couldn’t find that item in the simulated catalog. Try milk, whole grain oats, or a scan by aisle or department.", { handled: true, pending });
  }

  const scan = /^(?:go (?:and )?)?(?:scan|check|inspect|look in)(?:\s+(.+))?$/.exec(text);
  if (scan) {
    const place = (scan[1] ?? "").replace(/^(?:the\s+)?(?:shelves|shelf|labels)\s+(?:in|at|on|by|of)\s+/, "");
    return scanItem(place) ?? forZone("scan", place, pending?.action === "scan" ? pending : undefined);
  }

  if (previousPlacement) {
    if (itemId(text)) return placeOnFloor(text, "", { previous: pending, lastItemId });
    const answer = /^(?:change it to )?(.+?) (?:at |in |on the floor |down )?((?:right )?here|(?:the )?(?:aisle|isle) .+|at .+)$/.exec(text);
    if (answer && itemId(answer[1])) return placeOnFloor(answer[1], answer[2], { previous: pending, lastItemId });
    const correction = /^(?:change it to|use) (.+)$/.exec(text);
    if (correction && itemId(correction[1])) return placeOnFloor(correction[1], "", { previous: pending, lastItemId });
    if (placementZone(text, pending.choices) || /^(?:at|in|on the floor|aisle|isle)\b/.test(text)) {
      return placeOnFloor("", text, { previous: pending, lastItemId });
    }
  }
  if (previousDelivery && (itemId(text) || choicesFor(text, pending.choices).length || /^(?:at|in|to|by|aisle|isle)\b/.test(text)
    || /\s(?:at|in|to|by)\s/.test(text) && itemId(text.split(/\s(?:at|in|to|by)\s/, 1)[0]))) {
    return delivery(text, pending, lastItemId);
  }
  if (pending?.action === "return" && (itemId(text) || returnChoice(bare(text), pending))) {
    return chooseReturn({ subject: text }, stockContext, pending);
  }
  if (pending?.milkOptions && ["scan", "inventory"].includes(pending.action)) {
    const selected = itemId(text) ?? itemId(`${text} milk`);
    if (milkItem(selected)) {
      return pending.action === "scan"
        ? scanItem(STORE_COMMAND_ITEMS[selected].label, pending.source)
        : storeInventoryIntent(selected, pending.zoneId);
    }
  }
  if (pending?.action === "scan" && STORE_COMMAND_ITEMS[pending.itemId]) {
    if (itemId(text)) return reply("clarify", "Which aisle or department should I check?", { pending: { ...pending, itemId: itemId(text) } });
    if (choicesFor(text, pending.choices).length || /^(?:at|in|on|aisle|isle)\b/.test(text)) {
      return scanItem(STORE_COMMAND_ITEMS[pending.itemId].label, text, pending);
    }
  }
  if ((pending?.action === "navigate" || pending?.action === "scan")
    && (choicesFor(text, pending.choices).length || /^(?:at|in|to|aisle|isle)\b/.test(text))) {
    return forZone(pending.action, text, pending);
  }
  return reply("unsupported", "I couldn’t match that to a store task I’m allowed to run. Tell me which product you want checked or where you want the cart to go.", { pending });
}
