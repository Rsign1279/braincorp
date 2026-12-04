import { AISLES, DEPARTMENTS, FIXTURES, FLOOR, WAYPOINTS } from "./layout.js";
import { removeShelfUnit, restoreShelfUnit } from "./inventory.js";

const aisleStock = [
  "Fish fillets|Atlantic salmon fillets|Tilapia fillets|Raw shrimp",
  "Seasonal bouquet|Red roses|White lilies|Sunflower bouquet",
  "Frozen peas|Frozen corn|Vanilla ice cream|Chocolate ice cream|Strawberry ice cream|Pepperoni pizza",
  "Whole-grain pasta|Spaghetti|Penne|Elbow macaroni|Egg noodles",
  "Tomato sauce|Marinara sauce|Crushed tomatoes|Basil pesto",
  "Maple granola|Honey oat cereal|Corn flakes|Raisin bran",
  "Brown rice|Jasmine rice|White rice|Quinoa|Couscous",
  "Whole grain oats|Quick oats|Steel-cut oats|All-purpose flour|Granulated sugar",
  "Black beans|Pinto beans|Chickpeas|Red lentils",
  "Olive oil|Canola oil|Avocado oil|Balsamic vinegar",
  "Green tea|Black tea|Chamomile tea|Ground coffee",
  "Wheat crackers|Saltine crackers|Pretzels|Butter crackers",
  "Apple juice|Orange juice|Cranberry juice|Grape juice",
  "Trail mix|Roasted almonds|Salted cashews|Dried cranberries",
];

const departmentStock = {
  dairy: "Greek yogurt|Sour cream|Salted butter|Cottage cheese|Large eggs",
  milk: "Whole milk|2% milk|Skim milk",
  beverages: "Sparkling water|Cola|Lemon-lime soda|Spring water",
  infants: "Baby diapers|Baby wipes|Oat baby cereal|Apple puree",
  boys: "Boys cotton T-shirt|Boys denim jeans|Boys fleece hoodie",
  girls: "Girls cotton T-shirt|Girls denim jeans|Girls knit cardigan",
  shoes: "Running shoes|Canvas sneakers|Rain boots",
  "home-decor": "Picture frame|Decorative vase|Pillar candle",
  domestics: "Bath towel|Cotton sheet set|Standard pillowcase",
  "fabric-crafts": "Cotton fabric|Acrylic paint set|Embroidery thread",
  "tire-lube": "All-season tire|Touring tire",
  "deli-meat": "Sliced turkey breast|Genoa salami|Cheddar cheese|Swiss cheese",
  meat: "Ground beef|Chicken breast|Pork chops|Ground turkey",
  produce: "Gala apples|Navel oranges|Bananas|Green grapes|Broccoli|Carrots|Red bell peppers|Russet potatoes",
  "bakery-deli": "Sourdough bread|Butter croissants|Blueberry muffins",
  chemicals: "Dish soap|Liquid laundry detergent|Glass cleaner",
  paper: "Paper towels|Toilet tissue|Facial tissues",
  "home-office": "Composition notebook|Black ballpoint pens|Printer paper",
  cards: "Birthday card|Thank-you card|Anniversary card",
  candy: "Chocolate bars|Gummy bears|Fruit chews|Chocolate peanut butter cups",
  "mens-north": "Men’s cotton T-shirt|Men’s denim jeans|Men’s polo shirt",
  "mens-workwear": "Canvas work pants|Hi-vis vest|Work gloves",
  socks: "Crew socks|Ankle socks|Opaque tights",
  intimates: "Cotton briefs|Seamless camisole|Sports bra",
  jewelry: "Stud earrings|Silver pendant|Charm bracelet",
  accessories: "Canvas tote bag|Baseball cap|Leather belt",
  electronics: "Rechargeable AA batteries|USB-C cable|HDMI cable|Wireless mouse|Bluetooth headphones",
  hardware: "Paint roller|Paint brush|Tape measure|Screwdriver set",
  "car-care": "Windshield washer fluid|Microfiber cloth|Car wash soap",
  "sporting-goods": "Tennis balls|Basketball|Soccer ball|Yoga mat",
  toys: "Jigsaw puzzle|Building blocks|Plush bear|Board game",
  "mens-south": "Men’s Oxford shirt|Men’s chinos|Men’s fleece jacket",
  ladies: "Women’s cotton T-shirt|Women’s denim jeans|Women’s knit sweater",
  "small-appliances": "Electric kettle|Two-slice toaster|Drip coffee maker",
  housewares: "Glass food container|Nonstick skillet|Household storage bin",
  seasonal: "Patio string lights|Citronella candle|Outdoor cushion",
  health: "Cotton pads|Adhesive bandages|Toothbrush|Hand sanitizer",
  cosmetics: "Hand cream|Tinted lip balm|Mascara",
  "pet-foods": "Dry pet food|Dry cat food|Dog treats|Cat litter",
  pharmacy: "Digital thermometer|Pill organizer|Saline nasal spray",
  garden: "Potting mix|Basil plant|Marigold plant|Tomato plant|Rosemary plant",
};

const categoryLegacy = {
  apparel: "Cotton basics", automotive: "Windshield washer fluid", beauty: "Hand cream",
  beverage: "Sparkling water", fresh: "Fresh department pack", garden: "Potting mix",
  grocery: "Chocolate bars", hardware: "Paint roller", health: "Cotton pads",
  home: "Household storage bin", pets: "Dry pet food", sports: "Tennis balls", toys: "Jigsaw puzzle",
};
const known = {
  "Whole milk": ["milk", "whole dairy milk|vitamin d milk|0291042600024"],
  "2% milk": ["2-percent-milk", "2 percent milk|two percent milk|reduced fat milk|0291042600031"],
  "Skim milk": ["skim-milk", "nonfat milk|fat free milk|skimmed milk|0291042600048"],
  "Whole grain oats": ["rolled-oats", "rolled oats|oats|wholegrain oats|plain rolled oats|0291042600017"],
  "Large eggs": ["large-eggs", "eggs|egg|shell eggs|a dozen eggs|dozen eggs|egg carton|carton of eggs|large white eggs"],
  "Building blocks": ["building-blocks", "building toys|building toy|toy blocks|construction blocks|construction toys|block set|toy building blocks"],
  "Granulated sugar": ["granulated-sugar", "sugar|white sugar|white granulated sugar|table sugar|cane sugar"],
  "Brown rice": ["brown-rice", "long grain brown rice|0291042600062"],
  "Rechargeable AA batteries": ["rechargeable-aa", "aa batteries|rechargeable aa|nimh aa|0291042600055"],
  "Jigsaw puzzle": ["puzzle", "jigsaw puzzles|puzzles|landscape jigsaw|0291042600079"],
  "Wheat crackers": ["crackers", "whole wheat crackers"],
  "Chocolate bars": ["chocolate", "chocolate bar"],
  "Household storage bin": ["storage-bin", "storage bin"],
  "Fresh department pack": ["fresh-product", ""],
  "Windshield washer fluid": ["washer-fluid", "wiper fluid|washer fluid"],
  "Dry pet food": ["pet-food", "dry dog food|dog food"],
  "Toilet tissue": ["toilet-tissue", "toilet paper|bathroom tissue"],
  "Chocolate ice cream": ["chocolate-ice-cream", "chocolate icecream|chocolate ice-cream|chocolate frozen ice cream"],
};

export function normalizeWorldName(value) {
  return String(value ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/['’]/g, "").replace(/%/g, " percent ").replace(/[^a-z0-9]+/g, " ").trim();
}

const registeredProducts = new Map();
function register(label) {
  const [id = normalizeWorldName(label).replaceAll(" ", "-"), names = ""] = known[label] ?? [];
  if (!registeredProducts.has(id)) registeredProducts.set(id, {
    id, itemId: id, sku: id.toUpperCase(), label, aliases: names.split("|").filter(Boolean),
  });
  return registeredProducts.get(id);
}

export const WORLD_ZONES = [
  ...AISLES.map(zone => ({ ...zone, label: `Aisle ${zone.number}${zone.number <= 3 ? ` · ${zone.name}` : ""}` })),
  ...DEPARTMENTS.map(zone => ({ ...zone, label: zone.name })),
  ...[["dock", "Service dock", "dock"], ["entrance-east", "East entrance", "entranceEast"],
    ["entrance-west", "West entrance", "entranceWest"], ["cross-aisle", "Main cross-aisle", "crossAisle"]]
    .map(([id, label, key]) => ({ id, name: label, label, category: "service", approach: WAYPOINTS[key] })),
];
const zones = new Map(WORLD_ZONES.map(zone => [zone.id, zone]));
const fixedDepartments = {
  "cooler-dairy": "dairy", "cooler-milk": "milk", "cooler-deli": "deli-meat", "cooler-meat": "meat",
  "produce-a": "produce", "produce-b": "produce", "bakery-counter": "bakery-deli", "pharmacy-counter": "pharmacy",
  "layaway-counter": "layaway", "fitting-counter": "fitting", "portrait-counter": "portrait",
  "styles-counter": "smart-styles", "cooks-counter": "cooks", "vision-counter": "vision-center",
  "grill-counter": "radio-grill", "photo-counter": "photo", "customer-service-counter": "customer-service",
};
function deptFor(fixture) {
  const { id } = fixture;
  if (zones.has(id)) return id;
  if (fixedDepartments[id]) return fixedDepartments[id];
  if (id.startsWith("stock-")) return "stockroom";
  if (id.startsWith("tire-")) return "tire-lube";
  if (id.startsWith("garden-")) return "garden";
  if (id.startsWith("checkout-")) return "registers";
  return id.replace(/-fixture-\d+$/, "");
}

export function fixtureAxes([x, z, width, depth]) {
  const turn = width >= depth ? 0 : Math.PI / 2;
  const cx = x + width / 2, cz = z + depth / 2;
  return {
    x: cx, z: cz, width: Math.max(width, depth), depth: Math.min(width, depth), turn,
    position(u, v) { return turn ? [cx + v, cz - u] : [cx + u, cz + v]; },
  };
}

const fixtureLocations = new Map();
function fixtureApproaches({ width, depth, position }, side, offset) {
  const seeFrom = side * (depth / 2 + .71);
  const offsets = [offset, offset + width * .31, offset - width * .31, offset + width * .62, offset - width * .62];
  const scanApproaches = offsets.map(u => position(u, seeFrom));
  const approaches = [...scanApproaches, ...offsets.map(u => position(u, -seeFrom))];
  return { approaches, scanApproaches };
}

function createLocation(fixture, zone, suffix, label, side, offset = 0) {
  const fixtureId = fixture.id;
  const id = suffix ? `${fixtureId}-${suffix}` : fixtureId;
  const axes = fixtureAxes(fixture.rect);
  const { approaches, scanApproaches } = fixtureApproaches(axes, side, offset);
  const kind = zone.id === "stockroom" ? "reserve" : "shelf";
  const scanPoint = axes.position(offset, side * axes.depth * .34);
  const row = { id, locationId: id, fixtureId, zoneId: zone.id, kind, name: label, label,
    rect: fixture.rect, approach: scanApproaches[0], approaches, scanApproaches, scanPoint, side, slots: [] };
  const locations = fixtureLocations.get(fixtureId) ?? [];
  fixtureLocations.set(fixtureId, [...locations, row]);
  return row;
}

function addSlot(location, label, position, turn, details = {}) {
  const item = register(label);
  const slot = location.slots.filter(row => row.itemId === item.id).length + 1;
  const { initiallyOccupied = true, scale, appearance = "package", bay = 1, shelf = 1, legacy } = details;
  location.slots.push({
    id: `${location.id}:${item.id}:${slot}`, itemId: item.id, slot, fixtureId: location.fixtureId,
    locationId: location.id, zoneId: location.zoneId, position, turn, initiallyOccupied, scale, appearance, bay, shelf, legacy,
    ...(legacy?.kind === "shelf" && { legacyKey: `${location.zoneId}:${item.id}:${slot}` }),
  });
}

function putAt(location, axes, label, u, y, v, details) {
  const p = axes.position(u, v);
  const turn = axes.turn + (location.side < 0 ? Math.PI : 0);
  addSlot(location, label, [p[0], y, p[1]], turn, details);
}

function primaryLegacy(zone) {
  if (zone.id === "milk") return departmentStock.milk.split("|");
  if (zone.id === "electronics") return ["Rechargeable AA batteries"];
  const label = zone.number ? aisleStock[zone.number - 1].split("|")[0] : categoryLegacy[zone.category];
  return label ? [label] : [];
}

function primaryFixture(zoneId, fixtureId) {
  const id = ({ dairy: "cooler-dairy", "deli-meat": "cooler-deli", meat: "cooler-meat", produce: "produce-a",
    "bakery-deli": "bakery-counter", milk: "cooler-milk", garden: "garden-a", "tire-lube": "tire-a",
    pharmacy: "pharmacy-counter" })[zoneId] ?? (zoneId.startsWith("aisle-") ? zoneId : `${zoneId}-fixture-1`);
  return fixtureId === id;
}

function trackLegacyFacing(location, axes, label, u, y, v, details = {}) {
  putAt(location, axes, label, u, y, v, { ...details, legacy: { kind: "shelf", id: location.zoneId } });
}

const extraDisplay = {
  "aisle-08": ["aisle-08-endcap", "Aisle 8 endcap", "Whole grain oats", 1],
  "cooler-dairy": ["dairy-secondary-cooler", "Dairy secondary cooler", "Whole milk", 1],
  "toys-fixture-1": ["toys-endcap", "Toys endcap", "Jigsaw puzzle", 0],
};

function modelExtraDisplay(fixture, zone, axes) {
  const display = extraDisplay[fixture.id];
  if (!display) return;
  const [id, name, label, qty] = display;
  const u = axes.width * .46;
  const row = createLocation(fixture, zone, "secondary", name, 1, u);
  putAt(row, axes, label, u, .24, axes.depth * .29, {
    initiallyOccupied: qty > 0, bay: Math.max(1, Math.floor(axes.width / 1.55)), shelf: 1,
    legacy: { kind: "display", id },
  });
}

function modelRack(fixture, zone, labels, axes, index, legacy) {
  const { width, depth } = axes;
  const bays = Math.max(1, Math.floor(width / 1.55));
  const cold = fixture.kind === "cooler";
  const tower = cold ? 2.28 : 1.97;
  const sides = fixture.id.startsWith("cooler-") ? [1] : [1, -1];
  const featured = new Set(legacy);
  const freezer = fixture.id === "aisle-03";
  const background = labels.filter(label => !featured.has(label) && (!freezer || label !== "Chocolate ice cream"));
  for (const side of sides) {
    const name = `${zone.label} · ${cold ? "Cooler" : "Rack"} ${index}${sides.length > 1 ? side === 1 ? " A" : " B" : ""}`;
    const row = createLocation(fixture, zone, side === 1 ? "" : "b", name, side);
    for (let j = 0; j < bays; j++) {
      const u = (j / bays - .5) * (width - .12);
      const space = width / bays;
      const milk = fixture.id === "cooler-milk";
      for (let h = 0; h < 4; h++) {
        const y = .216 + h * ((tower - .46) / 4);
        for (let c = 0; c < 3; c++) {
          const column = u + space * (.19 + c * .3);
          const v = side * depth * .24;
          const special = side === 1 && h === 2 && c < 2 &&
            (milk ? legacy[j] : j === Math.floor(bays / 2) ? legacy[0] : null);
          if (special) {
            trackLegacyFacing(row, axes, special, column, y, v + depth * .05, { bay: j + 1, shelf: h + 1 });
            continue;
          }
          if (freezer && j === Math.floor(bays / 2) + 1 && h === 2) {
            putAt(row, axes, "Chocolate ice cream", column, y, v, { initiallyOccupied: false, bay: j + 1, shelf: h + 1 });
            continue;
          }
          if (!background.length || (c + j * 5 + h * 3 + index * 2 + (side > 0 ? 7 : 1)) % 19 === 0) continue;
          if (side > 0 && j === bays - 1 && h === 0 && c === 2 && extraDisplay[fixture.id]) continue;
          const label = background[(j + h * 2 + (side < 0 ? 2 : 0) + index) % background.length];
          putAt(row, axes, label, column, y, v, {
            bay: j + 1, shelf: h + 1, scale: [Math.min(space * .268, .37) / .26, cold ? 1.05 : .96, Math.min(.25, depth * .26) / .143],
            initiallyOccupied: label !== "Chocolate ice cream",
          });
        }
      }
    }
    // Distinct dairy products occupy real positions rather than being counted as
    // decorative copies of one of the three session-tracked milk SKUs.
    if (fixture.id === "cooler-milk") {
      for (const [n, label] of ["Chocolate milk", "Strawberry milk", "Buttermilk"].entries()) {
        for (let c = 0; c < 3; c++) {
          const space = width / bays;
          const u = (n / bays - .5) * (width - .12) + space * (.19 + c * .3);
          for (const shelf of [1, 2, 4]) {
            putAt(row, axes, label, u, .216 + (shelf - 1) * ((tower - .46) / 4), depth * .24, { bay: n + 1, shelf });
          }
        }
      }
    }
  }
}

function modelTable(fixture, zone, labels, axes, index, legacy) {
  const { width, depth } = axes;
  const label = `${zone.label} · Display ${index}`;
  const row = createLocation(fixture, zone, "", label, 1);
  const garden = fixture.category === "garden" || fixture.id === "aisle-02";
  const fish = fixture.id === "aisle-01";
  const count = Math.min(11, Math.max(2, Math.round(width / .95)));
  const w = width / count;
  const background = labels.filter(label => !legacy.includes(label));
  for (let bay = 0; bay < count; bay++) {
    const center = (bay - (count - 1) / 2) * w;
    const item = background[(bay + (index - 1) * 3) % background.length];
    if (!item) continue;
    if (garden) {
      for (let n = 0; n < 2; n++) {
        putAt(row, axes, item, center, .85, (n - .5) * depth * .5, {
          appearance: fixture.id === "aisle-02" ? "bouquet" : "plant", bay: bay + 1,
        });
      }
    } else {
      for (let a = 0; a < 4; a++) for (let b = 0; b < 3; b++) {
        putAt(row, axes, item, center + w * (a - 1.5) * .207, fish ? .9 : .92, depth * (b - 1) * .239,
          { appearance: fish ? "fish" : "produce", bay: bay + 1 });
      }
    }
  }
  for (const item of legacy) for (const slot of [1, 2]) {
    trackLegacyFacing(row, axes, item, (slot - 1.5) * Math.min(.33, width * .37), 1.15, depth * .39);
  }
}

function modelSpecial(fixture, zone, labels, axes, index, legacy) {
  const { width, depth } = axes;
  const row = createLocation(fixture, zone, "", `${zone.label} · Display ${index}`, 1);
  const background = labels.filter(label => !legacy.includes(label));
  if (fixture.kind === "apparel") {
    const count = Math.min(22, Math.max(4, Math.floor(width / .29)));
    for (let i = 0; i < count; i++) {
      const item = background[(i + index) % background.length];
      if (item) putAt(row, axes, item, (i / (count - 1) - .5) * width * .87, 1.48, 0,
        { appearance: zone.id === "shoes" ? "shoes" : "apparel", bay: i + 1 });
    }
  } else if (fixture.kind === "pallet") {
    for (let i = 0; i < 4; i++) {
      if (background.length) putAt(row, axes, background[index % background.length], 0, .204 + i * .177, 0, { appearance: "tire" });
    }
  } else {
    // Demo screens, checkout equipment and display cases are separately modeled
    // fixtures. Sellable units occupy a front-facing line on the display.
    const count = Math.max(1, Math.floor(width / .38));
    for (let i = 0; i < count; i++) {
      const item = background[(i + index) % background.length];
      if (item) putAt(row, axes, item, ((i + .5) / count - .5) * width, fixture.kind === "counter" ? 1.03 : .885, depth * .33,
        { scale: [.74, .74, .74], bay: i + 1 });
    }
  }
  const height = fixture.kind === "pallet" ? .43 : fixture.kind === "apparel" ? .25 : fixture.kind === "counter" ? 1.03 : .881;
  for (const item of legacy) for (const slot of [1, 2]) {
    trackLegacyFacing(row, axes, item, (slot - 1.5) * Math.min(.33, width * .37), height, -depth * .23);
  }
}

const legacyReserve = {
  "stock-pallet-a": ["Reserve bin A", "Whole grain oats", 0],
  "stock-pallet-b": ["Reserve bin B", "Whole grain oats", 2],
  "stock-pallet-c": ["Reserve bin C", "Jigsaw puzzle", 1],
};
const reserveRacks = {
  "stock-rack-a": ["Reserve rack A", "Tomato sauce|Brown rice|Black beans|Wheat crackers|Apple juice|Granulated sugar"],
  "stock-rack-b": ["Freezer reserve B", "Chocolate ice cream|Vanilla ice cream|Strawberry ice cream|Frozen peas|Pepperoni pizza"],
  "stock-rack-c": ["Reserve rack C", "Rechargeable AA batteries|Paper towels|Dry pet food|Tennis balls|Salted cashews"],
};
function modelReserve(fixture, zone, axes) {
  const bin = legacyReserve[fixture.id];
  if (bin) {
    const [name, label, qty] = bin;
    const row = createLocation(fixture, zone, "", name, axes.turn ? -1 : 1);
    for (let index = 0; index < 4; index++) {
      const u = (index % 2 - .5) * axes.width * .44;
      putAt(row, axes, label, u, .15 + Math.floor(index / 2) * .29, 0, {
        initiallyOccupied: index < qty, bay: 1, shelf: 1 + Math.floor(index / 2),
        legacy: { kind: "reserve", id: fixture.id },
      });
    }
    return;
  }
  const [name, list] = reserveRacks[fixture.id];
  const items = list.split("|");
  const row = createLocation(fixture, zone, "", name, 1);
  const step = ((fixture.kind === "cooler" ? 2.28 : 1.97) - .46) / 4;
  for (const [index, label] of items.entries()) {
    const u = ((index + .5) / items.length - .5) * axes.width * .93;
    for (let i = 0; i < 4; i++) {
      putAt(row, axes, label, u + (i % 2 - .5) * .25, .216 + Math.floor(i / 2) * step, axes.depth * .26,
        { bay: index + 1, shelf: 1 + Math.floor(i / 2), initiallyOccupied: i < (label === "Chocolate ice cream" ? 4 : 2 + (index % 3)) });
    }
  }
}

const zoneFixtureCounts = new Map();
for (const fixture of FIXTURES) {
  const zone = zones.get(deptFor(fixture));
  const axes = fixtureAxes(fixture.rect);
  const index = (zoneFixtureCounts.get(zone.id) ?? 0) + 1;
  zoneFixtureCounts.set(zone.id, index);
  if (zone.id === "stockroom") {
    modelReserve(fixture, zone, axes);
    continue;
  }
  const labels = (aisleStock[zone.number - 1] ?? departmentStock[zone.id] ?? "").split("|").filter(Boolean);
  const legacy = primaryFixture(zone.id, fixture.id) ? primaryLegacy(zone) : [];
  if (!labels.length && !legacy.length) continue;
  if (fixture.kind === "produce" || fixture.id === "aisle-01") modelTable(fixture, zone, labels, axes, index, legacy);
  else if (["apparel", "counter", "pallet"].includes(fixture.kind) || fixture.kind === "island" && fixture.category === "electronics") {
    modelSpecial(fixture, zone, labels, axes, index, legacy);
  } else modelRack(fixture, zone, labels, axes, index, legacy);
  modelExtraDisplay(fixture, zone, axes);
}

export const WORLD_PRODUCTS = [...registeredProducts.values()];
export const WORLD_LOCATIONS = [...fixtureLocations.values()].flat();
function groupBy(rows, key) {
  const groups = new Map();
  for (const row of rows) {
    const id = key(row);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(row);
  }
  return groups;
}
export const WORLD_PRODUCT_LOCATIONS = WORLD_LOCATIONS.flatMap(location => {
  const byItem = groupBy(location.slots, slot => slot.itemId);
  return [...byItem].map(([itemId, slots]) => ({ ...location, itemId, slots }));
});
export const WORLD_OBJECTS = [
  ...WORLD_ZONES.map(zone => ({ id: zone.id, objectId: `zone:${zone.id}`, label: zone.label, kind: "zone", zoneId: zone.id,
    position: zone.approach, approach: zone.approach, rect: zone.rect })),
  ...FIXTURES.map(fixture => {
    const zoneId = deptFor(fixture);
    const slot = fixtureLocations.get(fixture.id)?.[0];
    const axes = fixtureAxes(fixture.rect);
    const approaches = slot?.approaches ?? fixtureApproaches(axes, fixture.category === "checkout" ? -1 : 1, 0).approaches;
    const fixtureNumber = /-(\d+)$/.exec(fixture.id)?.[1];
    const suffix = fixtureNumber ? ` ${fixtureNumber}` : "";
    return { id: fixture.id, objectId: `fixture:${fixture.id}`, label: slot?.name ?? `${zones.get(zoneId).label} · ${fixture.kind}${suffix}`,
      kind: fixture.kind, zoneId, rect: fixture.rect, position: [axes.x, axes.z],
      approach: approaches[0], approaches };
  }),
  ...FLOOR.openings.map(opening => {
    const stockroom = opening.id === "stockroom-door";
    const position = opening.a.map((axis, i) => (axis + opening.b[i]) / 2);
    return { ...opening, objectId: `opening:${opening.id}`, label: opening.id.replaceAll("-", " "), kind: "opening",
      position, approach: [position[0], position[1] + (stockroom ? .88 : -.88)], zoneId: stockroom ? "stockroom" : opening.id };
  }),
  ...Object.entries(WAYPOINTS).map(([id, position]) => ({ id: `waypoint-${id}`, objectId: `waypoint:${id}`,
    label: id.replace(/[A-Z]/g, c => ` ${c.toLowerCase()}`), kind: "waypoint", position, approach: position })),
];

const productLocations = groupBy(WORLD_PRODUCT_LOCATIONS, row => row.itemId);
export const getWorldProduct = id => registeredProducts.get(id) ?? null;
export const getWorldLocations = id => id == null ? WORLD_PRODUCT_LOCATIONS : productLocations.get(id) ?? [];
export const getFixtureLocations = id => fixtureLocations.get(id) ?? [];

export function worldSlotOccupied(slot, inventory) {
  const { legacy } = slot;
  if (legacy?.kind === "shelf") {
    return !inventory?.shelfVacancies?.some(row => row.itemId === slot.itemId && row.zoneId === slot.zoneId && row.slot === slot.slot);
  }
  const counter = legacy?.kind === "reserve" ? inventory?.pilot?.reserveUnits : legacy?.kind === "display" ? inventory?.pilot?.displayUnits : null;
  if (counter?.[legacy.id] !== undefined) return slot.slot <= counter[legacy.id];
  return inventory?.worldSlots?.[slot.id] ?? slot.initiallyOccupied;
}

export function writeWorldSlot(inventory, slot, occupied) {
  if (worldSlotOccupied(slot, inventory) === occupied) return false;
  const { legacy } = slot;
  if (legacy?.kind === "shelf") {
    return (occupied ? restoreShelfUnit : removeShelfUnit)(inventory, slot.zoneId, slot.itemId, slot.slot);
  }
  if (legacy) {
    const key = legacy.kind === "reserve" ? "reserveUnits" : "displayUnits";
    const pilot = inventory.pilot ??= {};
    const location = getFixtureLocations(slot.fixtureId).find(row => row.id === slot.locationId);
    const qty = location.slots.filter(row => row.itemId === slot.itemId && worldSlotOccupied(row, inventory)).length;
    if (slot.slot !== (occupied ? qty + 1 : qty)) return false;
    pilot[key] = { ...pilot[key], [legacy.id]: qty + (occupied ? 1 : -1) };
  } else inventory.worldSlots = { ...inventory.worldSlots, [slot.id]: occupied };
  return true;
}

const productNames = new Map(WORLD_PRODUCTS.map(product => [product.id,
  [...new Set([product.id, product.label, ...product.aliases].map(normalizeWorldName))]]));
const wordsFor = name => normalizeWorldName(name).split(" ").filter(Boolean).map(word =>
  word.length > 4 && word.endsWith("ies") ? `${word.slice(0, -3)}y`
    : word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word);

export function resolveWorldProduct(query) {
  const name = normalizeWorldName(query);
  if (!name) return { status: "unknown", products: [] };
  const literal = WORLD_PRODUCTS.filter(product => productNames.get(product.id).includes(name));
  if (literal.length === 1 && name !== "milk") return { status: "found", product: literal[0] };
  const requested = wordsFor(name).filter(word => !["a", "an", "the", "some", "any", "pack", "carton", "of"].includes(word));
  if (!requested.length) return { status: "unknown", products: [] };
  const exactWords = WORLD_PRODUCTS.filter(product => productNames.get(product.id).some(option =>
    wordsFor(option).join(" ") === requested.join(" ")));
  if (exactWords.length === 1 && requested[0] !== "milk") return { status: "found", product: exactWords[0] };
  const products = WORLD_PRODUCTS.filter(product => productNames.get(product.id).some(option => {
    const words = wordsFor(option);
    return words.some((word, offset) => word === requested[0] && requested.every((token, i) => token === words[offset + i]));
  }));
  if (products.length === 1 && requested.length === 1) return { status: "found", product: products[0] };
  if (products.length === 1) return { status: "unknown", products: [] };
  return { status: products.length ? "ambiguous" : "unknown", products: products.slice(0, 12) };
}

export function worldProductVocabulary() {
  return WORLD_PRODUCTS.map(({ id, label, aliases }) => [
    id, label, aliases, [...new Set(getWorldLocations(id).map(({ zoneId }) => zoneId))],
  ]);
}
