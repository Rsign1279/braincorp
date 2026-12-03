import * as T from "three";

const cube = new T.BoxGeometry();
const cap = new T.CylinderGeometry(.5, .5, 1, 10);
const gable = new T.CylinderGeometry(.71, .71, .96, 4)
  .rotateY(Math.PI / 4)
  .rotateZ(Math.PI / 2);
const card = new T.PlaneGeometry();

export const MILK_PACKS = {
  milk: { title: "Whole milk", label: "Whole milk", color: "#bd2239", light: "#ffebe0" },
  "2-percent-milk": { title: "2% milk", label: "Reduced fat milk", color: "#1563b9", light: "#e6f5ff" },
  "skim-milk": { title: "Skim milk", label: "Fat free milk", color: "#8235a4", light: "#f1e9fb" },
};

const finishes = new Map();
const packageColors = ["#1b62a3", "#797043", "#a0632d", "#123d54", "#922d32", "#287a69", "#6a465f"];
const panel = new T.MeshStandardMaterial({ color: 0xf4f0e3, roughness: .76 });

function codeFor(text) {
  let value = 29;
  for (let i = 0; i < text.length; ++i) value = (Math.imul(value, 33) + text.charCodeAt(i)) >>> 0;
  return value;
}

function packagePrint(id, label) {
  if (finishes.has(id)) return finishes.get(id);
  const milk = MILK_PACKS[id];
  const code = codeFor(id);
  const color = milk?.color ?? packageColors[code % packageColors.length];
  const light = milk?.light ?? "#f6efdc";
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 320;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, 256, 320);
  ctx.fillStyle = color;
  ctx.fillRect(0, 139, 256, 181);
  ctx.fillRect(0, 0, 256, 14);
  ctx.fillStyle = milk ? "#092d62" : "#193448";
  ctx.font = "bold 20px Arial";
  ctx.fillText(milk ? "Great Value" : "MARKET SELECT", 17, 45, 220);
  ctx.fillStyle = color;
  ctx.font = "800 42px Arial";
  ctx.fillText(milk?.title ?? label, 17, 104, 221);
  ctx.fillStyle = "#142835";
  ctx.font = "bold 15px Arial";
  ctx.fillText(milk ? milk.label === milk.title ? "Vitamin D · Grade A" : milk.label : "SUPER CENTER", 18, 125, 218);
  const gloss = ctx.createLinearGradient(0, 139, 256, 320);
  gloss.addColorStop(0, "#ffffff00");
  gloss.addColorStop(.54, "#ffffff29");
  gloss.addColorStop(1, "#0e17222c");
  ctx.fillStyle = gloss;
  ctx.fillRect(0, 139, 256, 181);
  if (milk) {
    ctx.fillStyle = "#ffffffdb";
    ctx.beginPath();
    ctx.moveTo(0, 201);
    ctx.bezierCurveTo(57, 202, 91, 257, 154, 217);
    ctx.bezierCurveTo(176, 193, 211, 190, 256, 198);
    ctx.lineTo(256, 240);
    ctx.bezierCurveTo(211, 234, 191, 239, 150, 266);
    ctx.bezierCurveTo(91, 300, 50, 233, 0, 254);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.ellipse(128, 206, 72, 39, -.4, 0, Math.PI * 2);
    ctx.fillStyle = "#fffdf0bf";
    ctx.fill();
    ctx.fillStyle = color;
    ctx.font = "bold 16px Arial";
    ctx.textAlign = "center";
    ctx.fillText(label.toUpperCase(), 128, 211, 120);
    ctx.textAlign = "left";
  }
  ctx.fillStyle = "#fffdf1";
  ctx.font = "bold 12px Arial";
  ctx.fillText(milk ? "1 QT  /  946 mL" : "ITEM LABEL", 17, 291);
  ctx.fillStyle = "#f6f6ee";
  ctx.fillRect(173, 262, 65, 35);
  ctx.fillStyle = "#253444";
  for (let i = 0; i < 19; i++) ctx.fillRect(179 + i * 2.8, 267, i % 4 ? 1 : 2, 23);
  ctx.strokeStyle = "#13263343";
  ctx.strokeRect(3, 3, 250, 314);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  const materials = {
    panels: new T.MeshStandardMaterial({ color: light, roughness: .68 }),
    trim: new T.MeshStandardMaterial({ color, roughness: .54 }),
    print: new T.MeshStandardMaterial({ map: texture, roughness: .67, polygonOffset: true, polygonOffsetFactor: -1 }),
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
  const group = new T.Group();
  const [w, h, d] = milk ? [.233, .318, .176] : [.26, .292, .143];
  box(group, cube, color.panels, [w, h, d], [0, h / 2, 0]);
  for (const sign of [-1, 1]) {
    box(group, card, color.print, [w, h, 1], [0, h / 2, sign * (d / 2 + .001)], sign < 0 ? Math.PI : 0);
  }
  if (milk) {
    box(group, gable, panel, [w * .98, .079, d], [0, h + .028, 0]);
    box(group, cube, color.trim, [w * .94, .023, .025], [0, h + .074, 0]);
    box(group, cap, color.trim, [.071, .026, .071], [.051, h + .054, .039]);
  } else {
    box(group, cube, color.trim, [w * .88, .012, d * .88], [0, h + .005, 0]);
  }
  return group;
}

/** One draw call for the non-dairy shelf samples across all mapped departments. */
export function createShelfSampleBatch(entries, constrained) {
  const items = new Map(entries.map(({ itemId, label }) => [itemId, label]));
  const columns = 8, tileWidth = 128, tileHeight = 160;
  const rows = Math.ceil(items.size / columns);
  const atlas = document.createElement("canvas");
  atlas.width = columns * tileWidth;
  atlas.height = rows * tileHeight;
  const ctx = atlas.getContext("2d");
  const tiles = new Map();
  let tile = 0;
  for (const [itemId, label] of items) {
    const col = tile % columns, row = Math.floor(tile / columns);
    ctx.drawImage(packagePrint(itemId, label).print.map.image, col * tileWidth, row * tileHeight, tileWidth, tileHeight);
    tiles.set(itemId, [col, rows - 1 - row]);
    tile++;
  }

  const shape = new T.BoxGeometry(.26, .292, .143).translate(0, .146, 0);
  const { position: vertex, normal, uv } = shape.attributes;
  const points = [], normals = [], coordinates = [];
  const rotation = new T.Matrix4();
  const point = new T.Vector3();
  for (const { itemId, position, turn } of entries) {
    const [col, row] = tiles.get(itemId);
    rotation.makeRotationY(turn);
    for (let i = 0; i < vertex.count; i++) {
      points.push(...point.fromBufferAttribute(vertex, i).applyMatrix4(rotation).add(position));
      normals.push(...point.fromBufferAttribute(normal, i).transformDirection(rotation));
      const isFrontOrBack = i >= 16;
      const x = isFrontOrBack ? uv.getX(i) * .98 + .01 : .035;
      const y = isFrontOrBack ? uv.getY(i) * .98 + .01 : .87;
      coordinates.push((col + x) / columns, (row + y) / rows);
    }
  }

  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  geometry.setAttribute("normal", new T.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new T.Float32BufferAttribute(coordinates, 2));
  const source = shape.index.array;
  const indices = new Uint16Array(entries.length * source.length);
  shape.dispose();
  const index = new T.BufferAttribute(indices, 1).setUsage(T.DynamicDrawUsage);
  geometry.setIndex(index);
  const map = new T.CanvasTexture(atlas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const material = constrained ? new T.MeshLambertMaterial({ map }) : new T.MeshStandardMaterial({ map, roughness: .68 });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = "Tracked shelf samples";
  function show(vacancies, scenario) {
    let count = 0;
    for (const [i, { key, itemId }] of entries.entries()) {
      if (vacancies.has(key) || (scenario === "stock" && itemId === "rolled-oats")) continue;
      const offset = i * vertex.count;
      for (const value of source) indices[count++] = offset + value;
    }
    geometry.setDrawRange(0, count);
    index.needsUpdate = true;
  }
  show(new Set());
  return { mesh, show };
}
