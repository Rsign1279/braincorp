import * as T from "three";
import { AISLES, DEPARTMENTS, FLOOR, WALLS, floorContains } from "./layout.js";
import { canvasTexture, staticBatches } from "./scene-fixtures.js";

const blue = "#0071ce";
const midnight = "#004b8d";
const sparkColor = "#ffc220";
const surface = (color, roughness = .77, metalness = 0) => new T.MeshStandardMaterial({ color, roughness, metalness });
const white = surface(0xd8e1e6);
const metal = surface(0x8799a4, .43, .38);
const fascia = surface(0x0672cf, .55);
const pale = surface(0xe4e8e3, .7);
const lowerWall = surface(0xeeebe1, .83);
const window = new T.MeshStandardMaterial({
  color: 0x75b6d4, roughness: .18, metalness: .17, transparent: true, opacity: .57, depthWrite: false,
});
const bumpPosts = surface(0xeaa91a, .65, .15);
const asphalt = surface(0x37434b, .95);
const lanePaint = surface(0xeeeccb, .86);
const fasciaShadow = surface(0x174876, .51, .19);
const masonry = new T.MeshStandardMaterial({ color: 0xd7d6cd, roughness: .92, map: null });
const concrete = surface(0xaeb8bc, .93);
const galvanized = surface(0x87969c, .38, .48);
const shutter = surface(0x5d6c73, .56, .55);
const blackRubber = surface(0x20282b, .95);
const safetyYellow = surface(0xf3b51b, .68, .08);
const glassMetal = surface(0x87b9c8, .2, .52);
const checkoutBlue = surface(0x07599f, .55, .16);

function masonryTexture() {
  return canvasTexture(512, 256, ctx => {
    ctx.fillStyle = "#d8d7cd";
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = "#9e9f9b88";
    ctx.lineWidth = 2;
    for (let row = 0; row < 8; row++) {
      const y = row * 32 + .5;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke();
      const offset = row % 2 ? 28 : 0;
      for (let x = offset; x < 512; x += 56) {
        ctx.beginPath(); ctx.moveTo(x + .5, y - 32); ctx.lineTo(x + .5, y); ctx.stroke();
      }
    }
    for (let i = 0; i < 2100; i++) {
      const x = (i * 73) % 512, y = (i * 137) % 256;
      ctx.fillStyle = i % 5 ? "#ffffff16" : "#4c596015";
      ctx.fillRect(x, y, 1 + i % 3, 1);
    }
  });
}

function ceilingTexture() {
  const deck = canvasTexture(256, 256, ctx => {
    ctx.fillStyle = "#c8d0d2"; ctx.fillRect(0, 0, 256, 256);
    for (let x = 0; x < 256; x += 64) {
      const rib = ctx.createLinearGradient(x, 0, x + 16, 0);
      rib.addColorStop(0, "#9ea9ac"); rib.addColorStop(.36, "#bbc6c7"); rib.addColorStop(1, "#e1e5e4");
      ctx.fillStyle = rib; ctx.fillRect(x, 0, 16, 256);
    }
    for (let i = 0; i < 1800; i++) {
      const n = (i * 1103515245 + 12345) >>> 0;
      ctx.fillStyle = i % 4 ? "#ffffff1a" : "#5f6c7020";
      ctx.fillRect((n >>> 3) % 256, (n >>> 11) % 256, 1, 1);
    }
  });
  deck.wrapS = deck.wrapT = T.RepeatWrapping;
  return deck;
}

function spark(ctx, x, y, radius, color = sparkColor) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  for (let ray = 0; ray < 6; ray++) {
    ctx.save();
    ctx.rotate(ray * Math.PI / 3);
    ctx.beginPath();
    ctx.roundRect(-radius * .086, -radius, radius * .172, radius * .54, radius * .10);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function panel(w, h, texture, scene, x, y, z, rotation = 0) {
  const mesh = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: texture }));
  mesh.position.set(x, y, z);
  mesh.rotation.y = rotation;
  scene.add(mesh);
  return mesh;
}

function signTexture(title, detail, color = blue) {
  return canvasTexture(640, 144, ctx => {
    const gradient = ctx.createLinearGradient(0, 0, 0, 144);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, midnight);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 640, 144);
    ctx.fillStyle = sparkColor;
    ctx.fillRect(0, 0, 10, 144);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 54px Arial";
    ctx.textBaseline = "middle";
    ctx.fillText(title, 26, detail ? 56 : 72, 515);
    if (detail) {
      ctx.fillStyle = "#e1f3ff";
      ctx.font = "bold 19px Arial";
      ctx.fillText(detail, 29, 109, 509);
    }
    spark(ctx, 580, 72, 30, "#fff1ae");
  });
}

function frontApproach(scene, constrained) {
  const batch = staticBatches(scene, constrained);
  const entranceWall = 33.9;
  const x = -20.6;

  batch.part(asphalt, 60.4, .11, 10.5, x, -.306, entranceWall + 5.25);
  batch.part(white, 55.5, .21, 1.92, x, -.167, entranceWall + 1.10);
  batch.part(metal, 55.9, .08, .15, x, -.046, entranceWall + 2.03);
  for (const gx of [-40.2, 3.05]) {
    for (let i = 0; i < 5; i++) batch.part(lanePaint, .43, .012, 2.69, gx - 1.17 + i * .58, -.241, entranceWall + 4.4);
  }
  for (let space = 0; space < 15; space++) {
    const at = -45 + space * 3.24;
    batch.part(lanePaint, .10, .008, 3.32, at, -.246, entranceWall + 8.45);
  }
  batch.part(lanePaint, 45.36, .011, .10, -22.32, -.246, entranceWall + 10.08);

  batch.part(fascia, 35.2, 2.05, .51, x, 2.12, entranceWall + .28);
  batch.part(fasciaShadow, 36, .18, .78, x, 3.18, entranceWall + .36);
  batch.part(metal, 35.4, .098, .49, x, 1.076, entranceWall + .3);
  for (let index = 0; index <= 9; index++) {
    const u = x - 17.5 + index * 3.89;
    batch.part(metal, .024, 2.06, .014, u, 2.13, entranceWall + .543);
  }
  const monument = canvasTexture(1536, 177, ctx => {
    ctx.fillStyle = blue;
    ctx.fillRect(0, 0, 1536, 177);
    ctx.fillStyle = "#fff";
    ctx.font = "bold 119px Arial";
    ctx.textBaseline = "middle";
    ctx.fillText("Walmart", 36, 86);
    spark(ctx, 560, 84, 56);
    ctx.strokeStyle = "#9cdbf7a0";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(661, 35);
    ctx.lineTo(661, 140);
    ctx.stroke();
    ctx.font = "bold 56px Arial";
    ctx.fillText("Supercenter", 716, 80);
    ctx.fillStyle = "#ecf7ff";
    ctx.font = "bold 21px Arial";
    ctx.fillText("STOCKTRACE · SIMULATED STORE", 724, 128);
  });
  panel(19.3, 2.23, monument, scene, x - .75, 2.15, entranceWall + .545);

  for (const { id, a, b } of FLOOR.openings) {
    if (!id.startsWith("entrance")) continue;
    const [u, v] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + .13];
    const bay = Math.abs(b[0] - a[0]);
    batch.part(pale, bay + 1.18, .20, 2.16, u, 2.88, v + .72);
    batch.part(fascia, bay + 1.28, .42, .11, u, 2.92, v + 1.79);
    for (const end of [-1, 1]) {
      const p = u + (bay / 2 - .40) * end;
      batch.part(metal, .072, 2.77, .092, p, 1.39, v + .07);
      batch.part(window, .58, 2.35, .043, p - end * .33, 1.22, v + .075);
      batch.part(white, .62, .096, .053, p - end * .33, .92, v + .09);
      batch.part(bumpPosts, .116, .83, .116, p, .415, v + 1.30);
    }
    panel(2.60, .412, signTexture(id.endsWith("east") ? "East entrance" : "West entrance", ""), scene, u, 2.92, v + 1.851);
  }
  batch.flush();
}

function roofPlane(points) {
  const shape = new T.Shape();
  points.forEach(([x, z], i) => i ? shape.lineTo(x, -z) : shape.moveTo(x, -z));
  const deck = ceilingTexture();
  const mesh = new T.Mesh(new T.ShapeGeometry(shape).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({
    color: 0xffffff, map: deck, bumpMap: deck, bumpScale: .025, roughness: .72, metalness: .10, side: T.DoubleSide,
  }));
  mesh.position.y = 6.04;
  return mesh;
}

export const retailWallDepth = .39;
export const retailWallTop = 6.04;

const departments = [
  ["milk", "Dairy & milk", "Refrigerated groceries"],
  ["produce", "Fresh produce", "Fruit and vegetables"],
  ["electronics", "Electronics", "TV · audio · accessories"],
  ["garden", "Garden center", "Patio & outdoor living"],
  ["registers", "Checkout", "Cart and self checkout"],
  ["health", "Health & beauty", "Personal care"],
  ["toys", "Toys", "Play & family"],
  ["hardware", "Hardware & paint", "Tools · paint · supplies"],
];

function storeInterior(scene, constrained) {
  const interior = new T.Group();
  interior.name = "In-store supercenter architecture";
  interior.visible = false;
  scene.add(interior);
  interior.add(roofPlane(FLOOR.outline), roofPlane(FLOOR.stockroom));
  const structure = staticBatches(interior, constrained);
  masonry.map = masonryTexture();
  for (const { a, b } of WALLS) {
    const x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const angle = -Math.atan2(b[1] - a[1], b[0] - a[0]);
    const sections = Math.max(1, Math.round(length / 3.6));
    for (let j = 0; j < sections; j++) {
      const t = (j + .5) / sections;
      structure.part(masonry, length / sections, 4.19, .24, T.MathUtils.lerp(a[0], b[0], t), 2.86, T.MathUtils.lerp(a[1], b[1], t), angle);
    }
    structure.part(lowerWall, length + .06, 1.12, .24, x, 5.49, z, angle);
    structure.part(white, length + .07, .08, .27, x, 4.97, z, angle);
    structure.part(fascia, length + .078, .63, .28, x, 2.64, z, angle);
    structure.part(white, length + .078, .076, .31, x, 2.30, z, angle);
    structure.part(metal, length + .05, .12, retailWallDepth, x, retailWallTop - .06, z, angle);
  }
  // Painted block expansion joints and a continuous hygienic wall cove make the
  // perimeter read as a real big-box shell at aisle height.
  for (const { a, b } of WALLS) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const angle = -Math.atan2(b[1] - a[1], b[0] - a[0]);
    const count = Math.floor(length / 3.55);
    for (let i = 1; i <= count; i++) {
      const p = i / (count + 1);
      structure.part(concrete, .024, 3.86, .012,
        T.MathUtils.lerp(a[0], b[0], p), 2.82, T.MathUtils.lerp(a[1], b[1], p), angle);
    }
    structure.part(concrete, length, .075, .30, (a[0] + b[0]) / 2, .84, (a[1] + b[1]) / 2, angle);
  }
  for (const { a, b } of FLOOR.openings) {
    const u = (a[0] + b[0]) / 2, v = (a[1] + b[1]) / 2;
    const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const turn = -Math.atan2(b[1] - a[1], b[0] - a[0]);
    structure.part(lowerWall, width + .031, 3.01, .29, u, 4.50, v, turn);
    structure.part(fascia, width + .031, .14, .37, u, 3.04, v, turn);
  }
  addCeilingGrid(interior, structure, constrained);
  addDockAndServiceArchitecture(interior, structure);
  addCheckoutArchitecture(interior, structure);
  addGardenArchitecture(interior, structure);
  const [left, top, width, depth] = FLOOR.bounds;
  const row = constrained ? 7.5 : 6.5;
  for (let z = top + 2.75; z < top + depth - 1.5; z += row) {
    for (let x = left + 2.4; x < left + width - 2; x += 5.15) {
      if (![x - 2.4, x, x + 2.4].every(u => floorContains([u, z]))) continue;
      structure.part(metal, 5.16, .30, .16, x, 5.77, z);
      if (Math.round((x - left) / 5.15) % 3 === 0) {
        for (const end of [-1, 1]) structure.part(metal, .03, .35, .03, x + end * 1.52, 5.76, z);
      }
    }
  }
  for (const [id, name, hint] of departments) {
    const department = DEPARTMENTS.find(zone => zone.id === id);
    const [x, z, w, d] = department.rect;
    const width = Math.min(6.45, Math.max(3.9, w * .68));
    const u = x + w / 2, v = z + Math.min(d * .84, d - .26);
    structure.part(fascia, width + .08, .924, .105, u, 4.06, v);
    for (const side of [-1, 1]) structure.part(metal, .025, 1.43, .025, u + side * width * .38, 5.14, v);
    const image = signTexture(name, hint);
    panel(width, .89, image, interior, u, 4.063, v + .054);
    panel(width, .89, image, interior, u, 4.063, v - .054, Math.PI);
  }
  for (const { rect: [x, z, w, d], number } of AISLES) {
    const textures = canvasTexture(256, 160, ctx => {
      ctx.fillStyle = midnight; ctx.fillRect(0, 0, 256, 160);
      ctx.fillStyle = sparkColor; ctx.fillRect(0, 0, 256, 8);
      ctx.fillStyle = "#ffffff"; ctx.textAlign = "center";
      ctx.font = "bold 22px Arial"; ctx.fillText("A I S L E", 128, 40);
      ctx.font = "bold 106px Arial"; ctx.fillText(String(number).padStart(2, "0"), 128, 139);
    });
    const u = x + w + .19, v = z + d / 2;
    structure.part(fascia, .115, .64, 1.02, u, 3.51, v);
    for (const end of [-1, 1]) {
      structure.part(metal, .018, 2.20, .018, u, 4.93, v + end * .33);
      panel(1.02, .64, textures, interior, u + end * .059, 3.51, v, end * Math.PI / 2);
    }
  }
  structure.flush();
  return interior;
}

function addCeilingGrid(group, structure, constrained) {
  const [left, top, width, depth] = FLOOR.bounds;
  const span = constrained ? 8.2 : 6.9;
  for (let z = top + 1; z < top + depth - 1; z += span) {
    structure.part(galvanized, width, .045, .045, left + width / 2, 6.10, z);
  }
  for (let x = left + 1; x < left + width - 1; x += span) {
    structure.part(galvanized, .045, .045, depth, x, 6.105, top + depth / 2);
  }
}

function addDockAndServiceArchitecture(group, structure) {
  // Stockroom loading opening: slatted roll-up shutter, guide rails, header and
  // exterior-grade yellow/black dock bumpers.
  const { a, b } = FLOOR.openings.find(({ id }) => id === "stockroom-door");
  const shutterX = (a[0] + b[0]) / 2, shutterZ = a[1], shutterW = b[0] - a[0];
  // The shutter is raised above the mapped opening used by stockroom missions.
  structure.part(shutter, shutterW, 1.03, .085, shutterX, 3.52, shutterZ + .11);
  for (let y = 3.07; y < 4.02; y += .18) structure.part(galvanized, shutterW - .22, .026, .018, shutterX, y, shutterZ + .165);
  for (const side of [-1, 1]) {
    structure.part(galvanized, .13, 3.62, .13, shutterX + side * (shutterW / 2 + .1), 2.32, shutterZ + .12);
    structure.part(blackRubber, .28, .92, .28, shutterX + side * 2.86, .46, shutterZ + .28);
    structure.part(safetyYellow, .30, .12, .30, shutterX + side * 2.86, .98, shutterZ + .28);
  }
  structure.part(galvanized, shutterW + .46, .18, .16, shutterX, 4.22, shutterZ + .12);
  // Dock apron striping and two square steel bollards.
  for (let i = -2; i <= 2; i++) structure.part(safetyYellow, .16, .012, 2.8, shutterX + i * .84, .02, shutterZ - 1.25);
  for (const x of [shutterX - 3.25, shutterX + 3.25]) {
    structure.part(galvanized, .20, .93, .20, x, .47, shutterZ - 1.22);
    structure.part(safetyYellow, .22, .06, .22, x, .92, shutterZ - 1.22);
  }
}

function addCheckoutArchitecture(group, structure) {
  const [x, z, w, d] = DEPARTMENTS.find(zone => zone.id === "registers").rect;
  // Low queue canopy and belt rails, aligned with the fixture row.
  structure.part(checkoutBlue, w, .14, .24, x + w / 2, 4.24, z + d + .32);
  structure.part(white, w - .2, .07, .15, x + w / 2, 4.34, z + d + .32);
  for (let lane = 0; lane < 9; lane++) {
    const cx = x + 2.2 + lane * (w - 4.4) / 8;
    structure.part(galvanized, .05, 1.02, .05, cx, .51, z + d + .9);
    structure.part(blackRubber, .04, .08, .04, cx, 1.03, z + d + .9);
    if (lane < 8) structure.part(blackRubber, (w - 4.4) / 8 - .15, .035, .035, (cx + x + 2.2 + (lane + 1) * (w - 4.4) / 8) / 2, .97, z + d + .9);
  }
}

function addGardenArchitecture(group, structure) {
  const { rect: [x, z, w, d] } = DEPARTMENTS.find(zone => zone.id === "garden");
  const posts = [x + 1.2, x + w - 1.2];
  for (const px of posts) {
    for (const pz of [z + 1.2, z + d - 1.2]) structure.part(galvanized, .14, 4.55, .14, px, 2.28, pz);
  }
  structure.part(glassMetal, w - 1.7, .08, .08, x + w / 2, 4.55, z + 1.2);
  structure.part(glassMetal, w - 1.7, .08, .08, x + w / 2, 4.55, z + d - 1.2);
  structure.part(glassMetal, .08, .08, d - 1.7, x + 1.2, 4.55, z + d / 2);
  structure.part(glassMetal, .08, .08, d - 1.7, x + w - 1.2, 4.55, z + d / 2);
  for (let offset = 1.35; offset < d - 1; offset += .94) {
    structure.part(galvanized, w - 2.25, .12, .23, x + w / 2, 4.62, z + offset);
  }
  for (let pz = z + 8; pz < z + d - 2; pz += 8) structure.part(concrete, w - 2.4, .035, .13, x + w / 2, .018, pz);
}

function mountDepartmentPhotography(group, onReady) {
  const placements = [
    { tile: [0, 1], zone: "produce", slot: .24, y: 3.43 },
    { tile: [0, 0], zone: "garden", slot: .78, y: 3.78 },
    { tile: [1, 0], zone: "electronics", slot: .24, y: 4.12 },
  ];
  new T.TextureLoader().load("/web/store-media/retail-posters.webp", texture => {
    texture.colorSpace = T.SRGBColorSpace;
    texture.anisotropy = 4;
    const photo = new T.MeshBasicMaterial({ map: texture, color: 0xd5dde2 });
    const frame = new T.MeshBasicMaterial({ color: 0x183b55 });
    const banner = canvasTexture(2048, 272, ctx => {
      const source = texture.image;
      ctx.fillStyle = "#174a3f"; ctx.fillRect(0, 0, 2048, 272);
      ctx.drawImage(source, source.width / 2, source.height * .095, source.width / 2, source.height * .22, 1010, 0, 1038, 272);
      const fade = ctx.createLinearGradient(990, 0, 1340, 0);
      fade.addColorStop(0, "#174a3f"); fade.addColorStop(1, "#174a3f00");
      ctx.fillStyle = fade; ctx.fillRect(990, 0, 350, 272);
      ctx.fillStyle = "#c7daca"; ctx.font = "bold 32px Arial"; ctx.fillText("F R E S H   M A R K E T", 63, 56);
      ctx.fillStyle = "#fffef8"; ctx.font = "bold 130px Arial"; ctx.fillText("Dairy", 54, 182);
      ctx.fillStyle = "#ffe9aa"; ctx.font = "bold 30px Arial"; ctx.fillText("Milk   /   Cream   /   Cultured dairy", 63, 233);
    });
    const { a } = FLOOR.openings.find(opening => opening.id === "stockroom-door");
    panel(14.4, 1.91, banner, group, a[0] + .6, 4.93, a[1] + .25);
    for (const { tile: [tx, ty], zone, slot, y } of placements) {
      const { rect: [x, z, w, d] } = DEPARTMENTS.find(entry => entry.id === zone);
      const width = Math.min(w * .79, 5.7), height = width * .385;
      const image = new T.Mesh(new T.PlaneGeometry(width, height), photo);
      const uv = image.geometry.attributes.uv;
      const verticalCrop = (height / width) * (4 / 3);
      for (let i = 0; i < uv.count; i++) {
        const v = .5 + (uv.getY(i) - .5) * verticalCrop;
        uv.setXY(i, (tx + uv.getX(i) * .992 + .004) / 2, (ty + v) / 2);
      }
      const depth = z + d * slot;
      image.position.set(x + w / 2, y, depth);
      const mat = new T.Mesh(new T.PlaneGeometry(width + .15, height + .15), frame);
      mat.position.copy(image.position);
      mat.position.z -= .014;
      group.add(mat, image);
    }
    onReady();
  }, undefined, () => {
    // Store signage and navigation remain available when a media asset is offline.
  });
  mountDepartmentAtlas(group);
}

// A second, denser atlas supplies the category-specific merchandising moments
// that make the shell read as one coherent store instead of a generic box.
function mountDepartmentAtlas(group) {
  const placements = [
    ["bakery-deli", 0, 0], ["deli-meat", 1, 0], ["aisle-03", 2, 0], ["meat", 3, 0],
    ["mens-north", 0, 1], ["toys", 1, 1], ["sporting-goods", 2, 1], ["housewares", 3, 1],
    ["health", 0, 2], ["pharmacy", 1, 2], ["pet-foods", 2, 2], ["hardware", 3, 2],
  ];
  new T.TextureLoader().load("/web/store-media/department-photography.webp", texture => {
    texture.colorSpace = T.SRGBColorSpace;
    texture.anisotropy = 4;
    const finish = new T.MeshBasicMaterial({ map: texture, color: 0xdbe5e6 });
    const frameFinish = new T.MeshBasicMaterial({ color: 0x344653 });
    for (const [zone, tx, ty] of placements) {
      const department = DEPARTMENTS.find(entry => entry.id === zone);
      if (!department) continue;
      const [x, z, w, d] = department.rect;
      const width = Math.min(Math.max(w * .48, 2.35), 5.25);
      const height = width * .39;
      const geometry = new T.PlaneGeometry(width, height);
      const uv = geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        // Atlas is 4 columns × 3 rows, with row 0 at the top of the image.
        uv.setXY(i, (tx + uv.getX(i) * .985 + .0075) / 4,
          (2 - ty + uv.getY(i) * .97 + .015) / 3);
      }
      const image = new T.Mesh(geometry, finish);
      image.position.set(x + w / 2, 3.02, z + d - .055);
      const frame = new T.Mesh(new T.PlaneGeometry(width + .14, height + .14), frameFinish);
      frame.position.copy(image.position); frame.position.z -= .018;
      group.add(frame, image);
    }
  }, undefined, () => {
    // The architectural shell remains complete when the optional photography is offline.
  });
}

/** Add the front elevation and a ceiling for the two in-store cameras. */
export function addRetailArchitecture(scene, constrained) {
  frontApproach(scene, constrained);
  const inside = storeInterior(scene, constrained);
  let revision = 0;
  mountDepartmentPhotography(inside, () => { revision++; });
  return {
    get revision() { return revision; },
    setCamera(mode) { inside.visible = mode === "onboard" || mode === "follow"; },
  };
}
