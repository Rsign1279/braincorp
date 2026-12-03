import * as T from "three";
import { AISLES, DEPARTMENTS, FIXTURES, FLOOR, WALLS } from "./layout.js";
import { STORE_COMMAND_ITEMS } from "./mission.js";
import { createProductSample, createShelfSampleBatch, MILK_PACKS } from "./scene-products.js";

const cube = new T.BoxGeometry();
const fruit = new T.IcosahedronGeometry(.5, 1);
const cylinder = new T.CylinderGeometry(.5, .5, 1, 9);
const pot = new T.CylinderGeometry(.52, .36, 1, 9);
const leaf = new T.IcosahedronGeometry(.5, 0);
const cartonTop = new T.CylinderGeometry(.71, .71, .96, 4)
  .rotateY(Math.PI / 4)
  .rotateZ(Math.PI / 2);
const tire = new T.TorusGeometry(.39, .105, 7, 14).rotateX(-Math.PI / 2);
const axis = new T.Vector3(0, 1, 0);
const palette = {
  grocery: 0x0c73c8, fresh: 0x31884f, frozen: 0x096ba9, beverage: 0x2874af,
  apparel: 0x655484, home: 0x8a6b50, electronics: 0x0959a1, hardware: 0x906445,
  automotive: 0x475b77, sports: 0x458159, toys: 0xbc6547, health: 0x328586,
  beauty: 0x975673, pets: 0x9e7534, garden: 0x307344, service: 0x0663aa,
  checkout: 0x0071ce, stockroom: 0xa28e49,
};
const material = (color, roughness = .8, metalness = 0) => new T.MeshStandardMaterial({ color, roughness, metalness });
const body = material(0xc2cbd0, .57, .17);
const dark = material(0x32414e, .7, .28);
const wire = material(0x8193a0, .46, .37);
const trim = material(0xf0f2ef, .51, .13);
const tag = material(0xfff1b4, .83);
const ambientRackShadow = new T.MeshBasicMaterial({
  color: 0x132021, transparent: true, opacity: .16, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
});
const rubber = material(0x242a2c, .98);
const wood = material(0xaa7b50, .78);
const stock = material(0xba986a, .83);
const paper = material(0xd2b479, .64);
const glass = material(0x89b0c3, .30, .23);
const coldCaseBack = material(0xa1a4a5, .45, .46);
const coldCaseFascia = material(0x12613d, .29, .29);
const coldCaseLight = new T.MeshBasicMaterial({ color: 0xfff9ea });
const goalLum = new T.MeshBasicMaterial({ color: 0xe9f9ed });

const colorMaterials = new Map();
const floorMaterials = new Map();

function paintedFloor(color) {
  if (!floorMaterials.has(color)) {
    floorMaterials.set(color, material(color, .78));
    Object.assign(floorMaterials.get(color), {
      transparent: true, opacity: .16, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
    });
  }
  return floorMaterials.get(color);
}
function colorMaterial(color) {
  if (!colorMaterials.has(color)) colorMaterials.set(color, material(color));
  return colorMaterials.get(color);
}

export function canvasTexture(width, height, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d"));
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

// Shared back-panel finish; the small texture keeps the many shelf bays cheap
// while the repeated dimples read as perforated steel at store scale.
let steelBackTexture;
let steelBack;
let brushedSteel;
let coolerFrame;
function ensureFixtureMaterials() {
  if (steelBack) return;
  steelBackTexture = canvasTexture(192, 192, ctx => {
  ctx.fillStyle = "#53616a";
  ctx.fillRect(0, 0, 192, 192);
  ctx.fillStyle = "#ffffff16";
  for (let y = 8; y < 192; y += 16) for (let x = 8; x < 192; x += 16) {
    ctx.beginPath(); ctx.arc(x, y, 2.25, 0, Math.PI * 2); ctx.fill();
  }
  ctx.strokeStyle = "#1c2a3228";
  ctx.lineWidth = 2;
  for (let x = 0; x < 192; x += 32) ctx.strokeRect(x + .5, .5, 31, 191);
  });
  steelBackTexture.wrapS = steelBackTexture.wrapT = T.RepeatWrapping;
  steelBackTexture.repeat.set(3, 2);
  steelBack = new T.MeshStandardMaterial({ map: steelBackTexture, color: 0x8b969b, roughness: .61, metalness: .42 });
  brushedSteel = material(0xaab5b9, .38, .66);
  coolerFrame = material(0xdce5e6, .28, .45);
}

export function staticBatches(scene, constrained = false) {
  const batches = new Map();
  const location = new T.Vector3();
  const scale = new T.Vector3();
  const rotation = new T.Quaternion();
  return {
    part(surface, w, h, d, x, y, z, a = 0, shape = cube) {
      if (!batches.has(surface)) batches.set(surface, new Map());
      const items = batches.get(surface);
      if (!items.has(shape)) items.set(shape, []);
      location.set(x, y, z);
      scale.set(w, h, d);
      rotation.setFromAxisAngle(axis, a);
      items.get(shape).push(new T.Matrix4().compose(location, rotation, scale));
    },
    flush() {
      for (const [surface, shapes] of batches) {
        const finish = constrained && surface.isMeshStandardMaterial ? new T.MeshLambertMaterial({
          color: surface.color, map: surface.map, transparent: surface.transparent, opacity: surface.opacity,
        }) : surface;
        for (const [shape, poses] of shapes) {
          const mesh = new T.InstancedMesh(shape, finish, poses.length);
          for (let i = 0; i < poses.length; i++) mesh.setMatrixAt(i, poses[i]);
          mesh.computeBoundingSphere();
          mesh.castShadow = [dark, body, wire, stock, wood].includes(surface);
          mesh.receiveShadow = surface !== goalLum;
          scene.add(mesh);
        }
      }
      batches.clear();
    },
  };
}

function outlinePolygon(points) {
  const shape = new T.Shape();
  for (const [i, [x, z]] of points.entries()) {
    if (i) shape.lineTo(x, -z);
    else shape.moveTo(x, -z);
  }
  shape.closePath();
  return shape;
}

function addFloor(scene, points, map, color) {
  if (!points?.length) return;
  const shape = outlinePolygon(points);
  const floor = new T.ShapeGeometry(shape);
  const uv = floor.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 1.82, uv.getY(i) / 1.82);
  floor.rotateX(-Math.PI / 2);
  const surface = new T.Mesh(floor, new T.MeshStandardMaterial({ map, color, roughness: .58, metalness: .075 }));
  surface.receiveShadow = true;
  scene.add(surface);
  const slabShape = new T.ExtrudeGeometry(shape, { depth: .316, bevelEnabled: false });
  slabShape.rotateX(-Math.PI / 2);
  const plinth = new T.Mesh(slabShape, material(0x324655, .87));
  plinth.position.y = -.38;
  plinth.receiveShadow = plinth.castShadow = true;
  scene.add(plinth);
}

function floors(scene, batch) {
  const map = canvasTexture(512, 512, ctx => {
    ctx.fillStyle = "#d4d1c7";
    ctx.fillRect(0, 0, 512, 512);
    let seed = 19;
    for (let i = 0; i < 44; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const x = (seed >>> 6) % 512, y = (seed >>> 18) % 512, radius = 18 + seed % 78;
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
      gradient.addColorStop(0, i % 3 ? "#6e69630d" : "#ffffff28");
      gradient.addColorStop(1, "#8c827a00");
      ctx.fillStyle = gradient;
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }
    for (let i = 0; i < 12800; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      ctx.fillStyle = i % 3 ? "#594e4327" : "#ffffff3b";
      ctx.fillRect((seed >>> 6) % 512, (seed >>> 18) % 512, (seed % 3) + 1, 1);
    }
    ctx.strokeStyle = "#655f5529";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(.75, .75, 510.5, 510.5);
    ctx.strokeStyle = "#fbf9f56b";
    ctx.strokeRect(2.5, 2.5, 507, 507);
  });
  map.wrapS = map.wrapT = T.RepeatWrapping;
  addFloor(scene, FLOOR.outline, map, 0xffffff);
  addFloor(scene, FLOOR.stockroom, map, 0xd0ccb9);
  for (const { a, b } of WALLS) {
    const x = (a[0] + b[0]) / 2;
    const z = (a[1] + b[1]) / 2;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const angle = -Math.atan2(b[1] - a[1], b[0] - a[0]);
    batch.part(trim, length + .015, .74, .26, x, .37, z, angle);
    batch.part(colorMaterial(palette.checkout), length + .03, .098, .33, x, .75, z, angle);
    batch.part(dark, length + .015, .106, .29, x, .068, z, angle);
    const n = Math.floor(length / 7);
    for (let i = 1; i <= n; i++) {
      const p = i / (n + 1);
      batch.part(body, .3, 1.84, .32, T.MathUtils.lerp(a[0], b[0], p), .92, T.MathUtils.lerp(a[1], b[1], p), angle);
    }
  }
}

const cartonLabels = [
  ["HARVEST", "rolled oats", "#778952", "#ffefbc"],
  ["FIELD", "organic grain", "#d3a35c", "#332d2d"],
  ["WILLOW", "wholegrain", "#53716b", "#f7f3de"],
  ["MILL", "daily cereal", "#c77663", "#fff1d2"],
  ["ORCHARD", "fruit & nut", "#ae8668", "#ffeed9"],
  ["PANTRY", "brown rice", "#7588ab", "#f3edd3"],
  ["COAST", "sea salt", "#6b9a9e", "#effdf5"],
  ["GROVE", "olive oil", "#a27eab", "#fff5e4"],
  ["ATELIER", "home goods", "#818675", "#fff6db"],
  ["RADIUS", "cable kit", "#4c6c88", "#e2f1fa"],
  ["RIDGE", "hand tools", "#c88c52", "#342b2b"],
  ["NEST", "cotton blend", "#9f6e76", "#fff2eb"],
  ["VITAL", "daily care", "#7cb4ab", "#193d41"],
  ["BLOSSOM", "skin care", "#bf8790", "#ffefde"],
  ["FETCH", "pet food", "#c29a64", "#272d2c"],
  ["PLAY", "building set", "#ad6774", "#ffffd5"],
];

function productStyles() {
  const map = canvasTexture(512, 512, ctx => {
    cartonLabels.forEach(([title, detail, bg, ink], i) => {
      const x = (i % 4) * 128;
      const y = Math.floor(i / 4) * 128;
      ctx.fillStyle = bg;
      ctx.fillRect(x, y, 128, 128);
      ctx.fillStyle = "#00000028";
      ctx.fillRect(x, y, 128, 9);
      ctx.fillRect(x, y + 114, 128, 14);
      ctx.fillStyle = ink;
      ctx.font = "900 20px sans-serif";
      ctx.fillText(title, x + 11, y + 34, 106);
      ctx.font = "bold 10px monospace";
      ctx.fillText(detail.toUpperCase(), x + 11, y + 50, 106);
      ctx.beginPath();
      ctx.ellipse(x + 64, y + 79, 33, 18, -.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = bg;
      for (let k = 0; k < 13; k++) {
        ctx.beginPath();
        ctx.ellipse(x + 41 + (k * 21) % 52, y + 73 + (k * 11) % 16, 4, 2, k, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = ink;
      for (let k = 0; k < 13; k++) ctx.fillRect(x + 88 + k * 2, y + 102, k % 3 ? 1 : 1.5, 7);
    });
  });
  const surface = new T.MeshStandardMaterial({ map, roughness: .76 });
  return cartonLabels.map((_, tile) => {
    const model = new T.BoxGeometry();
    const uv = model.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i);
      const v = uv.getY(i);
      const face = Math.floor(i / 4);
      const offset = face >= 4 ? u * .96 + .02 : u * .09 + .03;
      uv.setXY(i, (tile % 4 + offset) / 4, (3 - Math.floor(tile / 4) + .015 + v * .97) / 4);
    }
    model.clearGroups();
    return { model, surface };
  });
}

const names = {
  "aisle-01": "Fish counter", "aisle-02": "Floral", "aisle-03": "Frozen",
  "aisle-04": "Dry pantry", "aisle-05": "Breakfast", "aisle-06": "Snacks",
  "aisle-07": "Dry goods", "aisle-08": "Staples", "aisle-09": "Baking",
  "aisle-10": "Canned foods", "aisle-11": "Shelf-stable", "aisle-12": "Rice & grains",
  "aisle-13": "Beverages", "aisle-14": "Chilled foods",
};

function signage(scene) {
  const signs = [];
  return {
    add(title, detail, w, h, x, y, z, color, turn = 0, flat = false) {
      signs.push({ title, detail, w, h, x, y, z, color, turn, flat });
    },
    flush() {
      if (!signs.length) return;
      const capacity = 8;
      const rows = Math.ceil(signs.length / capacity);
      const tw = 256, th = 96;
      const texture = canvasTexture(capacity * tw, rows * th, ctx => {
        for (const [i, sign] of signs.entries()) {
          const x = i % capacity * tw;
          const y = Math.floor(i / capacity) * th;
          const bg = new T.Color(sign.color);
          ctx.fillStyle = bg.getStyle();
          ctx.fillRect(x, y, tw, th);
          ctx.fillStyle = "#15222160";
          ctx.fillRect(x + 2, y + 2, tw - 4, th - 4);
          ctx.fillStyle = "#f0fbef";
          ctx.font = (sign.title.length > 17 ? "bold 26px" : "900 35px") + " sans-serif";
          ctx.fillText(sign.title, x + 12, y + (sign.detail ? 49 : 60), tw - 24);
          if (sign.detail) {
            ctx.font = "600 16px monospace";
            ctx.fillStyle = "#eff8da";
            ctx.fillText(sign.detail.toUpperCase(), x + 12, y + 74, tw - 24);
          }
          ctx.fillStyle = "#d0f5cc9c";
          ctx.fillRect(x + 9, y + 9, tw - 18, 2);
        }
      });
      const pos = [], uv = [];
      const quat = new T.Quaternion(), vector = new T.Vector3(), center = new T.Vector3();
      const frame = new T.Euler();
      for (const [i, { w, h, x, y, z, turn, flat }] of signs.entries()) {
        quat.setFromEuler(frame.set(flat ? -Math.PI / 2 : 0, turn, 0, "YXZ"));
        center.set(x, y, z);
        for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
          vector.set((u - .5) * w, (v - .5) * h, 0).applyQuaternion(quat).add(center);
          pos.push(vector.x, vector.y, vector.z);
          uv.push((i % capacity + .008 + .984 * u) / capacity, (rows - 1 - Math.floor(i / capacity) + .01 + .98 * v) / rows);
        }
      }
      const geo = new T.BufferGeometry();
      geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
      geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
      const material = new T.MeshBasicMaterial({ map: texture });
      scene.add(new T.Mesh(geo, material));
    },
  };
}

function localRect(rect) {
  const [x, z, w, d] = rect;
  const turn = w >= d ? 0 : Math.PI / 2;
  const cx = x + w / 2, cz = z + d / 2;
  return {
    x: cx, z: cz, width: Math.max(w, d), depth: Math.min(w, d), turn,
    position(u, v) {
      return turn ? [cx + v, cz - u] : [cx + u, cz + v];
    },
  };
}

function stockedRack(batch, styles, fixture, i, addFacing, signs, tracked) {
  const { width: w, depth: d, turn, position } = localRect(fixture.rect);
  const bays = Math.max(1, Math.floor(w / 1.55));
  const tint = colorMaterial(palette[fixture.category] ?? palette.grocery);
  const cooler = fixture.kind === "cooler";
  const custom = { home: 8, electronics: 9, hardware: 10, apparel: 11, health: 12, beauty: 13, pets: 14, toys: 15 };
  const special = custom[fixture.category];
  const tower = cooler ? 2.28 : 1.97;
  const milkIds = Object.keys(MILK_PACKS);
  const part = (mat, a, b, c, x, y, z, shape) => {
    const p = position(x, z);
    batch.part(mat, a, b, c, p[0], y, p[1], turn, shape);
  };
  part(dark, w, .12, d * .96, 0, .06, 0);
  part(cooler ? coldCaseBack : steelBack, w, tower - .17, .06, 0, tower / 2, 0);
  // Heavy top fascia, toe-kick and bay uprights are characteristic of a
  // polished big-box gondola and also give the rack a convincing silhouette.
  part(cooler ? coolerFrame : brushedSteel, w, .13, d * .98, 0, tower - .08, 0);
  if (cooler) for (const side of [-1, 1]) {
    part(coldCaseFascia, w, .14, .067, 0, tower - .042, side * d * .48);
    part(coldCaseLight, w - .16, .021, .028, 0, tower - .143, side * d * .438);
  }
  part(dark, w, .105, d * .96, 0, .115, 0);
  for (let j = 0; j <= bays; j++) {
    const u = (j / bays - .5) * (w - .12);
    for (const side of [-1, 1]) {
      part(cooler ? wire : dark, .06, tower, .064, u, tower / 2, side * d * .43);
    }
    if (j === bays) break;
    const space = w / bays;
    for (let h = 0; h < 4; h++) {
      const y = .19 + h * ((tower - .46) / 4);
      part(body, space - .035, .043, d * .88, u + space / 2, y, 0);
      for (const side of [-1, 1]) {
        part(cooler ? glass : trim, space - .026, .043, .061, u + space / 2, y - .013, side * d * .46);
        part(cooler ? coolerFrame : brushedSteel, space - .045, .035, .035, u + space / 2, y + .016, side * (d * .465));
        part(tag, .122, .026, .011, u + space * .72, y - .014, side * (d * .46 + .041));
        for (let c = 0; c < 3; c++) {
          const column = u + space * (.19 + c * .3);
          const face = side * d * .24;
          const maxWidth = Math.min(space * .268, .37);
          const featuredMilk = fixture.id === "cooler-milk" && milkIds[j];
          const featured = j === Math.floor(bays / 2) ? tracked : null;
          if ((featuredMilk || featured) && h === 2 && side === 1 && c < 2) {
            const [x, z] = position(column, face + d * .05);
            const itemId = featuredMilk || featured.id;
            addFacing(itemId, c + 1, x, y + .026, z, turn);
            if (!c) {
              const [tagX, tagZ] = position(u + space * .31, d * .46 + .044);
              signs.add(featuredMilk ? MILK_PACKS[itemId].title : featured.label, "", featuredMilk ? .55 : .68, .115,
                tagX, y - .012, tagZ, featuredMilk ? palette.frozen : palette.grocery, turn);
            }
            continue;
          }
          if ((c + 5 * j + h * 3 + 2 * i + (side === 1 ? 7 : 1)) % 17 === 0) continue;
          const pattern = j + 2 * h + i + c + side;
          if (cooler && fixture.id !== "aisle-03") {
            const pack = colorMaterial(pattern % 3 ? 0xf4f0e6 : 0xe2e9eb);
            const label = colorMaterial([0x2985bf, 0x4b945e, 0xa45e9e, 0xcd574c][(4 + pattern % 4) % 4]);
            const bottleWidth = maxWidth * .69;
            const cartonDepth = Math.min(.25, d * .27);
            if ((pattern + 20) % 7 === 0) {
              part(label, bottleWidth * 1.1, .075, cartonDepth, column, y + .077, face, cylinder);
              part(pack, bottleWidth * 1.09, .016, cartonDepth, column, y + .123, face, cylinder);
              continue;
            }
            part(pack, bottleWidth, .275, cartonDepth, column, y + .169, face);
            part(pack, bottleWidth * .97, .084, cartonDepth, column, y + .314, face, cartonTop);
            part(label, bottleWidth * .25, .036, .084, column, y + .372, face);
            part(label, bottleWidth * .88, .106, .015, column, y + .172, face + side * (cartonDepth * .5 + .008));
            continue;
          }
          if (fixture.category === "beverage") {
            const ink = colorMaterial([0x436b66, 0x877154, 0x476584, 0x836052][(4 + pattern % 4) % 4]);
            const sleeve = colorMaterial(pattern % 2 ? 0xe1ba7f : 0xb8d4ca);
            const bottle = Math.min(.16, maxWidth * .67);
            part(ink, bottle, .235, bottle, column, y + .147, face, cylinder);
            part(sleeve, bottle + .003, .093, bottle + .003, column, y + .166, face, cylinder);
            part(ink, bottle * .59, .084, bottle * .59, column, y + .292, face, cylinder);
            part(rubber, bottle * .61, .038, bottle * .61, column, y + .344, face, cylinder);
            continue;
          }
          const pick = special != null && pattern % 5 !== 0 ? special : (8 + pattern % 8) % 8;
          const { model, surface } = styles[pick];
          const tall = .208 + (pick % 4) * .043;
          part(surface, maxWidth, tall, d * .27, column, y + .028 + tall / 2, face, model);
        }
      }
    }
  }
  if (cooler) {
    for (const side of [-1, 1]) {
      part(goalLum, w - .1, .037, .034, 0, tower - .18, side * d * .46);
      part(wire, w, .12, .081, 0, .085, side * d * .47);
      part(wire, w, .035, .07, 0, tower - .044, side * d * .48);
      // Slim mullions and door handles make refrigerated cases read as cases,
      // while keeping the product faces and their coordinates untouched.
      for (let j = 1; j < bays; j++) {
        const u = (j / bays - .5) * (w - .12);
        part(coolerFrame, .027, tower - .28, .035, u, tower / 2, side * d * .486);
        part(dark, .018, .41, .024, u + .055, 1.23, side * d * .498);
      }
    }
  }
}

function marketTable(batch, fixture, n) {
  const { width, depth, position, turn } = localRect(fixture.rect);
  const tint = colorMaterial(palette[fixture.category] ?? palette.fresh);
  const [x, z] = position(0, 0);
  const garden = fixture.category === "garden" || fixture.id === "aisle-02";
  const height = .79;
  batch.part(dark, width * .95, .12, depth * .88, x, .07, z, turn);
  batch.part(wood, width * .94, height, depth * .79, x, height / 2 + .08, z, turn);
  batch.part(tint, width, .11, depth * .94, x, height, z, turn);
  batch.part(brushedSteel, width * .94, .035, depth * .82, x, .16, z, turn);
  const compartments = Math.min(11, Math.max(2, Math.round(width / .95)));
  const w = width / compartments;
  const vegetables = [0xbf6640, 0x659840, 0xdba53f, 0x567747, 0xcd784f, 0xc05847];
  const green = [0x5c8e57, 0x648548, 0x708b4a];
  for (let i = 0; i < compartments; i++) {
    const center = (i - (compartments - 1) / 2) * w;
    const p = position(center, 0);
    if (i) {
      const divider = position(center - w / 2, 0);
      batch.part(wood, .035, .22, depth * .72, divider[0], .98, divider[1], turn);
    }
    if (garden) {
      for (let k = 0; k < 2; k++) {
        const q = position(center, (k - .5) * depth * .5);
        batch.part(colorMaterial(0xb26b48), Math.min(.51, w * .65), .38, .43, q[0], 1.06, q[1], turn, pot);
        for (let l = 0; l < 3; l++) {
          const shift = (l - 1) * .13;
          batch.part(colorMaterial(green[l]), .38, .62 - Math.abs(shift), .42, q[0] + shift, 1.35 + (l % 2) * .10, q[1] - shift, turn + l * 1.9, leaf);
        }
      }
      continue;
    }
    const fish = fixture.id === "aisle-01";
    batch.part(fish ? glass : wood, w * .9, .085, depth * .79, p[0], height + .075, p[1], turn);
    const hue = colorMaterial(fish ? [0xb9cdd4, 0xb88a74, 0x94aab7][i % 3] : vegetables[(i + n) % vegetables.length]);
    for (let a = 0; a < 4; a++) for (let b = 0; b < 3; b++) {
      const q = position(center + w * (a - 1.5) * .207, depth * (b - 1) * .239);
      if (fish) batch.part(hue, .081, .061, .23, q[0], .933, q[1], turn + .24, fruit);
      else batch.part(hue, .19 + .024 * (a % 2), .18 + .038 * (b % 2), .19, q[0], 1.01 + ((a + b) % 3) * .017, q[1], turn, fruit);
    }
  }
}

function counters(batch, fixture, index) {
  const { width, depth, position, turn } = localRect(fixture.rect);
  const c = fixture.category ?? "service";
  const tint = colorMaterial(palette[c] ?? palette.service);
  const [x, z] = position(0, 0);
  batch.part(dark, width * .91, .119, depth * .91, x, .061, z, turn);
  batch.part(tint, width * .93, .82, depth * .88, x, .50, z, turn);
  batch.part(trim, width, .09, depth, x, .955, z, turn);
  batch.part(brushedSteel, width * .91, .028, .045, x, .27, z - depth * .445, turn);
  batch.part(brushedSteel, width * .91, .028, .045, x, .78, z - depth * .445, turn);
  if (c === "checkout") {
    const feed = position(0, -depth * .18);
    const scanner = position(-width * .26, -depth * .18);
    batch.part(rubber, width * .89, .02, depth * .31, feed[0], 1.004, feed[1], turn);
    batch.part(colorMaterial(0x406477), .30, .034, depth * .27, scanner[0], 1.023, scanner[1], turn);
    batch.part(goalLum, .18, .011, .14, scanner[0], 1.045, scanner[1], turn);
    batch.part(brushedSteel, .055, .16, .055, scanner[0], 1.12, scanner[1], turn);
  }
  for (let i = 0; i < Math.min(10, Math.max(1, Math.round(width / 2.1))); i++) {
    const p = position(-width / 2 + (i + .55) * Math.min(2.1, width), 0);
    if (c === "checkout" || c === "electronics" || c === "service") {
      batch.part(rubber, .48, .04, .31, p[0], 1.014, p[1], turn);
      batch.part(dark, .08, .28, .08, p[0], 1.14, p[1], turn);
      batch.part(dark, .56, .37, .08, p[0], 1.34, p[1], turn);
      batch.part(colorMaterial(index % 2 ? 0x73a9b0 : 0x416f7f), .50, .31, .009, p[0] + (turn ? .045 : 0), 1.34, p[1] + (turn ? 0 : .045), turn);
    } else {
      batch.part(glass, Math.min(1.76, width * .92), .35, depth * .59, p[0], 1.18, p[1], turn);
      batch.part(wire, Math.min(1.76, width * .92), .043, depth * .63, p[0], 1.37, p[1], turn);
    }
  }
}

function apparel(batch, fixture, index) {
  const { width, depth, position, turn } = localRect(fixture.rect);
  const [x, z] = position(0, 0);
  batch.part(dark, width * .92, .09, depth * .82, x, .09, z, turn);
  batch.part(brushedSteel, width * .94, .035, .045, x, 1.56, z, turn);
  batch.part(wire, width, .052, .052, x, 1.55, z, turn);
  for (const end of [-.45, .45]) {
    const p = position(end * width, 0);
    batch.part(dark, .081, 1.54, .081, p[0], .77, p[1], turn);
    batch.part(dark, .28, .085, depth, p[0], .063, p[1], turn);
  }
  const colors = [0x64757f, 0xab755e, 0xbba58e, 0x577b74, 0x837e94, 0xcdbea9, 0xb27a84];
  for (let k = 0, n = Math.min(22, Math.max(4, Math.floor(width / .29))); k < n; k++) {
    const p = position((k / (n - 1) - .5) * width * .87, 0);
    const surface = colorMaterial(colors[(k + index * 3) % colors.length]);
    const length = .53 + (k % 3) * .08;
    batch.part(surface, .123, length, .49, p[0], 1.48 - length / 2, p[1], turn);
    batch.part(surface, .081, .22, .65, p[0], 1.36, p[1], turn);
  }
  if (fixture.category === "apparel") {
    for (let k = 0; k < Math.max(1, Math.floor(width / 1.8)); k++) {
      const p = position((k + .5) * width / Math.max(1, Math.floor(width / 1.8)) - width / 2, depth * .27);
      batch.part(wood, .58, .035, .42, p[0], .18, p[1], turn);
      batch.part(colorMaterial(0xb98668), .44, .16, .28, p[0], .28, p[1], turn, pot);
    }
  }
}

function electronicsIsland(batch, fixture) {
  const { width, depth, position, turn } = localRect(fixture.rect);
  const [x, z] = position(0, 0);
  batch.part(dark, width * .93, .13, depth * .89, x, .075, z, turn);
  batch.part(body, width * .88, .69, depth * .85, x, .472, z, turn);
  batch.part(trim, width, .075, depth, x, .843, z, turn);
  batch.part(steelBack, width * .86, .04, depth * .76, x, .49, z, turn);
  const screens = Math.min(4, Math.max(1, Math.floor(width / 1.13)));
  for (let i = 0; i < screens; i++) {
    const line = width * ((i + .5) / screens - .5);
    const p = position(line, 0);
    const face = position(line, .04);
    const display = colorMaterial([0x447b93, 0x776e95, 0x629787, 0x849b85][i]);
    batch.part(rubber, .59, .039, .31, p[0], .902, p[1], turn);
    batch.part(dark, .081, .17, .065, p[0], .987, p[1], turn);
    batch.part(dark, .64, .43, .066, p[0], 1.228, p[1], turn);
    batch.part(display, .58, .37, .011, face[0], 1.235, face[1], turn);
    batch.part(goalLum, .19, .015, .01, face[0], 1.22, face[1] + .014, turn);
    batch.part(brushedSteel, .62, .024, .025, p[0], .94, p[1], turn);
  }
}

function pallets(batch, fixture, index, styles, signs) {
  const { width, depth, position, turn } = localRect(fixture.rect);
  const [x, z] = position(0, 0);
  const count = Math.max(1, Math.round(width / 1.21));
  for (let i = 0; i < count; i++) {
    const center = (i - (count - 1) / 2) * (width / count);
    const p = position(center, 0);
    const w = width / count;
    batch.part(wood, w * .92, .13, depth * .94, p[0], .08, p[1], turn);
    for (let k = 0; k < 3; k++) {
      batch.part(dark, w * .16, .073, depth * .9, p[0] + (turn ? 0 : w * (k - 1) / 3), .038, p[1] + (turn ? w * (k - 1) / 3 : 0), turn);
    }
    if (fixture.category === "automotive") {
      for (let j = 0; j < 4; j++) batch.part(rubber, .87, .86, .87, p[0], .204 + j * .177, p[1], turn, tire);
      continue;
    }
    if (fixture.id === "stock-pallet-b") {
      const { model, surface } = styles[0];
      for (const side of [-1, 1]) {
        const [caseX, caseZ] = position(side * w * .23, 0);
        batch.part(surface, w * .43, .40, depth * .78, caseX, .34, caseZ, -Math.PI / 2, model);
      }
      signs.add("Oats", "Reserve bin", depth * .9, .25, p[0] - depth / 2 - .02, .8, p[1], palette.stockroom, -Math.PI / 2);
      continue;
    }
    for (let j = 0, n = 2 + (i + index) % 3; j < n; j++) {
      const h = .278 + (j % 2) * .06;
      const y = .278 + j * .329;
      batch.part(stock, w * (j % 2 ? .8 : .84), h, depth * .83, p[0], y, p[1], turn);
      batch.part(paper, w * .12, .008, depth * .85, p[0], y + h / 2, p[1], turn);
      batch.part(tag, w * .26, .106, .006, p[0], y, p[1] + depth * .421, 0);
    }
  }
}

export function buildFixtures(scene, constrained) {
  ensureFixtureMaterials();
  const batch = staticBatches(scene, constrained);
  floors(scene, batch);
  const signs = signage(scene);
  const styles = productStyles();
  const facings = new Map();
  const products = new Map(STORE_COMMAND_ITEMS.map(item => [item.id, item]));
  const alternateShelves = { dairy: "cooler-dairy", garden: "garden-a", "tire-lube": "tire-a" };
  const trackedByFixture = new Map(STORE_COMMAND_ITEMS.filter(item => item.zoneId && item.zoneId !== "milk").map(item => [
    alternateShelves[item.zoneId] ?? (item.zoneId.startsWith("aisle-") ? item.zoneId : `${item.zoneId}-fixture-1`), item,
  ]));
  function addFacing(itemId, slot, x, y, z, turn = 0) {
    const item = products.get(itemId);
    const key = `${item.zoneId}:${itemId}:${slot}`;
    const position = new T.Vector3(x, y, z);
    const facing = { key, itemId, label: item.label, position, turn };
    if (MILK_PACKS[itemId]) {
      const visual = createProductSample(itemId, item.label);
      visual.rotation.y = turn;
      visual.position.copy(position);
      visual.name = `${item.label} · Slot ${slot}`;
      scene.add(visual);
      facing.visual = visual;
    }
    facings.set(key, facing);
  }
  for (const [index, fixture] of FIXTURES.entries()) {
    const [x, z, w, d] = fixture.rect;
    const tracked = trackedByFixture.get(fixture.id);
    batch.part(ambientRackShadow, w + .12, .008, d + .13, x + w / 2 + .04, .017, z + d / 2 + .08);
    let displayHeight = 1;
    if (fixture.id === "aisle-01" || fixture.kind === "produce" || (fixture.kind === "island" && ["fresh", "garden"].includes(fixture.category))) {
      marketTable(batch, fixture, index);
      displayHeight = .92;
    }
    else if (fixture.kind === "apparel") apparel(batch, fixture, index);
    else if (fixture.kind === "counter") counters(batch, fixture, index);
    else if (fixture.kind === "pallet") {
      pallets(batch, fixture, index, styles, signs);
      displayHeight = .43;
    }
    else if (fixture.kind === "island" && fixture.category === "electronics") {
      electronicsIsland(batch, fixture);
      displayHeight = .881;
    } else {
      stockedRack(batch, styles, fixture, index, addFacing, signs, tracked);
      continue;
    }
    if (tracked) {
      const { width, depth, position, turn } = localRect(fixture.rect);
      const tray = position(0, depth * .29);
      if (fixture.kind === "apparel" || fixture.kind === "pallet" || fixture.kind === "produce" || fixture.id === "aisle-01") {
        batch.part(trim, Math.min(.77, width * .78), .044, Math.min(.31, depth * .52), tray[0], displayHeight - .022, tray[1], turn);
      }
      for (const slot of [1, 2]) {
        const [px, pz] = position((slot - 1.5) * Math.min(.33, width * .37), depth * .29);
        addFacing(tracked.id, slot, px, displayHeight, pz, turn);
      }
    }
  }

  for (const aisle of AISLES) {
    const [x, z, w, d] = aisle.rect;
    const accent = palette[aisle.category] ?? palette.grocery;
    const title = `Aisle ${String(aisle.number).padStart(2, "0")}`;
    const label = names[aisle.id] ?? aisle.name;
    const v = z + d / 2;
    for (const [end, turn] of [[x - .044, -Math.PI / 2], [x + w + .044, Math.PI / 2]]) {
      batch.part(dark, .07, .64, d + .21, end, 2.35, v);
      signs.add(title, label, d + .22, .63, end + (turn > 0 ? .037 : -.037), 2.35, v, accent, turn);
    }
    signs.add(String(aisle.number).padStart(2, "0"), "", .78, .34, x + w + .51, .012, v, accent, 0, true);
  }

  for (const { id, a, b } of FLOOR.openings) {
    const x = (a[0] + b[0]) / 2;
    const z = (a[1] + b[1]) / 2;
    const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const turn = -Math.atan2(b[1] - a[1], b[0] - a[0]);
    const stockroom = id === "stockroom-door";
    batch.part(wire, width, .15, .2, x, 2.43, z, turn);
    batch.part(dark, width, .015, .7, x, .008, z, turn);
    for (const [ax, az] of [a, b]) batch.part(wire, .12, 2.51, .16, ax, 1.25, az, turn);
    signs.add(stockroom ? "Stockroom" : id === "entrance-east" ? "East entrance" : "West entrance",
      stockroom ? "Simulated staff area" : "Store entrance", Math.min(4.2, width - .5), .66,
      x, 2.75, z + .12, stockroom ? palette.stockroom : palette.checkout);
  }

  for (const zone of DEPARTMENTS) {
    const [x, z, w, d] = zone.rect;
    const accent = palette[zone.category] ?? palette.service;
    const width = Math.min(w * .89, 6.8);
    const depth = Math.min(Math.max(d * .08, .17), .32);
    const tint = colorMaterial(accent);
    const center = x + w / 2;
    if (zone.reference !== "walkway" && zone.reference !== "sign") {
      batch.part(paintedFloor(accent), w - .11, .006, d - .11, center, .005, z + d / 2);
    }
    batch.part(tint, w * .95, .012, depth, center, .009, z + d - .19);
    if (w < 2.3 || d < 1.52) continue;
    const signZ = z + d - Math.min(.66, d / 3);
    if (w > 4.4 && d > 4.4) {
      batch.part(dark, width + .16, .59, .076, center, 2.47, signZ);
      signs.add(zone.name, zone.subareas?.join(" · ") ?? "", width, .54, center, 2.47, signZ + .04, accent);
    }
    signs.add(zone.name, "", Math.min(width, 5.6), .55, center, .021, z + d - Math.min(.47, d / 5), accent, 0, true);
  }

  signs.flush();
  batch.flush();
  const samples = createShelfSampleBatch([...facings.values()].filter(facing => !facing.visual), constrained);
  scene.add(samples.mesh);
  let previousVacancies, previousScenario, previousTransfer;
  return {
    setInventory(scenario, vacancies, transfer, phase) {
      const picking = phase === "pickup" && !transfer?.fromFloor ? transfer : null;
      if (scenario === previousScenario && vacancies === previousVacancies && picking === previousTransfer) return;
      previousScenario = scenario;
      previousVacancies = vacancies;
      previousTransfer = picking;
      const empty = new Set((vacancies ?? []).map(row => `${row.zoneId}:${row.itemId}:${row.slot}`));
      if (picking) empty.add(`${picking.originZoneId}:${picking.itemId}:${picking.originSlot}`);
      for (const [key, { visual }] of facings) if (visual) visual.visible = !empty.has(key);
      samples.show(empty, scenario);
    },
    getFacing(zoneId, itemId, slot) {
      return facings.get(`${zoneId}:${itemId}:${slot}`)?.position;
    },
  };
}
