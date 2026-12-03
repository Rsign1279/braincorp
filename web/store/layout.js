// The input is a diagram rather than a dimensioned survey. All source coordinates
// are pixels in the supplied 1280 × 787 reference. One display meter is 10 pixels.
const pixelsPerMeter = 10;
const origin = [640, 385];

export function world([x, y]) {
  return [(x - origin[0]) / pixelsPerMeter, (y - origin[1]) / pixelsPerMeter];
}

function rectangle([x, y, width, depth]) {
  return [...world([x, y]), width / pixelsPerMeter, depth / pixelsPerMeter];
}

const outlinePixels = [
  [12, 70], [50, 43], [116, 43], [163, 43], [200, 43], [200, 12],
  [279, 12], [279, 54], [593, 54], [593, 15], [650, 15], [650, 55],
  [1110, 55], [1110, 64], [1260, 64], [1260, 278], [1110, 278],
  [1110, 418], [1274, 418], [1274, 689], [1034, 689], [1034, 640],
  [818, 640], [818, 687], [695, 687], [695, 724], [646, 724],
  [270, 724], [206, 724], [140, 724], [140, 557], [116, 557],
  [83, 580], [47, 580], [12, 552],
];

const stockroomPixels = [
  [30, 43], [30, -86], [194, -86], [194, 43], [163, 43], [116, 43],
];

const openingsPixels = [
  ["stockroom-door", [116, 43], [163, 43]],
  ["entrance-east", [695, 724], [646, 724]],
  ["entrance-west", [270, 724], [206, 724]],
];

const openingKeys = new Set(openingsPixels.flatMap(([, a, b]) => [
  [a, b].flat().join(","), [b, a].flat().join(","),
]));

export const FLOOR = {
  imageWidth: 1280,
  imageHeight: 787,
  unitsPerMeter: pixelsPerMeter,
  outline: outlinePixels.map(world),
  stockroom: stockroomPixels.map(world),
  bounds: rectangle([12, -86, 1262, 810]),
  openings: openingsPixels.map(([id, a, b]) => ({ id, a: world(a), b: world(b) })),
};

function edges(points, prefix, exclude) {
  return points.flatMap((a, index) => {
    const b = points[(index + 1) % points.length];
    if (exclude(a, b)) return [];
    return [{ id: prefix + (index + 1), a: world(a), b: world(b) }];
  });
}

// The reference marks a long, heavy partition at the east attachments.
// Break it at the cross aisles so the cart can reach both services.
const partitionPixels = [
  ["tire-partition-north", [1110, 64], [1110, 132]],
  ["tire-partition-south", [1110, 158], [1110, 278]],
  ["garden-partition-north", [1110, 418], [1110, 529]],
  ["garden-partition-south", [1110, 570], [1110, 640]],
];

export const WALLS = [
  ...edges(outlinePixels, "wall-", (a, b) => openingKeys.has([a, b].flat().join(","))),
  // The diagram's original exterior wall already separates the mock stockroom
  // from the customer area. Only add the three new sides to the wall list.
  ...edges(stockroomPixels, "mock-wall-", (a, b) => a[1] === 43 && b[1] === 43),
  ...partitionPixels.map(([id, a, b]) => ({ id, a: world(a), b: world(b) })),
];

function contains([x, z], polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, az] = polygon[j];
    const [bx, bz] = polygon[i];
    const onLine = Math.abs((x - ax) * (bz - az) - (z - az) * (bx - ax)) < 1e-7;
    if (onLine && x >= Math.min(ax, bx) && x <= Math.max(ax, bx) &&
        z >= Math.min(az, bz) && z <= Math.max(az, bz)) return true;
    if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) {
      inside = !inside;
    }
  }
  return inside;
}

export function floorContains(point) {
  return contains(point, FLOOR.outline) || contains(point, FLOOR.stockroom);
}

export function publicFloorContains(point) {
  return contains(point, FLOOR.outline) && !contains(point, FLOOR.stockroom);
}

const aisleRows = [
  [471, "Fish", "fresh"],
  [438, "Floral", "fresh"],
  [409, "Frozen", "frozen"],
  [385, "Aisle 4", "grocery"],
  [359, "Aisle 5", "grocery"],
  [334, "Aisle 6", "grocery"],
  [310, "Aisle 7", "grocery"],
  [284, "Aisle 8", "grocery"],
  [259, "Aisle 9", "grocery"],
  [233, "Aisle 10", "grocery"],
  [208, "Aisle 11", "grocery"],
  [182, "Aisle 12", "grocery"],
  [157, "Aisle 13", "grocery"],
  [133, "Aisle 14", "grocery"],
];

export const AISLES = aisleRows.map(([row, name, category], index) => ({
  id: "aisle-" + String(index + 1).padStart(2, "0"),
  number: index + 1,
  name,
  category,
  rect: rectangle([72, row, 138, index === 0 ? 13 : 8]),
  scan: world([143, row + (index === 0 ? 19 : 14)]),
  approach: world([143, row + (index === 0 ? 19 : 14)]),
}));

// Two designated front-facing positions on the central bin of aisle 8.
const { rect: [oatX, oatZ, oatWidth, oatDepth] } = AISLES.find(aisle => aisle.number === 8);
const oatBins = Math.floor(oatWidth / 1.55);
const oatCenter = (Math.floor(oatBins / 2) / oatBins - .5) * (oatWidth - .12);
export const OAT_FACING_CENTER = [oatX + oatWidth / 2 + oatCenter + .34 * oatWidth / oatBins, oatZ + .74 * oatDepth];

// Each group below follows the compositional blocks in the reference. Shelf use
// within a department is interpretive. Coordinates for approaches are in public aisles.
const departmentRows = [
  ["dairy", "Dairy", "fresh", [38, 57, 88, 58], [82, 117]],
  ["milk", "Milk", "fresh", [129, 57, 66, 58], [160, 117]],
  ["beverages", "Soda, water & beer", "beverage", [204, 19, 70, 105], [220, 125]],
  ["restrooms-north", "Restrooms", "service", [285, 55, 115, 16], [279, 142], { reference: "sign" }],
  ["infants", "Infants & toddlers", "home", [279, 58, 163, 71], [361, 142], { subareas: ["Diapers", "Baby food & formula"] }],
  ["boys", "Boys wear", "apparel", [444, 58, 81, 71], [489, 143]],
  ["girls", "Girls wear", "apparel", [527, 58, 67, 71], [560, 143]],
  ["layaway", "Layaway", "service", [597, 20, 50, 109], [621, 143]],
  ["shoes", "Shoes", "apparel", [649, 58, 125, 71], [710, 143]],
  ["home-decor", "Home decor", "home", [776, 58, 189, 35], [861, 143]],
  ["domestics", "Domestics", "home", [776, 94, 189, 35], [875, 143]],
  ["fabric-crafts", "Fabric & crafts", "home", [967, 58, 138, 71], [1027, 143]],
  ["tire-lube", "Tire & lube express", "automotive", [1112, 64, 148, 214], [1122, 143]],
  ["deli-meat", "Deli meat & cheese", "fresh", [23, 135, 46, 231], [59, 226]],
  ["meat", "Meat", "fresh", [23, 367, 46, 119], [59, 430]],
  ["produce", "Produce", "fresh", [55, 487, 155, 47], [185, 493]],
  ["bakery-deli", "Bakery / deli", "fresh", [52, 534, 156, 22], [137, 543]],
  ["chemicals", "Household chemicals", "home", [274, 158, 112, 112], [263, 207]],
  ["paper", "Paper products", "home", [274, 272, 112, 111], [263, 329]],
  ["home-office", "Home / office", "home", [274, 385, 112, 65], [263, 413]],
  ["cards", "Cards", "home", [274, 451, 112, 36], [263, 468]],
  ["candy", "Candy", "grocery", [274, 489, 112, 33], [263, 507]],
  ["mens-north", "Men’s wear", "apparel", [406, 160, 105, 99], [458, 142]],
  ["mens-workwear", "Men’s workwear", "apparel", [406, 261, 105, 92], [458, 365]],
  ["socks", "Socks & hosiery", "apparel", [513, 160, 83, 56], [556, 142]],
  ["intimates", "Intimates", "apparel", [513, 217, 83, 39], [608, 273]],
  ["jewelry", "Jewelry", "beauty", [598, 160, 80, 97], [692, 208]],
  ["fitting", "Fitting rooms", "service", [518, 297, 51, 55], [541, 365]],
  ["accessories", "Accessories", "apparel", [570, 260, 109, 93], [692, 316]],
  ["photo", "1-hour photo", "service", [705, 160, 121, 65], [693, 200]],
  ["electronics", "Electronics", "electronics", [705, 227, 121, 126], [693, 260]],
  ["hardware", "Hardware & paint", "hardware", [829, 160, 116, 193], [956, 305]],
  ["car-care", "Car care", "automotive", [967, 160, 138, 114], [956, 222]],
  ["sporting-goods", "Sporting goods", "sports", [967, 276, 139, 128], [956, 343]],
  ["toys", "Toys", "toys", [967, 406, 139, 121], [1032, 546]],
  ["mens-south", "Men’s wear", "apparel", [405, 376, 105, 146], [459, 541]],
  ["walk-of-fame", "Walk of Fame", "service", [513, 375, 24, 147], [525, 455], { reference: "walkway" }],
  ["ladies", "Ladies wear", "apparel", [539, 376, 140, 146], [605, 541]],
  ["small-appliances", "Small appliances", "home", [704, 376, 78, 147], [744, 542]],
  ["housewares", "Housewares", "home", [784, 376, 95, 147], [831, 542]],
  ["seasonal", "Seasonal", "home", [881, 376, 64, 147], [914, 542]],
  ["registers", "Registers", "checkout", [251, 566, 418, 55], [548, 550]],
  ["radio-grill", "Radio grill", "service", [140, 557, 67, 126], [223, 625]],
  ["portrait", "Portrait studio", "service", [269, 635, 73, 86], [301, 630]],
  ["smart-styles", "Smart Styles", "service", [344, 620, 35, 102], [361, 629]],
  ["cooks", "Cooks Plus / Blank & Trual", "service", [380, 619, 52, 103], [404, 628]],
  ["customer-service", "Customer service", "service", [434, 619, 56, 103], [456, 630]],
  ["vision-center", "National Vision Center", "service", [493, 619, 68, 104], [530, 630]],
  ["restrooms-south", "Restrooms", "service", [563, 619, 82, 104], [596, 630]],
  ["health", "Health & beauty aids", "health", [693, 571, 171, 66], [828, 559]],
  ["cosmetics", "Cosmetics", "beauty", [867, 571, 126, 66], [929, 556]],
  ["pet-foods", "Pet foods", "pets", [995, 571, 111, 66], [1036, 554]],
  ["pharmacy", "Pharmacy", "health", [693, 641, 123, 45], [684, 660]],
  ["garden", "Garden center", "garden", [1111, 418, 161, 269], [1167, 551]],
  ["stockroom", "Stockroom", "stockroom", [32, -84, 160, 126], [142, -44], { inferred: true }],
];

export const DEPARTMENTS = departmentRows.map(([id, name, category, bounds, approach, details]) => ({
  id, name, category, rect: rectangle(bounds), approach: world(approach), ...details,
}));

const points = {
  dock: [141, 104],
  entranceWest: [237, 711],
  entranceEast: [669, 709],
  grocery: [222, 276],
  produce: [185, 493],
  electronics: [693, 260],
  hardware: [956, 305],
  health: [828, 559],
  garden: [1167, 551],
  stockroom: [142, -44],
  stockroomDoor: [137, 43],
  customer: [355, 548],
  associate: [1025, 551],
  checkout: [548, 550],
  hold: [635, 547],
  crossAisle: [239, 309],
};

export const WAYPOINTS = Object.fromEntries(
  Object.entries(points).map(([id, point]) => [id, world(point)]),
);

const fixtureRows = [
  ["cooler-dairy", "cooler", "fresh", [43, 60, 78, 15]],
  ["cooler-milk", "cooler", "fresh", [136, 60, 48, 15]],
  ["cooler-deli", "cooler", "fresh", [26, 141, 14, 218]],
  ["cooler-meat", "cooler", "fresh", [26, 369, 14, 111]],
  ["produce-a", "produce", "fresh", [80, 506, 40, 15]],
  ["produce-b", "produce", "fresh", [135, 508, 46, 15]],
  ["bakery-counter", "counter", "fresh", [58, 535, 45, 10]],
  ["layaway-counter", "counter", "service", [603, 23, 38, 15]],
  ["fitting-counter", "counter", "service", [528, 305, 29, 8]],
  ["portrait-counter", "counter", "service", [281, 658, 45, 12]],
  ["styles-counter", "counter", "service", [349, 658, 24, 11]],
  ["cooks-counter", "counter", "service", [389, 660, 34, 11]],
  ["customer-service-counter", "counter", "service", [443, 665, 39, 13]],
  ["vision-counter", "counter", "service", [509, 659, 44, 13]],
  ["grill-counter", "counter", "service", [149, 565, 49, 10]],
  ["pharmacy-counter", "counter", "health", [707, 661, 90, 11]],
  ["photo-counter", "counter", "service", [720, 178, 90, 13]],
  ["garden-a", "produce", "garden", [1175, 427, 64, 13]],
  ["garden-b", "produce", "garden", [1175, 463, 64, 13]],
  ["garden-c", "produce", "garden", [1175, 588, 64, 13]],
  ["garden-d", "produce", "garden", [1175, 626, 64, 13]],
  ["tire-a", "pallet", "automotive", [1162, 88, 16, 24]],
  ["tire-b", "pallet", "automotive", [1207, 88, 16, 24]],
  ["tire-c", "pallet", "automotive", [1162, 222, 16, 24]],
  ["tire-d", "pallet", "automotive", [1207, 222, 16, 24]],
  ["stock-rack-a", "rack", "stockroom", [46, -67, 52, 16]],
  ["stock-rack-b", "cooler", "stockroom", [46, -32, 52, 16]],
  ["stock-rack-c", "rack", "stockroom", [46, 4, 52, 16]],
  ["stock-pallet-a", "pallet", "stockroom", [164, -65, 14, 15]],
  ["stock-pallet-b", "pallet", "stockroom", [164, -40, 14, 15]],
  ["stock-pallet-c", "pallet", "stockroom", [164, -12, 14, 15]],
];

function departmentFixtures([id, , category, [x, y, width, depth]]) {
  if (["checkout", "service", "fresh", "garden", "stockroom"].includes(category) ||
      ["tire-lube", "pharmacy"].includes(id)) return [];
  const rows = depth < 57 ? 1 : depth < 136 ? 2 : 3;
  const cols = width < 108 ? 1 : 2;
  const kind = category === "apparel" ? "apparel" : ["electronics", "beauty"].includes(category) ? "island" : "rack";
  const widthPerFixture = (width - 26 - (cols - 1) * 21) / cols;
  return Array.from({ length: rows * cols }, (_, index) => {
    const row = Math.floor(index / cols);
    const col = index % cols;
    const axis = x + 13 + col * (widthPerFixture + 21);
    const section = y + depth * (row + 1) / (rows + 1);
    return [id + "-fixture-" + (index + 1), kind, category,
      [axis, section - 5, widthPerFixture, kind === "apparel" ? 14 : 10]];
  });
}

const checkoutFixtures = Array.from({ length: 9 }, (_, index) => [
  "checkout-" + (index + 1), "counter", "checkout", [268 + index * 42, 577, 23, 26],
]);

export const FIXTURES = [
  ...AISLES.map(aisle => ({
    id: aisle.id,
    kind: aisle.category === "frozen" ? "cooler" : aisle.name === "Floral" ? "produce" : "rack",
    category: aisle.category,
    rect: aisle.rect,
  })),
  ...[...fixtureRows, ...departmentRows.flatMap(departmentFixtures), ...checkoutFixtures]
    .map(([id, kind, category, bounds]) => ({ id, kind, category, rect: rectangle(bounds) })),
];
