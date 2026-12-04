import * as T from "three";

const cube = new T.BoxGeometry();
const cap = new T.CylinderGeometry(.5, .5, 1, 10);
const handle = new T.TorusGeometry(.5, .11, 8, 16);
const producePiece = new T.IcosahedronGeometry(.5, 1);
const gable = new T.BoxGeometry();
for (let i = 0; i < gable.attributes.position.count; i++) {
  if (gable.attributes.position.getY(i) > 0) gable.attributes.position.setZ(i, 0);
}
gable.computeVertexNormals();
const card = new T.PlaneGeometry();
const pouch = new T.BoxGeometry(1, 1, 1, 1, 2, 1);
for (let i = 0; i < pouch.attributes.position.count; i++) {
  const p = pouch.attributes.position;
  const y = p.getY(i);
  p.setXYZ(i, p.getX(i) * (y === 0 ? 1 : .91), y, p.getZ(i) * (y > 0 ? .13 : y < 0 ? .74 : 1));
}
pouch.computeVertexNormals();

function printedCylinder(top, bottom, height, depth) {
  const shape = new T.CylinderGeometry(top, bottom, height, 12);
  const { position, uv, normal } = shape.attributes;
  for (let i = 0; i < position.count; i++) {
    const radius = position.getY(i) > 0 ? top : bottom;
    const rear = normal.getZ(i) < -.0001 || (Math.abs(normal.getZ(i)) < .0001 && uv.getX(i) < .5);
    uv.setX(i, .5 + (rear ? -1 : 1) * position.getX(i) / (2 * radius));
  }
  return shape.scale(1, 1, depth).translate(0, height / 2, 0);
}

export const MILK_PACKS = {
  milk: { title: "Whole milk", label: "Whole milk", color: "#bd2239", light: "#ffebe0" },
  "2-percent-milk": { title: "2% milk", label: "Reduced fat milk", color: "#1563b9", light: "#e6f5ff" },
  "skim-milk": { title: "Skim milk", label: "Fat free milk", color: "#8235a4", light: "#f1e9fb" },
};

const finishes = new Map();
const packageColors = ["#1b62a3", "#797043", "#a0632d", "#123d54", "#922d32", "#287a69", "#6a465f"];
const panel = new T.MeshStandardMaterial({ color: 0xf4f0e3, roughness: .76 });
const clearPlastic = new T.MeshStandardMaterial({ color: 0xe7f4ed, roughness: .22, transparent: true, opacity: .27, depthWrite: false });
const tinplate = new T.MeshStandardMaterial({ color: 0xb6c4c3, roughness: .32, metalness: .47 });

// A small, deliberately opinionated package dictionary keeps the shelf readable at
// a glance.  Unknown SKUs fall back to a paper carton, so new tracked products still
// get a finished prop without another scene change.
function packageProfile(id, label = "") {
  const text = `${id} ${label}`.toLowerCase();
  if (id === "large-eggs") return { type: "egg-carton" };
  if (/ice[ -]cream|yogurt|sour cream|cottage cheese/.test(text)) return { type: "tub" };
  if (/milk|juice|water|\boil\b|washer|fluid|detergent|vinegar|soap|\bcola\b|soda/.test(text)) return { type: "jug" };
  if (/tomato sauce|marinara|crushed tomatoes|black beans|pinto beans|chickpeas/.test(text)) return { type: "tin" };
  if (/peas|granola|rice|mix|pet food|cat food|soil|lentils|almonds|cashews|flour|sugar|pretzels/.test(text)) return { type: "bag" };
  if (/bouquet|fresh|fillets|chops|breast|ground beef/.test(text)) return { type: "tray" };
  return { type: "box" };
}

function codeFor(text) {
  let value = 29;
  for (let i = 0; i < text.length; ++i) value = (Math.imul(value, 33) + text.charCodeAt(i)) >>> 0;
  return value;
}

const ranges = [
  [/milk|buttermilk|large-eggs/, "CLOVER DAIRY", "#285188", "#afcbd9", "pasture"],
  [/ice[ -]cream|sour[ -]cream|yogurt|cottage[ -]cheese|salted[ -]butter/, "MEADOW & CO.", "#79405c", "#efbf9e", "pasture"],
  [/sauce|tomato|pesto|beans|chickpeas|lentils/, "CASA ORTO", "#923528", "#e4b573", "harvest"],
  [/juice|water|\bcola\b|soda|vinegar|olive oil|canola oil|avocado oil/, "GROVE PRESS", "#176655", "#e9b955", "citrus"],
  [/pasta|spaghetti|penne|macaroni|noodles|wheat|oats?|rice|cereal|bran|flakes|bread|flour|granola|quinoa|couscous/, "FIELD MILL", "#604325", "#dfae58", "wheat"],
  [/chocolate|candy|gummy|fruit chews|crackers|pretzels|mix|almonds|cashews/, "GOOD COMPANY", "#723751", "#e79878", "burst"],
];
const fallbackRange = [null, "COMMON GOODS", "#2a4b63", "#87b4ac", "grid"];

function packageArt(id, label) {
  const milk = MILK_PACKS[id];
  const [, brand, rangeInk, accent, motif] = ranges.find(([pattern]) => pattern.test(`${id} ${label}`.toLowerCase())) ?? fallbackRange;
  const code = codeFor(id);
  const ink = milk?.color ?? (motif === "grid" ? packageColors[code % packageColors.length] : rangeInk);
  const paper = milk?.light ?? "#fff3d8";
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 320;
  const ctx = canvas.getContext("2d");
  const rect = (color, x, y, w, h) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  const ellipse = (color, x, y, w, h, angle = 0) => {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.ellipse(x, y, w, h, angle, 0, Math.PI * 2); ctx.fill();
  };
  rect(paper, 0, 0, 256, 320);
  rect(ink, 0, 0, 256, 44);
  ctx.fillStyle = paper;
  ctx.font = "bold 18px Arial";
  ctx.textAlign = "center";
  ctx.fillText(milk ? "Great Value" : brand, 128, 29);
  const title = (milk?.title ?? label ?? id).toUpperCase();
  const words = title.split(/\s+/);
  const split = words.reduce((best, _, i) => i && Math.abs(words.slice(0, i).join(" ").length - title.length / 2) <
    Math.abs(words.slice(0, best).join(" ").length - title.length / 2) ? i : best, 0);
  const lines = split && title.length > 9 ? [words.slice(0, split).join(" "), words.slice(split).join(" ")] : [title];
  ctx.fillStyle = ink;
  ctx.font = `900 ${lines.length === 1 ? 58 : 44}px Arial`;
  lines.forEach((line, i) => ctx.fillText(line, 128, lines.length === 1 ? 115 : 91 + i * 41, 231));
  rect(accent, 0, 148, 256, 142);
  ctx.save(); ctx.beginPath(); ctx.rect(0, 148, 256, 142); ctx.clip();
  if (motif === "pasture") {
    ellipse(paper, 188, 175, 22, 22);
    ellipse(ink, 20, 295, 186, 94, .12);
    ellipse(paper, 210, 305, 170, 88, -.25);
    for (let i = 0; i < 4; i++) ellipse(accent, 224 + i * 16, 313, 5, 107, .99);
  } else if (motif === "wheat") {
    for (let j = 0; j < 3; j++) {
      ctx.save(); ctx.translate(40 + j * 83, 299 - j % 2 * 15); ctx.rotate((j - 1) * .19);
      rect(ink, -2, -126, 4, 126);
      for (let k = 0; k < 4; k++) for (const side of [-1, 1]) ellipse(k % 2 ? ink : paper, side * 12, -39 - k * 23, 8, 21, side * .62);
      ctx.restore();
    }
  } else if (motif === "citrus" || motif === "harvest") {
    for (const [x,y,r] of [[42,232,48],[136,206,51],[224,252,48]]) {
      ellipse(ink, x, y, r, r);
      if (motif === "citrus") {
        for (let k = 0; k < 8; k++) {
          ctx.fillStyle = paper; ctx.beginPath(); ctx.moveTo(x,y);
          ctx.arc(x,y,r-6,k * Math.PI / 4 + .056,(k+1) * Math.PI / 4 - .056); ctx.fill();
        }
      } else {
        ellipse("#355e3b",x+10,y-r,17,6,-.43);
        ellipse(paper,x-r*.52,y-r*.32,4,10,.51);
      }
    }
  } else if (motif === "burst") {
    for (let k = 0; k < 16; k++) {
      ctx.save(); ctx.translate(128, 280); ctx.rotate(k * Math.PI / 8);
      ctx.fillStyle = ink; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-15,-190); ctx.lineTo(16,-190); ctx.fill(); ctx.restore();
    }
    ellipse(paper, 128, 280, 41, 41);
  } else {
    for (let i = -1; i < 4; i++) {
      ctx.strokeStyle = i % 2 ? ink : paper; ctx.lineWidth = 17;
      ctx.beginPath(); ctx.arc(128, 291, 45 + (i + 1) * 30, Math.PI, 2 * Math.PI); ctx.stroke();
    }
  }
  ctx.restore();
  rect(ink, 0, 283, 256, 37);
  ctx.textAlign = "left"; ctx.fillStyle = paper; ctx.font = "bold 12px Arial";
  ctx.fillText(milk ? "GRADE A   /   1 L" : brand, 12, 306, 154);
  rect(paper, 177, 290, 66, 21);
  for (let i = 0; i < 18; i++) rect(ink, 181 + i * 3.2, 292, 1 + ((code >>> i) & 1), 17);
  return { canvas, ink, paper };
}

function packagePrint(id, label) {
  if (finishes.has(id)) return finishes.get(id);
  const { canvas, ink: color, paper: light } = packageArt(id, label);
  const profile = packageProfile(id, label);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  const materials = {
    panels: new T.MeshStandardMaterial({ color: light, roughness: profile.type === "jug" ? .44 : .68 }),
    trim: new T.MeshStandardMaterial({ color, roughness: .54 }),
    print: new T.MeshStandardMaterial({ map: texture, roughness: profile.type === "bag" ? .42 : profile.type === "tin" ? .36 : .71, polygonOffset: true, polygonOffsetFactor: -1 }),
  };
  finishes.set(id, materials);
  return materials;
}

function box(group, geometry, material, extent, position, turn = 0) {
  const mesh = new T.Mesh(geometry, material);
  mesh.scale.fromArray(extent);
  mesh.position.fromArray(position);
  mesh.rotation.y = turn;
  group.add(mesh);
}

/** Full-size shelf prop. Cart and floor views can uniformly scale a clone. */
export function createProductSample(id, label = "Sample") {
  const color = packagePrint(id, label);
  const milk = Boolean(MILK_PACKS[id]);
  const profile = packageProfile(id, label);
  const group = new T.Group();
  if (["tin", "bag", "tub", "egg-carton"].includes(profile.type)) {
    for (const [geometry, ink] of modelParts[profile.type]) {
      group.add(new T.Mesh(geometry, ink === "label" ? color.print : ink === "metal" ? tinplate : color.trim));
    }
    return group;
  }
  const [w, h, d] = milk ? [.233, .318, .176] : profile.type === "jug" ? [.255, .315, .19] : profile.type === "tray" ? [.28, .19, .21] : [.26, .292, .143];
  box(group, cube, color.panels, [w, h, d], [0, h / 2, 0]);
  for (const sign of [-1, 1]) {
    box(group, card, color.print, [w, h, 1], [0, h / 2, sign * (d / 2 + .001)], sign < 0 ? Math.PI : 0);
  }
  if (milk) {
    box(group, gable, panel, [w * .98, .079, d], [0, h + .028, 0]);
    box(group, cube, color.trim, [w * .94, .023, .025], [0, h + .074, 0]);
    box(group, cap, color.trim, [.071, .026, .071], [.051, h + .054, .039]);
  } else if (profile.type === "jug") {
    // Molded shoulder, neck, cap and a proper offset handle.  The handle is
    // intentionally dark and open so it silhouettes against the cooler back.
    box(group, cube, color.trim, [w * .78, .045, d * .82], [0, h + .014, 0]);
    box(group, cap, color.trim, [.058, .05, .058], [.045, h + .045, 0]);
    box(group, handle, color.trim, [.12, .16, .12], [.112, h * .62, 0], Math.PI / 2);
  } else if (profile.type === "tray") {
    box(group, cube, clearPlastic, [w * .92, .025, d * .88], [0, h + .015, 0]);
    for (let i = -1; i <= 1; i++) box(group, producePiece, color.trim, [.075, .075, .075], [i * .082, h + .054, 0]);
  } else {
    box(group, cube, color.trim, [w * .88, .012, d * .88], [0, h + .005, 0]);
    // A shallow blister/case insert gives electronics, health and toys a distinct
    // silhouette while retaining the same shelf footprint.
    if (/battery|pads|cream|roller|balls|puzzle|bin/.test(`${id} ${label}`.toLowerCase())) {
      box(group, cube, clearPlastic, [w * .76, h * .38, d * .08], [0, h * .58, d / 2 + .006]);
    }
  }
  return group;
}

export function createContainerSample(id, label) {
  const group = new T.Group();
  const finish = packagePrint(`container-${id}`, label);
  const shell = new T.MeshStandardMaterial({ color: 0x35536b, roughness: .74 });
  const rim = new T.MeshStandardMaterial({ color: 0x758b9b, roughness: .64 });
  box(group, cube, shell, [.37, .025, .27], [0, .013, 0]);
  for (const direction of [-1, 1]) {
    box(group, cube, shell, [.37, .16, .019], [0, .085, direction * .127]);
    box(group, cube, shell, [.019, .16, .257], [direction * .176, .085, 0]);
    box(group, cube, rim, [.384, .027, .027], [0, .165, direction * .132]);
    box(group, cube, rim, [.027, .027, .28], [direction * .183, .165, 0]);
    box(group, card, finish.print, [.10, .13, 1], [0, .088, direction * .138], direction < 0 ? Math.PI : 0);
  }
  return group;
}

const modelParts = {
  package: [
    [new T.BoxGeometry(.26, .292, .143).translate(0, .146, 0), "label"],
  ],
  jug: [
    [new T.BoxGeometry(.207, .275, .175).translate(0, .1375, 0), "label"],
    [new T.BoxGeometry(.167, .045, .14).translate(0, .2875, 0), "white"],
    [new T.CylinderGeometry(.034, .032, .035, 6).translate(.043, .327, 0), "default"],
  ],
  carton: [
    [new T.BoxGeometry(.218, .27, .167).translate(0, .135, 0), "label"],
    [gable.clone().scale(.218, .066, .167).translate(0, .279, 0), "white"],
    [new T.BoxGeometry(.213, .023, .017).translate(0, .318, 0), "default"],
  ],
  "egg-carton": [
    [new T.BoxGeometry(.25, .06, .155).translate(0, .03, 0), "white"],
    [new T.BoxGeometry(.255, .072, .157).translate(0, .093, 0), "label"],
  ],
  tin: [
    [printedCylinder(.102, .102, .237, 1), "label"],
    [new T.CylinderGeometry(.106, .106, .012, 12).translate(0, .237, 0), "metal"],
  ],
  bag: [
    [pouch.clone().scale(.254, .277, .154).translate(0, .1385, 0), "label"],
    [new T.BoxGeometry(.236, .013, .023).translate(0, .281, 0), "default"],
  ],
  tub: [
    [printedCylinder(.134, .108, .18, .84), "label"],
    [new T.CylinderGeometry(.141, .141, .027, 12).scale(1, 1, .84).translate(0, .19, 0), "default"],
  ],
  produce: [
    [new T.IcosahedronGeometry(.089, 0).scale(1.03, 1, .91).translate(0, .084, 0), "produce"],
  ],
  fish: [
    [new T.IcosahedronGeometry(.1, 0).scale(.63, .3, 1.19).translate(0, .031, 0), "produce"],
  ],
  plant: [
    [new T.CylinderGeometry(.17, .13, .23, 7).translate(0, .115, 0), "pot"],
    [new T.IcosahedronGeometry(.22, 0).scale(.75, 1, .73).translate(.045, .362, 0), "leaf"],
    [new T.IcosahedronGeometry(.19, 0).scale(.8, 1, .79).translate(-.078, .318, -.023), "leaf"],
  ],
  bouquet: [
    [new T.CylinderGeometry(.102, .063, .23, 6).translate(0, .115, 0), "leaf"],
    [new T.IcosahedronGeometry(.119, 0).translate(.052, .24, 0), "produce"],
    [new T.IcosahedronGeometry(.11, 0).translate(-.053, .29, -.02), "produce"],
  ],
  apparel: [
    [new T.BoxGeometry(.123, .58, .48).translate(0, -.29, 0), "default"],
    [new T.BoxGeometry(.08, .2, .61).translate(0, -.13, 0), "default"],
  ],
  shoes: [
    [new T.BoxGeometry(.123, .18, .42).translate(0, -.46, 0), "default"],
    [new T.BoxGeometry(.127, .032, .425).translate(0, -.554, 0), "white"],
  ],
  tire: [
    [new T.TorusGeometry(.34, .112, 6, 11).rotateX(-Math.PI / 2), "rubber"],
  ],
};

function produceInk(id) {
  if (/banana|sunflower/.test(id)) return "#e7c64b";
  if (/orange|carrot|marigold/.test(id)) return "#d78233";
  if (/apple|pepper|roses/.test(id)) return "#ae4942";
  if (/grape|broccoli/.test(id)) return "#608343";
  if (/salmon|tilapia|shrimp/.test(id)) return "#c38577";
  if (/potato|soil/.test(id)) return "#947152";
  if (/lilies/.test(id)) return "#eee7d3";
  return "#757f8e";
}

/** One indexed draw call for the catalog's shelf slots. */
export function createShelfSampleBatch(entries, constrained) {
  const items = new Map(entries.map(({ itemId, label }) => [itemId, label]));
  const columns = 16, tileWidth = 120, tileHeight = 140;
  const rows = Math.ceil(items.size / columns);
  const atlas = document.createElement("canvas");
  atlas.width = columns * tileWidth;
  atlas.height = rows * tileHeight;
  const ctx = atlas.getContext("2d");
  const tiles = new Map();
  let tile = 0;
  for (const [itemId, label] of items) {
    const col = tile % columns, row = Math.floor(tile / columns);
    const { canvas, ink, paper } = packageArt(itemId, label);
    ctx.drawImage(canvas, col * tileWidth, row * tileHeight, tileWidth, tileHeight - 10);
    const colors = [paper, ink, produceInk(itemId), "#a57554", "#638352", "#303536", "#abb8b3"];
    for (const [i, ink] of colors.entries()) {
      ctx.fillStyle = ink;
      ctx.fillRect(col * tileWidth + i * 12, (row + 1) * tileHeight - 10, 12, 10);
    }
    tiles.set(itemId, [col, rows - 1 - row]);
    tile++;
  }

  const swatch = { white: 0, default: 1, produce: 2, pot: 3, leaf: 4, rubber: 5, metal: 6 };
  for (const entry of entries) {
    const profile = MILK_PACKS[entry.itemId] ? "carton" : packageProfile(entry.itemId, entry.label).type;
    entry.model = modelParts[entry.appearance === "package" ? profile : entry.appearance] ?? modelParts.package;
  }
  const vertexCount = entries.reduce((sum, entry) => sum + entry.model.reduce((n, [shape]) => n + shape.attributes.position.count, 0), 0);
  const indexCount = entries.reduce((sum, entry) => sum + entry.model.reduce((n, [shape]) => n + (shape.index?.count ?? shape.attributes.position.count), 0), 0);
  const points = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const coordinates = new Float32Array(vertexCount * 2);
  const indices = vertexCount > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
  const sourceIndices = new indices.constructor(indexCount);
  const transform = new T.Matrix4();
  const normalTransform = new T.Matrix3();
  const quaternion = new T.Quaternion();
  const axis = new T.Vector3(0, 1, 0);
  const scale = new T.Vector3();
  const point = new T.Vector3();
  let vertexOffset = 0, indexOffset = 0;
  for (const entry of entries) {
    const [col, row] = tiles.get(entry.itemId);
    quaternion.setFromAxisAngle(axis, entry.turn);
    scale.fromArray(entry.scale ?? [1, 1, 1]);
    transform.compose(entry.position, quaternion, scale);
    normalTransform.getNormalMatrix(transform);
    entry.indexStart = indexOffset;
    for (const [shape, ink] of entry.model) {
      const { position: vertex, normal, uv } = shape.attributes;
      for (let i = 0; i < vertex.count; i++) {
        point.fromBufferAttribute(vertex, i).applyMatrix4(transform).toArray(points, (vertexOffset + i) * 3);
        point.fromBufferAttribute(normal, i).applyNormalMatrix(normalTransform).toArray(normals, (vertexOffset + i) * 3);
        const faceInk = ink !== "label" ? ink : Math.abs(normal.getY(i)) > .8 ? "default" : null;
        const flat = faceInk !== null;
        const x = flat ? (swatch[faceInk] * 12 + 6) / tileWidth : uv.getX(i) * .96 + .02;
        const y = flat ? 5 / tileHeight : uv.getY(i) * .9 + .086;
        coordinates[(vertexOffset + i) * 2] = (col + x) / columns;
        coordinates[(vertexOffset + i) * 2 + 1] = (row + y) / rows;
      }
      const count = shape.index?.count ?? vertex.count;
      for (let i = 0; i < count; i++) sourceIndices[indexOffset++] = vertexOffset + (shape.index?.array[i] ?? i);
      vertexOffset += vertex.count;
    }
    entry.indexEnd = indexOffset;
  }

  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  geometry.setAttribute("normal", new T.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new T.Float32BufferAttribute(coordinates, 2));
  const index = new T.BufferAttribute(indices, 1).setUsage(T.DynamicDrawUsage);
  geometry.setIndex(index);
  const map = new T.CanvasTexture(atlas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const material = constrained ? new T.MeshLambertMaterial({ map }) : new T.MeshStandardMaterial({ map, roughness: .68 });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = "Store catalog merchandise";
  function show(vacancies) {
    let count = 0;
    for (const { key, indexStart, indexEnd } of entries) {
      if (vacancies.has(key)) continue;
      indices.set(sourceIndices.subarray(indexStart, indexEnd), count);
      count += indexEnd - indexStart;
    }
    geometry.setDrawRange(0, count);
    index.needsUpdate = true;
  }
  show(new Set(entries.filter(entry => !entry.initiallyOccupied).map(entry => entry.key)));
  return { mesh, show };
}
