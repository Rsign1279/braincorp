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
const ceiling = new T.MeshBasicMaterial({ color: 0xc7d1d8, side: T.DoubleSide });
const light = new T.MeshBasicMaterial({ color: 0xf4faff });
const bumpPosts = surface(0xeaa91a, .65, .15);
const asphalt = surface(0x37434b, .95);
const lanePaint = surface(0xeeeccb, .86);
const fasciaShadow = surface(0x174876, .51, .19);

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
  const mesh = new T.Mesh(new T.ShapeGeometry(shape).rotateX(-Math.PI / 2), ceiling);
  mesh.position.y = 6.04;
  return mesh;
}

export const retailWallDepth = .39;
export const retailWallTop = 5;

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
  for (const { a, b } of WALLS) {
    const x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const angle = -Math.atan2(b[1] - a[1], b[0] - a[0]);
    structure.part(lowerWall, length + .07, 4.19, .24, x, 2.86, z, angle);
    structure.part(fascia, length + .078, .63, .28, x, 2.64, z, angle);
    structure.part(white, length + .078, .076, .31, x, 2.30, z, angle);
    structure.part(metal, length + .05, .12, retailWallDepth, x, retailWallTop - .06, z, angle);
  }
  for (const { a, b } of FLOOR.openings) {
    const u = (a[0] + b[0]) / 2, v = (a[1] + b[1]) / 2;
    const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const turn = -Math.atan2(b[1] - a[1], b[0] - a[0]);
    structure.part(lowerWall, width + .031, 3.01, .29, u, 4.50, v, turn);
    structure.part(fascia, width + .031, .14, .37, u, 3.04, v, turn);
  }
  const [left, top, width, depth] = FLOOR.bounds;
  const row = constrained ? 7.5 : 6.5;
  for (let z = top + 2.75; z < top + depth - 1.5; z += row) {
    for (let x = left + 2.4; x < left + width - 2; x += 5.15) {
      if (![x - 2.4, x, x + 2.4].every(u => floorContains([u, z]))) continue;
      structure.part(metal, 5.16, .30, .16, x, 5.77, z);
      structure.part(white, 3.69, .077, .18, x, 5.56, z);
      structure.part(light, 3.55, .035, .154, x, 5.516, z);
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
    const textures = signTexture(String(number).padStart(2, "0"), "GROCERY");
    const u = x + w + .19, v = z + d / 2;
    structure.part(fascia, .115, .64, 1.02, u, 3.51, v);
    structure.part(metal, .035, 1.58, .035, u, 4.61, v);
    panel(1.02, .64, textures, interior, u + .059, 3.51, v, Math.PI / 2);
  }
  structure.flush();
  return interior;
}

function mountDepartmentPhotography(group, onReady) {
  const placements = [
    { tile: [0, 1], zone: "produce", slot: .24, y: 3.43, sameWall: false },
    { tile: [1, 1], zone: "milk", slot: .50, y: 4.30, sameWall: true },
    { tile: [0, 0], zone: "garden", slot: .78, y: 3.78, sameWall: false },
    { tile: [1, 0], zone: "electronics", slot: .24, y: 4.12, sameWall: false },
  ];
  new T.TextureLoader().load("/web/store-media/retail-posters.webp", texture => {
    texture.colorSpace = T.SRGBColorSpace;
    texture.anisotropy = 4;
    const photo = new T.MeshBasicMaterial({ map: texture, color: 0xd5dde2 });
    const frame = new T.MeshBasicMaterial({ color: 0x183b55 });
    for (const { tile: [tx, ty], zone, slot, y, sameWall } of placements) {
      const { rect: [x, z, w, d] } = DEPARTMENTS.find(entry => entry.id === zone);
      const width = Math.min(w * .79, 5.7), height = width * .385;
      const image = new T.Mesh(new T.PlaneGeometry(width, height), photo);
      const uv = image.geometry.attributes.uv;
      const verticalCrop = (height / width) * (4 / 3);
      for (let i = 0; i < uv.count; i++) {
        const v = .5 + (uv.getY(i) - .5) * verticalCrop;
        uv.setXY(i, (tx + uv.getX(i) * .992 + .004) / 2, (ty + v) / 2);
      }
      const depth = sameWall ? -34.038 : z + d * slot;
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
