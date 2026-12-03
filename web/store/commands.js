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
  milk: ["carton of milk", "cartons of milk", "milk carton", "milk cartons"],
};

export const STORE_COMMAND_ITEMS = Object.fromEntries(missionItems.map(({ id, label, zoneId }) => [
  id, { label, zoneId, aliases: itemAliases[id] ?? [] },
]));

const extraZones = [
  { id: "dock", name: "Service dock", aliases: ["dock", "start point", "starting point", "staging", "staging area"] },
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
  milk: ["milk cooler", "milk fridge", "milk section"],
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

function commandText(input) {
  return normalize(String(input ?? "").replace(/^\s*never mind\s*[,;.!]\s*(?=\S)/i, ""))
    .replace(/^(?:(?:(?:hey|ok|okay) )?stock\s?trace |(?:actually|no|instead|make that|i meant) |(?:can|could|would|will) you |i (?:need|want|would like|d like) you to |please )+/, "")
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

function zoneLabel(zone) {
  if (Number.isInteger(zone.number)) return `Aisle ${zone.number}`;
  const direction = /-(north|south)$/.exec(zone.id);
  return direction ? `${zone.name} (${direction[1]})` : zone.name;
}

function reply(action, message, options = {}) {
  return { action, message, pending: null, ...options };
}

function choicesFor(text, choices = []) {
  const matches = destination(text);
  if (matches.length) return matches;
  const choice = bareZone(text).replace(/\s+(?:one|option)$/, "");
  const index = ordinal.indexOf(choice);
  if (index >= 0 && choices[index]) return [byZoneId.get(choices[index])];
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
const itemReference = /^(?:(?:(?:the|this|that) )?(?:item|carton)|some|it|them|one|this|that|something)$/;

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
    || /^(?:dont|do not|never(?! mind$)|not|i (?:dont|do not) (?:want|need) you to|no need to|hold off)\b/.test(text)
    || /\bbut (?:dont|do not|never) (?:actually )?(?:do it|start|run it|move|execute)\b/.test(text)
    || /\b(?:only )?after (?:i|we) (?:say|confirm|tell you|give you)\b/.test(text)
    || /[;,]\s*(?:don['’]t|do not|never) (?:actually )?(?:do it|start|run it|move|execute)\b/i.test(raw);
}

const herePattern = /^(?:(?:right |ight |over )?here(?: now)?|(?:right |exactly )?where (?:you are|youre|you started)(?: (?:parked|standing))?(?: (?:right |ight )?now)?|(?:beside|next to) (?:you|the cart)|your current (?:spot|position|location))$/;
const multipleUnits = /^(?:(?:a |an |one |1 )?(?:case|box|pack|bundle) of |(?:0|[2-9]\d*|1\d+|zero|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|several|both|all|a (?:few|couple(?: of)?))\b)/;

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
  if (multipleUnits.test(product)) return oneItemOnly();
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
  if (multipleUnits.test(rawItem)) return oneItemOnly();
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
  ["sweep", /^(?:(?:run|start|do) (?:the |a )?(?:full store |store )?sweep|(?:go )?(?:scan|sweep) (?:the )?(?:(?:whole|entire|full) store|store|all (?:the )?(?:shelves|aisles)|every (?:aisle|shelf|department)|everything)|sweep)$/, "Starting the full-store sweep."],
  ["path", /^(?:(?:run|start) (?:the )?(?:path|pathway) patrol|(?:patrol|scan|check) (?:(?:all )?the |all )?(?:path|paths|pathway|pathways|walkway|walkways|corridor|corridors)|pathway patrol)$/, "Starting the pathway patrol."],
  ["assist", /^(?:(?:run|start) (?:the )?customer (?:assist|assistance|demo)|(?:assist|help) (?:a|the) customer|customer (?:assist|assistance|demo))$/, "Starting the simulated customer assistance mission."],
  ["restock", /^(?:(?:run|start|play|show) (?:me )?(?:the )?(?:pitch |standard )?restock(?: demo| mission)?|pitch(?: restock)? demo|restock demo)$/, "Opening the pitch restock demo."],
];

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

export function interpretStoreCommand(input, pending = null, lastItemId = null) {
  const text = commandText(input);

  if (!text) return reply("clarify", "Type or say a command. Try “Scan aisle 8” or “Help.”", { pending });
  if (isReadOnlyStoreRequest(input)) return reply("unsupported", "I’ll keep the cart where it is.", { pending });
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
  if (/^(?:pause|hold|wait) (?:there|on|for (?:a|one) (?:second|moment))$/.test(text)) return reply("pause", "Pausing the cart.", { pending });
  if (/^(?:freeze|stop (?:moving|for now|what (?:youre|you are) doing))$/.test(text)) {
    return reply("cancel", "Canceling the current request.");
  }
  const signedText = String(input ?? "").normalize("NFKD");
  const signedItem = /\b(?:get|grab|fetch|pick up|collect|bring|take|deliver|drop(?: off)?|put|set|place|leave)\s+(?:me\s+)?(?:[-−–—]\s*|(?:minus|negative)\s+)(?:\d+|one|two|three)\b/i;
  if (signedItem.test(signedText)) return oneItemOnly();
  if (/\b(?:aisle|isle)(?:\s+[-−–—]|[−–—]|-(?!\d{2}\b))\s*\d/i.test(signedText)
      || ["scan", "navigate", "place", "handoff"].includes(pending?.action) && /^\s*[-−–—]\s*\d/.test(signedText)) {
    return reply("clarify", "Aisle numbers run from 1 to 14. Which aisle should I use?", { pending });
  }

  for (const [mission, pattern, message] of missions) {
    if (pattern.test(text)) return reply("mission", message, { mission });
  }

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
  const goAndCheck = /^(?:go|drive|head|navigate) (?:over )?(?:to )?(.+?) (?:and then|and|then) ((?:scan|inspect|check) (.+))$/.exec(text);
  const subject = stockSubject(goAndCheck?.[2] ?? text, lastItemId);
  if (subject) {
    if (goAndCheck) {
      if (subject.source && !generalArea.test(subject.source)
          && destination(goAndCheck[1])[0]?.id !== destination(subject.source)[0]?.id) {
        return reply("unsupported", "I can scan one location at a time. Which stop should I check?", { handled: true, pending });
      }
      subject.source = goAndCheck[1];
    }
    if (backroom && !plainRoom) return reserve(subject);
    const check = scanItem(subject.product, subject.source);
    if (check) return check;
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
    return reply("unsupported", "I can drive to a mapped aisle or department. Where should I drive?", { handled: true, pending });
  }
  if (/^(?:send|make) (?:a |an )?(?:real|actual|external) (?:sms|text|call|email|message|notification)\b/.test(text)) {
    return reply("unsupported", "I can send Jordan a simulated notification inside the store. Ask me to text Jordan and give me the message.", { handled: true, pending });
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

  const move = /^(?:(?:go|move|drive|navigate|head|return)(?: back)?|take me|bring me|route me|visit)(?:\s+(?:over )?(?:(?:to|toward|towards)\s+)?(.+))?$/.exec(text);
  if (move) return forZone("navigate", move[1] ?? "", pending?.action === "navigate" ? pending : undefined);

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
  return reply("unsupported", "Tell me which product you want checked or where you want the cart to go.", { pending });
}
