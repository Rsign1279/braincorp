import { FLOOR, WALLS } from "./layout.js";
import { STORE_MISSIONS } from "./mission.js";
import { PILOT_OPERATIONS } from "./pilot-actions.js";
import { getWorldLocations, normalizeWorldName, WORLD_LOCATIONS, WORLD_OBJECTS, WORLD_PRODUCTS, WORLD_ZONES } from "./world-catalog.js";

const zoneLabels = new Map(WORLD_ZONES.map(zone => [zone.id, zone.label]));
const productEntries = WORLD_PRODUCTS.map(product => ({ id: product.id, label: product.label, aliases: product.aliases, kind: "product" }));
const placeEntries = [
  ...WORLD_OBJECTS.map(object => {
    const checkout = /^checkout-(\d+)$/.exec(object.id)?.[1];
    const aliases = checkout ? [`checkout lane ${checkout}`, `register ${checkout}`, `cash register ${checkout}`] : [];
    if (object.id === "stockroom-door") aliases.push("back-room door", "reserve entrance", "stockroom entrance");
    return { id: object.objectId, label: object.label, aliases: [object.id, ...aliases], kind: object.kind,
      zoneId: object.zoneId, zone: zoneLabels.get(object.zoneId), position: object.position, approach: object.approach };
  }),
  ...WORLD_LOCATIONS.map(location => ({ id: location.id, label: location.name, aliases: [], kind: location.kind,
    zoneId: location.zoneId, zone: zoneLabels.get(location.zoneId), position: location.scanPoint, approach: location.approach })),
];

const worldActions = [
  ["lookup", "Find mapped products or fixtures", "Returns addresses without moving"],
  ["scan", "Scan modeled stock", "Navigates to shelf or reserve placements and records fresh counts"],
  ["inspect", "Inspect a mapped fixture or waypoint", "Navigates and verifies its virtual location marker"],
  ["navigate", "Navigate to a mapped destination", "Follows the simulated route graph and stops if blocked"],
  ["report", "Summarize executed steps", "Reports simulated observations and statuses"],
  ["return", "Return a tracked floor placement", "Requires confirmation and verifies its original slot"],
  ["transfer", "Transfer one unit between verified slots", "Requires confirmation and verifies the source and destination"],
  ["associate", "Contact a virtual associate", "Requires confirmation for plans proposed by the model"],
];

const controls = [
  ["status", "Report cart status", "Status"],
  ["explain", "Explain the most recent result", "What did you verify?"],
  ["pause", "Pause the current mission", "Pause"],
  ["resume", "Continue a paused mission", "Resume"],
  ["cancel", "Cancel the current mission", "Cancel"],
  ["reroute", "Change the cart’s destination", "Reroute to Toys"],
  ["takeover", "Hold position for the operator", "Take over the cart"],
  ["inventory", "Read the simulated inventory ledger", "Report inventory for whole milk"],
  ["place", "Place one tracked product on the floor", "Get a carton of whole milk and put it on the floor right here"],
  ["handoff", "Deliver a sample to a virtual associate", "Drop off oats at Customer Service"],
  ["restock-demo", "Run the restock proof", "Run the pitch restock demo"],
];

const workflows = [
  ...worldActions.map(([id, label, detail]) => ({ id, label, detail, kind: "action" })),
  ...controls.map(([id, label, example]) => ({ id, label, kind: "control", examples: [example] })),
  ...Object.entries(STORE_MISSIONS).map(([id, { label, summary }]) => ({ id, label, detail: summary, kind: "scenario" })),
  ...Object.entries(PILOT_OPERATIONS).map(([id, { label, item, zone, qty, ref, examples }]) =>
    ({ id, label, kind: "workflow", arguments: { item, zone, qty, ref }, examples })),
];

const searchGroups = {
  products: productEntries,
  places: placeEntries,
  workflows,
};
const searchKeys = new Map(Object.values(searchGroups).flat().map(entry => [
  entry, [entry.label, entry.id, ...(entry.aliases ?? []), ...(entry.examples ?? [])].map(normalizeWorldName),
]));

function productAddresses(itemId) {
  return getWorldLocations(itemId).map(({ locationId, zoneId, kind, name }) => ({ locationId, zoneId, kind, name }));
}

export function searchStoreDirectory(query, kind = "all", limit = 12) {
  const text = normalizeWorldName(query);
  const words = text.split(" ").filter(Boolean);
  const groups = kind === "all" ? Object.values(searchGroups) : [searchGroups[kind] ?? []];
  const matches = groups.flat().flatMap(entry => {
    const keys = searchKeys.get(entry);
    const haystack = keys.join(" ");
    if (words.some(word => !haystack.includes(word))) return [];
    const score = keys.includes(text) ? 2 : keys.some(key => key.includes(text)) ? 1 : 0;
    return [{ entry, score }];
  }).sort((a, b) => b.score - a.score || a.entry.label.localeCompare(b.entry.label));
  return {
    total: matches.length,
    entries: matches.slice(0, limit).map(({ entry }) => entry.kind === "product" ? { ...entry, locations: productAddresses(entry.id) } : entry),
  };
}

export function resolveStoreAddress(query) {
  const exact = placeEntries.find(entry => entry.id === query);
  if (exact) return exact;
  const name = normalizeWorldName(query);
  const matches = placeEntries.filter(entry => searchKeys.get(entry).includes(name));
  if (matches.length === 1) return matches[0];
  return matches.find(entry => entry.kind === "zone") ?? null;
}

const sceneContext = [
  ["Robot and carried props", "Animated cart chassis, wheels, cradle, scan arm and lens, trays, totes, product samples, floor drops, and load or proof indicators."],
  ["People and obstructions", "Walking staff, customer and coworker actors, handoff gestures, and the movable obstacle cart or staging container used by route tests."],
  ["Stock displays", "Refrigerated cases and doors, dry racks and endcaps, market tables, apparel racks, produce and fish displays, electronics islands, garden displays, pallets, counters and checkout lanes."],
  ["Store structure", "Sales and reserve floors, walls, openings, columns, fascia, roof and ceiling grid, lighting, aisle and department signs, photographs, price rails, and scanner fixtures."],
  ["Entry and service areas", "Front doors and canopy, walkways, queue rails, crossing paint, stockroom shutter, dock bumpers and bollards, garden canopy, and parking lanes."],
  ["Exterior set dressing", "Pavement, landscaping islands, trees, car bodies, light poles, trailers, wheels, and other parking and loading-area details."],
  ["Operator overlays", "Route and trail traces, scanner beam and sweeps, destination markers, camera motion, inventory indicators, and the pulsing assistant orb."],
];

/** Full release inventory from the same map and slots used by the renderer and executor. */
export function buildStoreDirectory() {
  return {
    version: 1,
    coordinates: "Scene meters. Map positions are [x, z]. Product positions are [x, y, z].",
    stockMeaning: "Initial occupancy is a simulation seed. Ask the cart for a fresh scan of the current session.",
    floor: FLOOR,
    walls: WALLS,
    zones: WORLD_ZONES,
    objects: WORLD_OBJECTS,
    products: productEntries.map(entry => ({ ...entry, locations: productAddresses(entry.id) })),
    stockLocations: WORLD_LOCATIONS.map(({ id, name, zoneId, fixtureId, kind, approach, scanPoint, slots }) => ({
      id, name, zoneId, fixtureId, kind, approach, scanPoint,
      slots: slots.map(({ id, itemId, position, turn, bay, shelf, appearance, initiallyOccupied }) =>
        ({ id, itemId, position, turn, bay, shelf, appearance, initiallyOccupied })),
    })),
    workflows,
    sceneContext: sceneContext.map(([group, detail]) => ({ group, detail })),
  };
}
