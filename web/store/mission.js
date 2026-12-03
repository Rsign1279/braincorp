import { capture, shelfEvidence } from "../autonomy/vision.js";
import { createStoreInventory, findFloorReturn, layDown, occupiedShelfSlots, removeShelfUnit, restoreShelfUnit, SHELF_CAPACITY } from "./inventory.js";
import { AISLES, DEPARTMENTS, FIXTURES, FLOOR, OAT_FACING_CENTER, WALLS, WAYPOINTS, floorContains, publicFloorContains } from "./layout.js";
import { executePilotTask, PILOT_OPERATIONS, validatePilotTask } from "./pilot-actions.js";
import { pilotInventoryLocations, pilotReserveUnits } from "./pilot-inventory.js";
import { floorConditionDecision } from "./pilot-exceptions.js";
import { notePilotOutcome, noteShelfObservation, pilotTimeline } from "./pilot-manager.js";
import { executeWorldPlan, summarizeWorldPlan, validateWorldPlan } from "./world-executor.js";

export { createStoreInventory, findFloorReturn } from "./inventory.js";

export const STORE_MISSIONS = {
  sweep: { label: "Full-store sweep", summary: "Scan the 14 grocery aisles and every public department." },
  "floor-search": { label: "Search store floors", summary: "Patrol mapped aisles, departments, and the stockroom for items on the floor." },
  "floor-recovery": { label: "Search and return floor items", summary: "Search the store and stockroom, then return items with verified shelf origins one at a time." },
  stock: { label: "Find reserve stock", summary: "Compare an empty shelf with a reserve-bin count and alert the floor team." },
  path: { label: "Pathway patrol", summary: "Sense an occupied cross-aisle, yield, and build a clear route." },
  assist: { label: "Customer assistance", summary: "Confirm an item location, ask a coworker for help, and close the loop with the customer." },
};

const CELL = .7;
const CLEARANCE = .36;
const FLOOR_ITEM_CLEARANCE = .62;
const DISTANCE_PER_SECOND = 1.8;
const [minX, minZ, width, depth] = FLOOR.bounds;
const columns = Math.ceil(width / CELL);
const rows = Math.ceil(depth / CELL);
const size = columns * rows;
const forbidden = new Uint8Array(size);
const directions = [[1, 0], [0, -1], [-1, 0], [0, 1], [1, -1], [-1, -1], [-1, 1], [1, 1]];
const equal = ([a, b], [x, z]) => a === x && b === z;
const distance = ([a, b], [x, z]) => Math.hypot(a - x, b - z);
const face = ([a, b], [x, z]) => Math.atan2(x - a, z - b);
const pointAt = key => [minX + (key % columns + .5) * CELL, minZ + (Math.floor(key / columns) + .5) * CELL];

function wallDistanceSquared([x, z], { a: [ax, az], b: [bx, bz] }) {
  const dx = bx - ax;
  const dz = bz - az;
  const lengthSq = dx * dx + dz * dz;
  const fraction = lengthSq ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / lengthSq)) : 0;
  return (x - ax - fraction * dx) ** 2 + (z - az - fraction * dz) ** 2;
}

function isStaticFree(point) {
  const [x, z] = point;
  return floorContains(point) &&
    !WALLS.some(wall => wallDistanceSquared(point, wall) < CLEARANCE ** 2) &&
    !FIXTURES.some(({ rect: [left, top, w, d] }) =>
      x > left - CLEARANCE && x < left + w + CLEARANCE && z > top - CLEARANCE && z < top + d + CLEARANCE);
}

for (let key = 0; key < size; key++) forbidden[key] = Number(!isStaticFree(pointAt(key)));

function snap(point, blocked, connects) {
  const col = Math.floor((point[0] - minX) / CELL);
  const row = Math.floor((point[1] - minZ) / CELL);
  let best = -1;
  let nearest = Infinity;
  for (let dz = -3; dz <= 3; dz++) {
    for (let dx = -3; dx <= 3; dx++) {
      const x = col + dx;
      const z = row + dz;
      if (x < 0 || x >= columns || z < 0 || z >= rows) continue;
      const key = x + z * columns;
      if (blocked(key)) continue;
      const candidate = pointAt(key);
      const offset = distance(point, candidate);
      if (offset >= nearest || !connects(point, candidate)) continue;
      best = key;
      nearest = offset;
    }
  }
  return best;
}

function frontier() {
  const heap = [];
  return {
    get length() { return heap.length; },
    push(entry) {
      let i = heap.length;
      heap.push(entry);
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (heap[parent].score <= entry.score) break;
        heap[i] = heap[parent];
        i = parent;
      }
      heap[i] = entry;
    },
    pop() {
      const first = heap[0];
      const entry = heap.pop();
      if (!heap.length) return first;
      let i = 0;
      while (i * 2 + 1 < heap.length) {
        let child = i * 2 + 1;
        if (child + 1 < heap.length && heap[child + 1].score < heap[child].score) child++;
        if (heap[child].score >= entry.score) break;
        heap[i] = heap[child];
        i = child;
      }
      heap[i] = entry;
      return first;
    },
  };
}

function clearStaticSegment(a, b, permits = isStaticFree) {
  const samples = Math.ceil(distance(a, b) / .1);
  for (let i = 1; i < samples; i++) {
    const fraction = i / samples;
    if (!permits([a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction])) return false;
  }
  return true;
}

/** A* in world meters, with separate clearance for pathway holds and dropped products. */
export function planStoreRoute(start, goal, obstacles = [], floorObstacles = [], { publicOnly = false } = {}) {
  const permits = publicOnly ? point => isStaticFree(point) && publicFloorContains(point) : isStaticFree;
  if (!Array.isArray(obstacles) || !Array.isArray(floorObstacles) ||
      ![start, goal, ...obstacles, ...floorObstacles].every(point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite)) ||
      !permits(start) || !permits(goal)) return null;
  const reserved = [
    ...obstacles.map(point => ({ point, radius: .9 })),
    ...floorObstacles.map(point => ({ point, radius: FLOOR_ITEM_CLEARANCE })),
  ];
  const occupied = pose => reserved.some(({ point, radius }) => distance(point, pose) < radius);
  if (occupied(start) || occupied(goal)) return null;
  const blocked = key => Boolean(forbidden[key]) || publicOnly && !publicFloorContains(pointAt(key)) || reserved.length > 0 && occupied(pointAt(key));
  const clearOfObstacles = (a, b) => reserved.every(({ point, radius }) => wallDistanceSquared(point, { a, b }) >= radius ** 2);
  const connects = (a, b) => clearOfObstacles(a, b) && clearStaticSegment(a, b, permits);
  const origin = snap(start, blocked, connects);
  const target = snap(goal, blocked, connects);
  if (origin < 0 || target < 0) return null;

  const end = pointAt(target);
  const score = new Float64Array(size).fill(Infinity);
  const parent = new Int32Array(size).fill(-1);
  const open = frontier();
  score[origin] = 0;
  open.push({ key: origin, cost: 0, score: distance(pointAt(origin), end) });
  while (open.length) {
    const { key, cost } = open.pop();
    if (cost !== score[key]) continue;
    if (key === target) {
      const route = [];
      for (let id = target; id >= 0; id = parent[id]) route.push(pointAt(id));
      return route.reverse();
    }
    const x = key % columns;
    const z = Math.floor(key / columns);
    for (const [dx, dz] of directions) {
      const nextX = x + dx;
      const nextZ = z + dz;
      if (nextX < 0 || nextX >= columns || nextZ < 0 || nextZ >= rows) continue;
      const next = nextX + nextZ * columns;
      if (blocked(next) || !(publicOnly ? connects : clearOfObstacles)(pointAt(key), pointAt(next))) continue;
      if (dx && dz && (blocked(nextX + z * columns) || blocked(x + nextZ * columns))) continue;
      const newCost = cost + CELL * (dx && dz ? Math.SQRT2 : 1);
      if (newCost >= score[next]) continue;
      score[next] = newCost;
      parent[next] = key;
      open.push({ key: next, cost: newCost, score: newCost + distance(pointAt(next), end) });
    }
  }
  return null;
}

export function inspectPath(position, obstacle, elapsed = 0) {
  const range = obstacle ? distance(position, obstacle) : Infinity;
  return {
    status: range <= 3.8 ? "occupied" : "clear",
    obstacle: range <= 3.8 ? obstacle : null,
    rangeM: range <= 3.8 ? Math.round(range * 10) / 10 : null,
    at: elapsed,
    source: "simulated occupancy sensor",
  };
}

const publicTargets = [
  ...AISLES.map(aisle => ({ ...aisle, category: aisle.category || "grocery" })),
  ...DEPARTMENTS.filter(department => !department.inferred && department.approach),
];
const department = id => DEPARTMENTS.find(zone => zone.id === id);
const oats = { sku: "ROLLED-OATS", label: "Whole grain oats" };
const batteries = { sku: "RECHARGEABLE-AA", label: "Rechargeable AA batteries" };
const milkTypes = [
  { sku: "MILK", label: "Whole milk" },
  { sku: "2-PERCENT-MILK", label: "2% milk" },
  { sku: "SKIM-MILK", label: "Skim milk" },
];
const stockAisle = AISLES.find(aisle => aisle.number === 8) ?? AISLES[7];
const electronics = department("electronics") ?? { id: "electronics", name: "Electronics", approach: WAYPOINTS.electronics };
const reserveBin = FIXTURES.find(fixture => fixture.id === "stock-pallet-b");
const reserve = { id: "stockroom", name: "Reserve stockroom", approach: WAYPOINTS.stockroom, rect: reserveBin?.rect };
const targetName = target => target.name ?? target.label ?? target.id;
const atWaypoint = (id, label, approach) => ({ id, name: label, approach });
const dock = atWaypoint("dock", "Service dock", WAYPOINTS.dock);
const customer = atWaypoint("customer", "Customer at the cross-aisle", WAYPOINTS.customer);
const associate = { id: "associate", name: "Jordan", position: WAYPOINTS.associate };
const customerPose = [WAYPOINTS.customer[0] + 1.15, WAYPOINTS.customer[1] + .35];

const groceryItems = [
  ["FISH-FILLETS", "Fish fillets"], ["SEASONAL-BOUQUET", "Seasonal bouquet"],
  ["FROZEN-PEAS", "Frozen peas"], ["WHOLE-GRAIN-PASTA", "Whole-grain pasta"],
  ["TOMATO-SAUCE", "Tomato sauce"], ["MAPLE-GRANOLA", "Maple granola"],
  ["BROWN-RICE", "Brown rice"], [oats.sku, oats.label], ["BLACK-BEANS", "Black beans"],
  ["OLIVE-OIL", "Olive oil"], ["GREEN-TEA", "Green tea"],
  ["CRACKERS", "Wheat crackers"], ["APPLE-JUICE", "Apple juice"], ["TRAIL-MIX", "Trail mix"],
];
const departmentItems = {
  apparel: ["COTTON-BASICS", "Cotton basics"],
  automotive: ["WASHER-FLUID", "Windshield washer fluid"],
  beauty: ["HAND-CREAM", "Hand cream"],
  beverage: ["SPARKLING-WATER", "Sparkling water"],
  fresh: ["FRESH-PRODUCT", "Fresh department pack"],
  garden: ["POTTING-MIX", "Potting mix"],
  grocery: ["CHOCOLATE", "Chocolate bars"],
  hardware: ["PAINT-ROLLER", "Paint roller"],
  health: ["COTTON-PADS", "Cotton pads"],
  home: ["STORAGE-BIN", "Household storage bin"],
  pets: ["PET-FOOD", "Dry pet food"],
  sports: ["TENNIS-BALLS", "Tennis balls"],
  toys: ["PUZZLE", "Jigsaw puzzle"],
};

function sweepItem(target) {
  if (target.id === electronics.id) return batteries;
  if (target.id === "milk") return milkTypes[0];
  if (["checkout", "service"].includes(target.category)) return null;
  const [sku, label] = groceryItems[target.number - 1] ?? departmentItems[target.category] ??
    [target.id.toUpperCase(), targetName(target) + " shelf label"];
  return { sku, label };
}

function shelfProducts(target) {
  if (target.id === "milk") return milkTypes;
  const item = sweepItem(target);
  return item ? [item] : [];
}

const commandTargets = new Map([
  ...publicTargets,
  reserve,
  dock,
  atWaypoint("entrance-west", "West entrance", WAYPOINTS.entranceWest),
  atWaypoint("entrance-east", "East entrance", WAYPOINTS.entranceEast),
  atWaypoint("cross-aisle", "Cross-aisle", WAYPOINTS.crossAisle),
].map(target => [target.id, target]));

function commandZoneLabel(target) {
  const name = targetName(target);
  if (target.number && !name.startsWith("Aisle ")) return `Aisle ${target.number} · ${name}`;
  if (target.id === "mens-north" || target.id === "restrooms-north") return `${name} (north)`;
  if (target.id === "mens-south" || target.id === "restrooms-south") return `${name} (south)`;
  return name;
}

export const STORE_COMMAND_ZONES = [...commandTargets.values()].map(target => ({ id: target.id, label: commandZoneLabel(target) }));

const commandItems = new Map();
const productLocations = [];
for (const target of publicTargets) {
  for (const product of shelfProducts(target)) {
    const itemId = product.sku.toLowerCase();
    const item = { ...product, zoneId: target.id };
    if (!commandItems.has(itemId)) commandItems.set(itemId, item);
    productLocations.push({ itemId, item, target });
  }
}
commandItems.set("cereal", { sku: "DEMO-CEREAL", label: "Cereal", zoneId: null });
const itemAliases = { oats: "rolled-oats", batteries: "rechargeable-aa", "demo-cereal": "cereal" };

export const STORE_COMMAND_ITEMS = [...commandItems].map(([id, { label, zoneId }]) => ({ id, label, zoneId }));

export const CURRENT_CART_SPOT = "here";

const commandVerbs = { scan: "Scan", navigate: "Navigate to", handoff: "Deliver to", place: "Place on the floor at", return: "Return", inventory: "Report inventory" };

function resolveCommand(task, position, inventory) {
  if (task?.type === "world") {
    const plan = validateWorldPlan(task.plan, { zones: commandTargets });
    if (!plan) throw new Error("The store plan needs supported tools and exact mapped references.");
    return { summary: summarizeWorldPlan(plan), task: { type: "world", plan } };
  }
  if (task?.type === "pilot") {
    const validated = validatePilotTask(task, { zones: commandTargets, items: commandItems });
    if (!validated) throw new Error("Choose an available operation with a valid item, location, and reference.");
    return {
      summary: PILOT_OPERATIONS[validated.operation].label,
      task: { ...validated, type: "pilot" },
      target: commandTargets.get(validated.zoneId),
      item: commandItems.get(validated.itemId),
    };
  }
  if (task?.type === "associate") {
    const { channel, text } = task;
    const message = typeof text === "string" ? text.trim() : "";
    if (!["phone", "text", "voice"].includes(channel) || !message || message.length > 240) {
      throw new Error("Choose a short message and a supported virtual channel.");
    }
    return { summary: `Contact ${associate.name} by ${channel}`, task: { type: "associate", channel, text: message } };
  }
  if (!task || !Object.hasOwn(commandVerbs, task.type)) throw new Error("Unknown store command type");
  const { type, zoneId = null } = task;
  const key = typeof task.itemId === "string" ? task.itemId.toLowerCase() : task.itemId;
  const itemId = (Object.hasOwn(itemAliases, key) ? itemAliases[key] : key) ?? null;
  const item = itemId === null ? null : commandItems.get(itemId);
  if (itemId !== null && !item) throw new Error(`Unknown store item: ${task.itemId}`);
  if (type === "return") {
    if (zoneId !== null) throw new Error("A floor item can only be returned to its recorded shelf.");
    const placed = findFloorReturn(inventory, { itemId, placementId: task.placementId });
    const target = commandTargets.get(placed.originZoneId);
    const originItem = productLocations.find(row => row.itemId === placed.itemId && row.target.id === placed.originZoneId)?.item;
    if (!target || !originItem || !Number.isInteger(placed.originSlot) || placed.originSlot < 1 || placed.originSlot > SHELF_CAPACITY) {
      throw new Error("The floor item has no recorded shelf of origin.");
    }
    if (inventory.carrying && inventory.carrying.placementId !== placed.placementId) {
      throw new Error(`The cart is already carrying ${inventory.carrying.label}. Finish handling that item first.`);
    }
    return {
      target, item: originItem, placed,
      summary: `Return ${placed.label} to ${placed.originZoneLabel}, slot ${placed.originSlot}.`,
      task: { type, zoneId: target.id, zoneLabel: commandZoneLabel(target), itemId: placed.itemId, itemLabel: placed.label, placementId: placed.placementId },
    };
  }
  if (type === "inventory") {
    const target = zoneId === null ? null : commandTargets.get(zoneId);
    if (zoneId !== null && !target) throw new Error(`Unknown store zone: ${zoneId}`);
    const label = target ? commandZoneLabel(target) : null;
    return {
      target, item,
      summary: `Inventory report${item ? ` for ${item.label}` : ""}${label ? ` at ${label}` : ""}.`,
      task: { type, zoneId, zoneLabel: label, itemId, itemLabel: item?.label ?? null },
    };
  }
  const target = type === "place" && zoneId === CURRENT_CART_SPOT
    ? atWaypoint(CURRENT_CART_SPOT, "the cart’s starting spot", position)
    : commandTargets.get(zoneId);
  if (!target) throw new Error(`Unknown store zone: ${zoneId}`);
  if (type === "handoff" && !item) throw new Error("Choose a sample item for the simulated delivery");
  if (type === "place" && !item?.zoneId) throw new Error("Choose a product with a mapped shelf for the floor placement.");
  if (["handoff", "place"].includes(type) && (inventory.carrying?.assetId || inventory.carrying?.opsOrderId || inventory.carrying?.pilotRestock || inventory.carrying?.pilotInventoryMove)) {
    throw new Error("The cart has an active load. Resume the original workflow to preserve its custody record.");
  }
  if (inventory.carrying && ["handoff", "place"].includes(type) && inventory.carrying.itemId !== itemId) {
    throw new Error(`The cart is already carrying ${inventory.carrying.label}. Finish with that item before picking up another.`);
  }
  const zoneLabel = commandZoneLabel(target);
  const detail = item && type !== "navigate" ? ` · ${item.label}` : "";
  return {
    target,
    item,
    summary: `${commandVerbs[type]} ${zoneLabel}${detail}`,
    task: { type, zoneId, zoneLabel, itemId, itemLabel: item?.label ?? null },
  };
}

function adjacentFreePosition(position, heading, floorItems = []) {
  for (const radius of [1.45, 1.1, .85]) {
    for (const angle of [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2, Math.PI]) {
      const point = [position[0] + Math.sin(heading + angle) * radius, position[1] + Math.cos(heading + angle) * radius];
      if (isStaticFree(point) && clearStaticSegment(position, point) && floorItems.every(item => distance(point, item.position) >= .45)) return point;
    }
  }
  return null;
}

function placeAssociate(position, heading) {
  const spot = adjacentFreePosition(position, heading);
  return spot && { ...associate, position: spot };
}

function patrolHazard(route, goal, floorObstacles) {
  for (let index = 7; index < route.length - 5; index++) {
    const obstacle = route[index];
    const stopIndex = index - 4;
    const stop = route[stopIndex];
    if (inspectPath(stop, obstacle).status !== "occupied") continue;
    const alternate = planStoreRoute(stop, goal, [obstacle], floorObstacles);
    if (alternate && alternate.length > 1 && alternate.every(point => distance(point, obstacle) >= .9)) {
      return { stopIndex, obstacle, alternate };
    }
  }
  return null;
}

export function createStoreMission({
  scenario = "sweep", task, initialPosition, initialHeading = Math.PI,
  captureFrame = capture, storeInventory = createStoreInventory(),
} = {}) {
  if (task === undefined && !Object.hasOwn(STORE_MISSIONS, scenario)) throw new Error(`Unknown store mission: ${scenario}`);
  if (!Number.isFinite(initialHeading)) throw new Error("Initial cart heading must be finite");
  const dockPosition = planStoreRoute(dock.approach, dock.approach)?.[0] ?? dock.approach;
  if (initialPosition !== undefined && !planStoreRoute(initialPosition, initialPosition)) {
    throw new Error("Initial cart position is outside the accessible route grid");
  }
  const position = initialPosition === undefined ? dockPosition : [...initialPosition];
  const command = task === undefined ? null : resolveCommand(task, position, storeInventory);
  const activeScenario = command ? "command" : scenario;
  const floorMission = !command && ["floor-search", "floor-recovery"].includes(scenario);
  const destination = command?.target ?? dock;
  const taskSummary = command?.summary ?? STORE_MISSIONS[scenario].summary;
  let cargo = null;
  if (storeInventory.carrying) {
    cargo = { ...storeInventory.carrying, pickedUpAt: 0 };
  } else if (command?.task.type === "handoff") {
    cargo = { itemId: command.task.itemId, label: command.item.label, status: "staged", pickedUpAt: null, deliveredAt: null };
  }
  const state = {
    scenario: activeScenario, summary: taskSummary, task: command?.task ?? null,
    phase: "Briefing", phaseKind: "briefing", stage: 0,
    elapsed: 0, duration: 0, done: false, result: "pending", resultSummary: "",
    position, from: position, to: position, heading: initialHeading, travelled: 0, route: [], trail: [position], obstacle: null,
    focus: command?.task.type === "associate" ? { id: "associate", label: associate.name, position }
      : command?.task.type === "inventory" ? { id: "inventory", label: command.task.zoneLabel ?? "Inventory ledger", position }
      : { id: destination.id, label: command?.task.zoneLabel ?? dock.name, position: destination.approach },
    pathEvidence: inspectPath(position, null), mapRevision: 1,
    frame: null, observation: "Waiting for a virtual camera frame.", evidence: [], visited: [],
    actors: {
      customer: activeScenario === "assist" ? { id: "customer", name: "Alex", position: customerPose } : null,
      coworker: activeScenario === "assist" || activeScenario === "stock" ? associate : null,
    },
    checks: { evidence: "waiting", navigation: "waiting", communication: "waiting" },
    counters: { shelves: 0, path: 0, stock: 0, handoffs: 0, replans: 0, floorZones: 0, floorFound: 0, floorReturned: 0 },
    floorAudit: floorMission ? { found: [], returned: [], skippedStops: [], leftForReview: [] } : null,
    coverageTotal: command ? command.task.type === "return" ? 2 : Number(["scan", "place"].includes(command.task.type))
      : floorMission ? commandTargets.size : scenario === "sweep" ? publicTargets.length : (scenario === "path" ? 0 : 1),
    hardware: { mode: "simulated", npu: "ready", grounding: "idle", servoUs: 1500 },
    inventory: null, inventoryReport: null, pilotEvidence: null, payload: null, dialogue: [], log: [],
    floorItems: storeInventory.floorItems, shelfVacancies: storeInventory.shelfVacancies, cargo, transfer: null,
    worldInventory: storeInventory,
  };
  let remaining = 0;
  let nextAction;
  let eventId = 0;
  let lastPathAt = 0;
  const timeline = pilotTimeline(storeInventory);
  const taskStart = timeline.clockMs;
  const taskId = `MISSION-${timeline.nextTask++}`;
  const inventorySources = { storeInventory, productLocations, targets: commandTargets, items: commandItems, reserve };

  function observeFloor() {
    if (!state.floorAudit) return;
    for (const item of storeInventory.floorItems) {
      if (distance(state.position, item.position) > 3.5 || !clearStaticSegment(state.position, item.position)
          || state.floorAudit.found.some(row => row.placementId === item.placementId)) continue;
      const zone = commandTargets.get(item.zoneId);
      const { condition } = floorConditionDecision(item);
      state.floorAudit.found.push({ placementId: item.placementId, label: item.label, zoneId: zone?.id ?? null, position: [...item.position], condition });
      state.counters.floorFound++;
      state.observation = `Floor item sighted · ${item.label}`;
      record(`${state.observation}${zone ? ` at ${commandZoneLabel(zone)}` : ""} (${item.placementId}).`, "path", "good");
    }
  }

  function record(text, channel = "mission", tone = "") {
    state.log.unshift({ id: ++eventId, at: state.elapsed, text, channel, tone });
    state.log.length = Math.min(state.log.length, 96);
  }

  function say(from, to, text, channel) {
    state.dialogue.unshift({ id: ++eventId, at: state.elapsed, from, to, text, channel });
    if (state.dialogue.length > 24) state.dialogue.length = 24;
    record(`${from} → ${to}. ${text}`, channel);
  }

  function wait(phase, phaseKind, duration, action, transfer = null) {
    state.phase = phase;
    state.phaseKind = phaseKind;
    state.duration = remaining = duration;
    state.transfer = transfer;
    nextAction = action;
  }

  function focus(target) {
    state.focus = { id: target.id, label: command ? commandZoneLabel(target) : targetName(target), position: target.approach };
  }

  function finish(text, result = "complete", evidence = null) {
    state.done = true;
    state.result = result;
    state.resultSummary = text;
    if (command?.task.type === "world" && evidence) state.pilotEvidence = structuredClone(evidence);
    if (command?.task.type === "pilot") {
      state.pilotEvidence = evidence ? structuredClone(evidence) : {
        operation: command.task.operation,
        mode: "simulation",
        disposition: result,
        reason: text,
        observedAt: Math.round(state.elapsed),
        lastScan: state.evidence.at(-1) ?? null,
      };
      const pilot = storeInventory.pilot ??= {};
      const history = pilot.history ??= [];
      history.push({ operation: command.task.operation, result, summary: text, simulatedMs: Math.round(state.elapsed), evidence: state.pilotEvidence });
      if (history.length > 100) history.shift();
    }
    state.route = [];
    state.transfer = null;
    state.duration = remaining = 0;
    state.phase = result === "complete" ? "Mission complete" : "Review needed";
    state.phaseKind = "done";
    state.hardware.servoUs = 1500;
    notePilotOutcome(timeline, state, taskId, taskStart, result, text);
    record(text, "mission", result === "complete" ? "good" : "warn");
  }

  function checkPath(message) {
    state.pathEvidence = inspectPath(state.position, state.obstacle, state.elapsed);
    lastPathAt = state.elapsed;
    state.counters.path++;
    if (message) record(message, "path", state.pathEvidence.status === "occupied" ? "warn" : "good");
  }

  function traverse(points, phase, phaseKind, arrived) {
    let index = points.length && equal(points[0], state.position) ? 1 : 0;
    function next() {
      if (index === points.length) {
        state.route = [];
        state.hardware.servoUs = 1500;
        return arrived();
      }
      const to = points[index];
      const from = state.position;
      const heading = face(from, to);
      const turn = Math.atan2(Math.sin(heading - state.heading), Math.cos(heading - state.heading));
      state.heading = heading;
      state.hardware.servoUs = 1500 + Math.round(Math.max(-1, Math.min(1, turn / (Math.PI / 2))) * 300);
      state.from = from;
      state.to = to;
      state.route = points.slice(index);
      const stride = distance(from, to);
      wait(phase, phaseKind, Math.max(80, stride / DISTANCE_PER_SECOND * 1000), () => {
        state.travelled += stride;
        state.position = to;
        state.trail.push(to);
        if (phaseKind === "floor") observeFloor();
        if (state.elapsed - lastPathAt >= 2800) checkPath();
        index++;
        next();
      });
    }
    next();
  }

  function planRoute(target, options) {
    return planStoreRoute(state.position, target.approach, state.obstacle ? [state.obstacle] : [], storeInventory.floorItems.map(item => item.position), options);
  }

  function drive(target, arrived, phaseKind = "travel", onBlocked, options) {
    focus(target);
    const route = planRoute(target, options);
    if (!route) {
      state.checks.navigation = "blocked";
      if (onBlocked) return onBlocked();
      return finish(`No clear route to ${targetName(target)}. Cart stopped.`, "needs-review");
    }
    const phase = phaseKind === "dock" ? "Return to service dock" : `Navigate to ${targetName(target)}`;
    traverse(route, phase, phaseKind, () => {
      state.checks.navigation = "passed";
      state.stage++;
      checkPath();
      arrived();
    });
  }

  function scan(target, item, checked, { initialQty = 2, phaseKind = "shelf", verificationFailure = "A required QR check could not be reconciled.", onUnverified } = {}) {
    focus(target);
    if (target.rect) {
      const [x, z, w, d] = target.rect;
      state.focus.scanPoint = target.id === stockAisle.id ? OAT_FACING_CENTER : [x + w / 2, z + d / 2];
      state.heading = face(state.position, state.focus.scanPoint);
    }
    state.hardware.npu = "inference";
    state.hardware.servoUs = phaseKind === "stock" ? 1320 : 1680;
    state.hardware.grounding = "idle";
    wait(phaseKind === "stock" ? "Scan reserve bin" : `Scan ${targetName(target)}`, phaseKind, 1080, () => {
      const expectedBay = target.id.toUpperCase();
      const labels = [`ST:BAY:${expectedBay}`];
      if (item) {
        // Backplane markers appear in the virtual frame only when a facing is empty.
        const occupied = occupiedShelfSlots(storeInventory, target.id, item.sku.toLowerCase(), initialQty);
        for (let slot = 1; slot <= SHELF_CAPACITY; slot++) labels.push(occupied.includes(slot) ? `ST:SKU:${item.sku}` : `ST:LOC:EMPTY-${slot}`);
      }
      state.frame = captureFrame(labels);
      const result = shelfEvidence(state.frame, state.elapsed);
      const identified = result.bayDecoded && result.bayId === expectedBay &&
        (!item || labels.slice(1).every((_, indexOfSlot) => state.frame.detections.some(({ index, value }) =>
          index === indexOfSlot + 1 && (value === `ST:SKU:${item.sku}` || value === `ST:LOC:EMPTY-${index}`))));
      if (item && identified && result.visibleQty === 0) result.sku = item.sku;
      state.hardware.npu = "complete";
      state.hardware.servoUs = 1500;
      const visible = item
        ? `${result.visibleQty} visible matching ${result.visibleQty === 1 ? "unit" : "units"}`
        : "location marker read";
      state.observation = identified ? `${targetName(target)} · ${visible}` : "The bay or item label could not be verified.";
      state.evidence.push({ targetId: target.id, item: item?.label ?? null, ...result, identified, kind: phaseKind });
      if (command && item && phaseKind === "shelf") {
        const itemId = item.sku.toLowerCase();
        const locations = pilotInventoryLocations(inventorySources, { itemId });
        const location = locations.find(row => row.target.id === target.id);
        if (location) {
          const reserveUnits = locations.filter(row => row.kind === "reserve").reduce((sum, row) => sum + (pilotReserveUnits(storeInventory, itemId, row.target.id) ?? 0), 0);
          noteShelfObservation(timeline, { itemId, taskId, locationId: target.id, zoneId: location.zoneId, qty: identified ? result.visibleQty : null, verified: identified, at: taskStart + Math.round(state.elapsed), reserveUnits });
        }
      }
      if (!identified) {
        state.checks.evidence = "blocked";
        if (onUnverified) return onUnverified(result);
        return finish(verificationFailure, "needs-review");
      }
      state.stage++;
      state.checks.evidence = "passed";
      if (phaseKind === "stock") state.counters.stock++;
      else state.counters.shelves++;
      if (!state.visited.includes(target.id)) state.visited.push(target.id);
      record(item ? `${state.observation} (${item.label})` : state.observation, "evidence", "good");
      checked(result);
    });
  }

  function ground(text, callback) {
    state.hardware.grounding = "request";
    wait("Review camera evidence", "shelf", 800, () => {
      state.hardware.grounding = "complete";
      state.stage++;
      record(text, "grounding");
      callback();
    });
  }

  function notify(item, text, acknowledged, reply = "Got it. I’ll take this task.", channel = "phone", assigned = associate) {
    const recipient = typeof assigned === "string" ? assigned : assigned.name;
    wait(channel === "voice" ? "Speak to the virtual associate" : "Send virtual team alert", "notify", 1050, () => {
      state.payload = {
        id: `alert-${eventId + 1}`, item: item.label, recipient,
        channel: `simulated ${channel}`, status: "sent", sentAt: state.elapsed, acknowledgedAt: null,
      };
      state.checks.communication = "sent";
      state.stage++;
      say("ST-01", recipient, text, channel);
      wait("Await coworker acknowledgment", "notify", 1900, () => {
        state.payload.status = "acknowledged";
        state.payload.acknowledgedAt = state.elapsed;
        state.checks.communication = "passed";
        state.counters.handoffs++;
        state.stage++;
        say(recipient, "ST-01", reply, channel === "voice" ? "voice" : "text");
        acknowledged();
      });
    });
  }

  function home(text) {
    drive(dock, () => finish(text), "dock");
  }

  function sweep() {
    const remainingTargets = [...publicTargets];
    function next() {
      if (!remainingTargets.length) return home(`Sweep complete. Checked ${state.counters.shelves} aisle and department targets.`);
      remainingTargets.sort((a, b) => distance(state.position, a.approach) - distance(state.position, b.approach));
      const target = remainingTargets.shift();
      drive(target, () => scan(target, sweepItem(target), next));
    }
    next();
  }

  function floorPatrol() {
    const recovering = scenario === "floor-recovery";
    const audit = state.floorAudit;
    const stops = [...commandTargets.values()];
    const pending = [];
    let inventoryHold = false;

    function summarize() {
      const checked = `Checked ${state.counters.floorZones} of ${state.coverageTotal} mapped stops, ${state.visited.includes(reserve.id) ? "including the stockroom" : "without reaching the stockroom"}.`;
      const found = ` I spotted ${audit.found.length} floor ${audit.found.length === 1 ? "item" : "items"}.`;
      const examples = audit.found.slice(0, 3).map(({ label, zoneId }) => zoneId ? `${label} at ${commandZoneLabel(commandTargets.get(zoneId))}` : label);
      const restored = recovering ? ` I returned ${audit.returned.length} and verified their original shelf slots.`
        : examples.length ? ` I left ${examples.join(", ")}${audit.found.length > examples.length ? ", and the other items," : ""} in place.` : "";
      const review = audit.leftForReview.length ? ` ${audit.leftForReview.length} ${audit.leftForReview.length === 1 ? "item needs" : "items need"} associate review.` : "";
      const cargo = inventoryHold ? " The cart is already carrying an item with no verifiable shelf return." : "";
      finish(checked + found + restored + review + cargo, audit.skippedStops.length || audit.leftForReview.length || inventoryHold ? "needs-review" : "complete");
    }

    function restore(next) {
      const returned = next.placed;
      runReturn(next, () => {
        audit.returned.push({ placementId: returned.placementId, originZoneId: returned.originZoneId, originSlot: returned.originSlot });
        state.counters.floorReturned++;
        recoverNext();
      }, reason => {
        if (storeInventory.carrying) return finish(`${reason} ${audit.returned.length} earlier returns were verified.`, "needs-review");
        audit.leftForReview.push({ placementId: returned.placementId, reason });
        record(reason, "evidence", "warn");
        recoverNext();
      }, true);
    }

    function recoverNext() {
      if (!pending.length || inventoryHold) return summarize();
      pending.sort((a, b) => distance(state.position, a.position) - distance(state.position, b.position));
      const { placementId } = pending.shift();
      let job;
      try {
        job = resolveCommand({ type: "return", placementId }, state.position, storeInventory);
        const { originZoneId, itemId, originSlot } = job.placed;
        if (occupiedShelfSlots(storeInventory, originZoneId, itemId).includes(originSlot)) {
          throw new Error("The recorded shelf slot is already occupied.");
        }
      } catch (error) {
        audit.leftForReview.push({ placementId, reason: error.message });
        record(`Left ${placementId} in place. ${error.message}`, "evidence", "warn");
        return recoverNext();
      }
      restore(job);
    }

    function visit() {
      if (!stops.length) {
        if (!recovering) return summarize();
        pending.push(...audit.found);
        if (storeInventory.carrying) {
          const { placementId } = storeInventory.carrying;
          let job;
          try {
            if (!placementId) throw new Error("No tracked placement.");
            job = resolveCommand({ type: "return", placementId }, state.position, storeInventory);
          } catch {
            inventoryHold = true;
            return summarize();
          }
          return restore(job);
        }
        return recoverNext();
      }
      stops.sort((a, b) => distance(state.position, a.approach) - distance(state.position, b.approach));
      const target = stops.shift();
      drive(target, () => wait(`Search floor at ${targetName(target)}`, "floor", 675, () => {
        state.counters.floorZones++;
        state.visited.push(target.id);
        observeFloor();
        visit();
      }), "floor", () => {
        audit.skippedStops.push(target.id);
        record(`No clear route to ${targetName(target)}. This stop was skipped.`, "path", "warn");
        visit();
      });
    }
    observeFloor();
    visit();
  }

  function stock() {
    // The reserve exercise starts with a scripted empty oat shelf.
    drive(stockAisle, () => scan(stockAisle, oats, shelf => {
      state.inventory = { item: oats.label, shelf: shelf.visibleQty, expectedShelf: 2, reserve: null };
      if (shelf.visibleQty >= state.inventory.expectedShelf) {
        return home(`The shelf meets its target with ${shelf.visibleQty} matching units.`);
      }
      record("Shelf count is below target. Checking the reserve bin.", "inventory", "warn");
      drive(reserve, () => scan(reserve, oats, backroom => {
        state.inventory.reserve = backroom.visibleQty;
        ground("Recorded the simulated shelf and reserve observations.", () => {
          const reserveQty = backroom.visibleQty;
          const supply = reserveQty ? `${reserveQty} matching ${reserveQty === 1 ? "unit" : "units"} in the virtual reserve bin.` : "The virtual reserve bin is also empty.";
          notify(oats, `Aisle 8 has ${shelf.visibleQty} of ${state.inventory.expectedShelf} expected units. ${supply}`, () => {
            home(reserveQty ? "Reserve inventory and coworker acknowledgment recorded." : "Reserve shortage and coworker acknowledgment recorded.");
          });
        });
      }, { initialQty: pilotReserveUnits(storeInventory, "rolled-oats") ?? 2, phaseKind: "stock" }));
    }, { initialQty: 0 }));
  }

  function patrol() {
    const goal = atWaypoint("hardware", "Hardware cross-aisle", WAYPOINTS.hardware);
    focus(goal);
    const floorObstacles = storeInventory.floorItems.map(item => item.position);
    const route = planStoreRoute(state.position, goal.approach, [], floorObstacles);
    const hazard = route && patrolHazard(route, goal.approach, floorObstacles);
    if (!hazard) return finish("Could not stage a safe detour in this layout.", "needs-review");
    checkPath("Forward occupancy scan clear. Advancing under the path envelope.");
    traverse(route.slice(0, hazard.stopIndex + 1), "Scan the forward pathway", "path", () => {
      state.obstacle = hazard.obstacle;
      state.mapRevision++;
      state.checks.navigation = "holding";
      checkPath("Virtual occupancy sensor detected an occupied path. Cart is holding.");
      wait("Yield and evaluate alternate path", "hold", 2100, () => {
        state.counters.replans++;
        state.stage++;
        record("Planner reserved clearance and generated a detour.", "path", "good");
        traverse(hazard.alternate, "Follow the clear detour", "path", () => {
          state.checks.navigation = "passed";
          state.stage++;
          checkPath("Forward pathway is clear at the patrol checkpoint.");
          home("Pathway patrol complete. One occupied segment was avoided.");
        });
      });
    });
  }

  function assist() {
    drive(customer, () => {
      wait("Listen to the customer request", "customer", 1350, () => {
        state.stage++;
        say("Alex", "ST-01", "Can you help me find rechargeable AA batteries?", "text");
        say("ST-01", "Alex", "I’ll check the electronics shelf and ask a coworker to help.", "voice");
        drive(electronics, () => scan(electronics, batteries, shelf => {
          state.inventory = { item: batteries.label, shelf: shelf.visibleQty, expectedShelf: 2, reserve: null };
          const qty = shelf.visibleQty;
          const fact = `${qty} matching ${qty === 1 ? "unit" : "units"} on the electronics shelf`;
          ground(`The virtual shelf frame confirms ${fact}.`, () => {
            notify(batteries, `A customer needs help with rechargeable AA batteries. I scanned ${fact}.`, () => {
              drive(customer, () => {
                wait("Give the customer an update", "customer", 1600, () => {
                  state.stage++;
                  const reply = qty ? `I scanned ${qty} in Electronics. Jordan is on their way to help.` : "The Electronics shelf was empty. Jordan is on their way to help find another option.";
                  say("ST-01", "Alex", reply, "voice");
                  say("Alex", "ST-01", "Thanks. I’ll wait here.", "text");
                  home("Customer update and coworker acknowledgment recorded.");
                });
              });
            });
          });
        }));
      });
    });
  }

  function runPlacement(destination, item) {
    const itemId = command.task.itemId;
    const source = commandTargets.get(item.zoneId);
    const product = itemId === "milk" ? "one carton of milk" : milkTypes.some(milk => milk.sku === item.sku)
      ? `one carton of ${item.label}` : `one unit of ${item.label}`;
    const here = destination.id === CURRENT_CART_SPOT;
    const place = here ? "beside the spot where I started" : `at ${targetName(destination)}`;

    function setDown() {
      const held = storeInventory.carrying;
      const spot = adjacentFreePosition(state.position, state.heading, storeInventory.floorItems);
      if (!spot) return finish("I couldn’t find clear floor space beside the cart. I’m still carrying the item.", "needs-review");
      wait("Set the item on the floor", "drop", 1050, () => {
        if (held?.itemId !== itemId || storeInventory.carrying !== held) {
          return finish("The requested item is no longer on the cart.", "needs-review");
        }
        const placed = layDown(storeInventory, held, spot, destination.id, state.position);
        state.floorItems = storeInventory.floorItems;
        state.cargo = { ...state.cargo, ...placed, status: "placed" };
        state.stage++;
        finish(`I put ${product} on the floor ${place}.`);
      }, { itemId, label: item.label, toFloor: spot, originZoneId: held?.originZoneId, originSlot: held?.originSlot });
    }

    function takeToDestination() {
      drive(destination, setDown);
    }

    if (storeInventory.carrying) {
      takeToDestination();
      return;
    }
    drive(source, () => scan(source, item, evidence => {
      if (evidence.visibleQty === 0) return finish(`I checked the shelf for ${item.label}. Both facings are empty.`, "needs-review");
      const verified = state.frame.detections.find(({ index, value }) => index > 0 && value === `ST:SKU:${item.sku}`);
      wait("Pick up the verified item", "pickup", 900, () => {
        if (storeInventory.carrying || !verified || !removeShelfUnit(storeInventory, source.id, itemId, verified.index)) {
          return finish("The verified shelf unit is no longer available for pickup.", "needs-review");
        }
        state.shelfVacancies = storeInventory.shelfVacancies;
        state.cargo = storeInventory.carrying = {
          itemId, label: item.label, status: "carrying", pickedUpAt: state.elapsed,
          originZoneId: source.id, originZoneLabel: commandZoneLabel(source), originSlot: verified.index,
        };
        state.stage++;
        record(`Picked up ${product} from ${targetName(source)}.`, "shelf", "good");
        takeToDestination();
      }, { itemId, label: item.label, originZoneId: source.id, originSlot: verified?.index });
    }));
  }

  function runReturn({ placed, target, item }, onReturned, skipped, verifyFloor = false) {
    const { placementId, itemId, originSlot } = placed;
    const hold = message => skipped ? skipped(message) : finish(message, "needs-review");
    const condition = floorConditionDecision(placed);
    if (!condition.returnable) return hold(`${placed.label} needs associate review. ${condition.reason}`);
    const location = `${commandZoneLabel(target)}, shelf slot ${originSlot}`;

    function replaceUnit() {
      scan(target, item, () => {
        const empty = state.frame.detections.some(hit =>
          hit.index === originSlot && hit.value === `ST:LOC:EMPTY-${originSlot}`);
        if (!empty) return hold(`The original shelf slot at ${location} is occupied. I’m still carrying ${item.label}.`);
        wait("Put the item back in its original shelf slot", "restore", 1120, () => {
          if (storeInventory.carrying?.placementId !== placementId || !restoreShelfUnit(storeInventory, target.id, itemId, originSlot)) {
            return hold("The shelf return could not be reconciled with the inventory.");
          }
          state.shelfVacancies = storeInventory.shelfVacancies;
          storeInventory.carrying = null;
          state.cargo = { ...state.cargo, status: "restored" };
          state.stage++;
          record(`Returned ${item.label} to ${location}.`, "shelf", "good");
          const verificationFailure = `The item was put back at ${location}, but its shelf slot could not be verified.`;
          scan(target, item, evidence => {
            const returned = state.frame.detections.some(hit => hit.index === originSlot && hit.value === `ST:SKU:${item.sku}`);
            if (!returned) {
              state.checks.evidence = "blocked";
              return hold(verificationFailure);
            }
            state.inventory = { item: item.label, shelf: evidence.visibleQty, expectedShelf: SHELF_CAPACITY, reserve: null };
            if (onReturned) onReturned();
            else finish(`I put ${item.label} back at ${location}. I verified ${evidence.visibleQty} on the shelf.`);
          }, { verificationFailure, onUnverified: () => hold(verificationFailure) });
        }, { itemId, label: item.label, originZoneId: target.id, originSlot });
      }, { onUnverified: () => hold(`I couldn’t verify the original shelf at ${location}.`) });
    }

    function goToShelf() { drive(target, replaceUnit, "travel", () => hold(`I couldn’t reach the original shelf at ${location}.`)); }

    if (storeInventory.carrying?.placementId === placementId) return goToShelf();
    const approach = placed.pickupPosition ??
      adjacentFreePosition(placed.position, face(placed.position, state.position), storeInventory.floorItems);
    const blocked = `I couldn’t find a clear approach to ${item.label} on the floor.`;
    if (!approach) return skipped ? skipped(blocked) : finish(blocked, "needs-review");
    drive(atWaypoint(placementId, `${item.label} on the floor`, approach), () => {
      state.heading = face(state.position, placed.position);
      wait("Pick up the matching item from the floor", "pickup", 980, () => {
        const floorItem = storeInventory.floorItems.find(floor => floor.placementId === placementId);
        if (!floorItem || storeInventory.carrying) return hold("The floor pickup could not be reconciled with the inventory.");
        const observed = floorConditionDecision(floorItem);
        if (!observed.returnable) return hold(`${floorItem.label} needs associate review. ${observed.reason}`);
        if (verifyFloor) {
          const labels = [`ST:LOC:${placementId.toUpperCase()}`, `ST:SKU:${item.sku}`];
          const visible = distance(state.position, floorItem.position) <= 2 && clearStaticSegment(state.position, floorItem.position);
          if (visible) state.frame = captureFrame(labels);
          const identified = visible && labels.every((label, index) => state.frame.detections.some(hit => hit.index === index && hit.value === label));
          state.evidence.push({ kind: "floor", placementId, sku: item.sku, identified });
          if (!identified) return hold(`I couldn’t verify ${placementId} at the pickup point. I left it in place.`);
        }
        storeInventory.floorItems = storeInventory.floorItems.filter(floor => floor !== floorItem);
        state.floorItems = storeInventory.floorItems;
        state.cargo = storeInventory.carrying = { ...floorItem, status: "carrying", pickedUpAt: state.elapsed };
        state.stage++;
        record(`Picked up ${item.label} for return to ${location}.`, "shelf", "good");
        goToShelf();
      }, { itemId, label: item.label, fromFloor: placed.position, originZoneId: target.id, originSlot });
    }, "travel", skipped ? () => skipped(blocked) : undefined);
  }

  function runInventory({ task: { itemId, zoneId }, item }) {
    let rows;
    if (zoneId === reserve.id) {
      rows = [...commandItems.entries()]
        .filter(([id]) => !itemId || itemId === id)
        .map(([id, entry]) => ({
          itemId: id, label: entry.label, zoneId: reserve.id, zoneLabel: reserve.name,
          shelf: null, aisle: null, reserve: pilotReserveUnits(storeInventory, id),
        }));
    } else {
      const floorCounts = new Map();
      for (const floor of storeInventory.floorItems) {
        if (!commandTargets.has(floor.zoneId) || (itemId && floor.itemId !== itemId) || (zoneId && floor.zoneId !== zoneId)) continue;
        const key = `${floor.zoneId}:${floor.itemId}`;
        floorCounts.set(key, { floor, count: (floorCounts.get(key)?.count ?? 0) + 1 });
      }
      rows = productLocations
        .filter(entry => (!itemId || itemId === entry.itemId) && (!zoneId || zoneId === entry.target.id))
        .map(({ itemId: id, item: entry, target }) => {
          const shelf = occupiedShelfSlots(storeInventory, target.id, id).length;
          const key = `${target.id}:${id}`;
          const aisle = shelf + (floorCounts.get(key)?.count ?? 0);
          floorCounts.delete(key);
          return {
            itemId: id, label: entry.label, zoneId: target.id, zoneLabel: commandZoneLabel(target),
            shelf, aisle, reserve: pilotReserveUnits(storeInventory, id),
          };
        });
      for (const { floor, count } of floorCounts.values()) {
        rows.push({ itemId: floor.itemId, label: floor.label, zoneId: floor.zoneId, zoneLabel: commandZoneLabel(commandTargets.get(floor.zoneId)),
          shelf: null, aisle: count, reserve: pilotReserveUnits(storeInventory, floor.itemId) });
      }
      if (!zoneId && (!itemId || itemId === "cereal")) {
        rows.push({ itemId: "cereal", label: "Cereal", zoneId: null, zoneLabel: "Staged sample", shelf: null, aisle: null, reserve: null });
      }
    }
    state.inventoryReport = { source: "simulated inventory ledger", rows };
    state.stage++;
    if (!rows.length) return finish(`There is no modeled inventory${item ? ` for ${item.label}` : ""} at ${command.task.zoneLabel}.`, "needs-review");
    if (rows.length === 1) {
      const row = rows[0];
      const shelf = row.shelf === null ? "" : ` ${row.shelf} on the shelf.`;
      const aisle = row.aisle === null ? "" : ` ${row.aisle} tracked in the aisle.`;
      return finish(`${row.label} at ${row.zoneLabel}.${shelf}${aisle} Back room: ${row.reserve ?? "count unavailable"}.`);
    }
    const reserveSummary = rows.some(row => row.reserve !== null)
      ? "Back room counts are shown where the simulator has a configured count."
      : "Back room counts for these items are unavailable.";
    finish(`The simulated inventory report is ready for ${rows.length} item and location entries. ${reserveSummary}`);
  }

  function runCommand() {
    if (command.task.type === "world") return executeWorldPlan(command.task.plan, {
      state, storeInventory, targets: commandTargets, items: commandItems, drive, planRoute, focus, wait, captureFrame,
      scan, record, notify, finish,
      returnFloorItem: (placed, target, item, onReturned, skipped) => runReturn({ placed, target, item }, onReturned, skipped, true),
    });
    if (command.task.type === "pilot") return executePilotTask(command.task, {
      state, storeInventory, productLocations, targets: commandTargets, items: commandItems,
      reserve, dock, drive, planRoute, scan, captureFrame, wait, record, notify, finish, replayException,
      returnFloorItem: (placed, target, item, onReturned, skipped) => runReturn({ placed, target, item }, onReturned, skipped, true),
    });
    const { target, item, task: { type, zoneLabel, channel, text } } = command;
    if (type === "associate") {
      if (channel === "voice") {
        state.actors.coworker = placeAssociate(state.position, state.heading);
        if (!state.actors.coworker) {
          finish("No clear space for a voice exchange. Try messaging Jordan.", "needs-review");
          return;
        }
      }
      notify({ label: "Associate request" }, text, () => {
        finish(`Jordan acknowledged the simulated ${channel} message.`);
      }, "I received your message. I’ll follow up if it needs a store action.", channel);
      return;
    }
    if (type === "navigate") {
      drive(target, () => {
        state.visited.push(target.id);
        finish(`Arrived at ${zoneLabel}. The cart is parked here.`);
      });
      return;
    }
    if (type === "place") {
      runPlacement(target, item);
      return;
    }
    if (type === "return") return runReturn(command, undefined, undefined, true);
    if (type === "inventory") return runInventory(command);
    if (type === "scan") {
      const visibleProducts = shelfProducts(target);
      const observedItem = target === reserve ? oats : publicTargets.includes(target)
        ? visibleProducts.find(product => product.sku === item?.sku) ?? visibleProducts[0] : null;
      drive(target, () => scan(target, observedItem, evidence => {
        if (item && item.sku !== observedItem?.sku) {
          state.checks.evidence = "blocked";
          state.observation = `The QR evidence at ${zoneLabel} did not identify ${item.label}.`;
          finish(state.observation, "needs-review");
          return;
        }
        if (observedItem) {
          state.inventory = target === reserve
            ? { item: observedItem.label, shelf: null, expectedShelf: 2, reserve: evidence.visibleQty }
            : { item: observedItem.label, shelf: evidence.visibleQty, expectedShelf: 2, reserve: null };
        }
        if (observedItem?.sku === "MILK") {
          const { visibleQty: count } = evidence;
          finish(count
            ? `Yes. I found ${count} ${count === 1 ? "carton" : "cartons"} of milk in the cooler.`
            : "The milk cooler scan confirmed both milk facings are empty.");
        } else if (milkTypes.some(milk => milk.sku === observedItem?.sku)) {
          const { visibleQty: count } = evidence;
          finish(`I found ${count} ${count === 1 ? "carton" : "cartons"} of ${observedItem.label} in the cooler.`);
        } else {
          finish(`Scan complete at ${zoneLabel}. ${state.observation}`);
        }
      }, target === reserve ? { phaseKind: "stock" } : undefined));
      return;
    }

    function deliver() {
      drive(target, () => {
        state.actors.coworker = placeAssociate(state.position, state.heading);
        if (!state.actors.coworker) return finish(`No clear handoff space at ${zoneLabel}. The item is still on the cart.`, "needs-review");
        notify(item, `I arrived at ${zoneLabel} with a simulated sample of ${item.label}. Please confirm receipt.`, () => {
          storeInventory.carrying = null;
          state.cargo = { ...state.cargo, status: "delivered", deliveredAt: state.elapsed };
          state.visited.push(target.id);
          finish(`Simulated delivery complete. Jordan acknowledged ${item.label} at ${zoneLabel}.`);
        }, `I received the simulated sample of ${item.label} at ${zoneLabel}.`);
      });
    }

    function pickUp() {
      focus(dock);
      wait("Load staged sample at the service dock", "dock", 1150, () => {
        state.cargo = storeInventory.carrying = { ...state.cargo, status: "carrying", pickedUpAt: state.elapsed };
        state.stage++;
        record(`Simulated pickup: ${item.label} at the service dock.`, "handoff", "good");
        deliver();
      });
    }

    if (storeInventory.carrying) deliver();
    else if (equal(state.position, dockPosition)) pickUp();
    else drive(dock, pickUp, "dock");
  }

  const execute = { sweep, stock, path: patrol, assist, "floor-search": floorPatrol, "floor-recovery": floorPatrol };
  wait(command ? "Prepare store command" : "Load floor plan and mission", "briefing", 950, () => {
    record(taskSummary);
    if (command) runCommand();
    else execute[scenario]();
  });

  return {
    state,
    stop(reason) {
      if (state.done) return;
      notePilotOutcome(timeline, state, taskId, taskStart, "interrupted", reason);
      record(reason, "mission", "warn");
      state.route = [];
      state.transfer = null;
      state.hardware.servoUs = 1500;
      state.phase = "Holding position";
      state.phaseKind = "done";
      state.result = "interrupted";
      state.done = true;
    },
    advance(ms) {
      if (!Number.isFinite(ms) || ms < 0) throw new RangeError("Advance requires a nonnegative duration in milliseconds");
      while (!state.done && ms >= remaining) {
        ms -= remaining;
        state.elapsed += remaining;
        state.from = state.to = state.position;
        nextAction();
      }
      if (!state.done) {
        remaining -= ms;
        state.elapsed += ms;
      }
      return state;
    },
    get fraction() { return state.duration ? 1 - remaining / state.duration : 1; },
  };
}

function replayException(reference) {
  const assets = {
    "REPLAY-WRONG-BAY": { operation: "restock-stock", itemId: "rolled-oats", qty: 1 },
    "REPLAY-UNREADABLE": { operation: "find-stock", itemId: "rolled-oats", zoneId: "aisle-08" },
    "REPLAY-SHORT-PICK": { operation: "restock-stock", itemId: "rolled-oats", qty: 3 },
  };
  const task = assets[reference];
  if (!task) return null;
  let injected = 0;
  const inventory = createStoreInventory();
  if (reference !== "REPLAY-UNREADABLE") {
    for (let slot = 1; slot <= SHELF_CAPACITY; slot++) removeShelfUnit(inventory, "aisle-08", "rolled-oats", slot);
  }
  const mission = createStoreMission({ task: { ...task, type: "pilot" }, storeInventory: inventory, captureFrame(labels) {
    if (reference === "REPLAY-SHORT-PICK" || labels[0] !== "ST:BAY:AISLE-08") return capture(labels);
    injected++;
    return capture([reference === "REPLAY-WRONG-BAY" ? "ST:BAY:AISLE-07" : "", ...labels.slice(1)]);
  } });
  const state = mission.advance(900_000);
  const transfers = state.pilotEvidence?.transfers ?? [];
  const passed = state.done && state.result === "needs-review" && (reference === "REPLAY-SHORT-PICK" ? transfers.length === 2 : injected > 0 && transfers.length === 0);
  return { reference, passed, expected: "needs-review", result: state.result, verifiedTransfers: transfers.length,
    injectedFrames: injected, simulatedMs: Math.round(state.elapsed), notes: state.resultSummary, checks: state.checks, evidence: state.evidence };
}
