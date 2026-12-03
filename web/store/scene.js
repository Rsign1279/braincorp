import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { buildSite } from "./scene-site.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { PMREMGenerator } from "three";
import { OBB } from "three/addons/math/OBB.js";
import { AISLES, DEPARTMENTS, FIXTURES, FLOOR, WALLS, WAYPOINTS } from "./layout.js";
import { buildFixtures, canvasTexture } from "./scene-fixtures.js";
import { createContainerSample, createProductSample } from "./scene-products.js";
import { addRetailArchitecture, retailWallDepth, retailWallTop } from "./scene-retail.js";
import { createRetailStaff, createStorePerson } from "./scene-staff.js";
import { sceneLighting as installSceneLighting } from "./scene-lighting.js";

const mint = 0x8ff2c9;
const gold = 0xffc478;
const dark = 0x243633;
const cartLayer = 1;
const cameraForward = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI);
const overviewDirection = new T.Vector3(.186, .805, .572).normalize();
const fixtureHeights = { cooler: 2.33, produce: 1.80, counter: 1.58, apparel: 1.61, pallet: 1.62 };
const followObstructions = FIXTURES.map(({ kind, category, rect: [x, z, w, d] }) => {
  const top = fixtureHeights[kind] ?? (kind === "island" && category === "electronics" ? 1.5 : 2.03);
  return new T.Box3(new T.Vector3(x - .08, 0, z - .08), new T.Vector3(x + w + .08, top, z + d + .08));
});
for (const { rect: [x, z, w, d] } of AISLES) {
  for (const end of [x, x + w]) {
    followObstructions.push(new T.Box3(new T.Vector3(end - .13, 1.99, z - .2), new T.Vector3(end + .13, 2.72, z + d + .2)));
  }
}
for (const { a: [ax, az], b: [bx, bz] } of WALLS) {
  const dx = bx - ax, dz = bz - az;
  const center = new T.Vector3((ax + bx) / 2, retailWallTop / 2, (az + bz) / 2);
  const halfSize = new T.Vector3(Math.hypot(dx, dz) / 2 + .05, retailWallTop / 2, retailWallDepth / 2 + .045);
  const rotation = new T.Matrix3().setFromMatrix4(new T.Matrix4().makeRotationY(-Math.atan2(dz, dx)));
  followObstructions.push(new OBB(center, halfSize, rotation));
}
const boom = new T.Ray();
const boomHit = new T.Vector3();
const box = new T.BoxGeometry();
const sphere = new T.SphereGeometry(.5, 14, 10);
const cylinder = new T.CylinderGeometry(.5, .5, 1, 14);
const material = (color, options = {}) => new T.MeshStandardMaterial({ color, ...options });

function piece(parent, geometry, finish, size, at) {
  const mesh = new T.Mesh(geometry, finish);
  mesh.scale.fromArray(size);
  mesh.position.fromArray(at);
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function contactShadow() {
  const shadowMap = canvasTexture(128, 128, ctx => {
    const gradient = ctx.createRadialGradient(64, 64, 6, 64, 64, 64);
    gradient.addColorStop(0, "#0b1520");
    gradient.addColorStop(.51, "#0b15206b");
    gradient.addColorStop(1, "#0b152000");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  });
  return new T.MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false, opacity: .88, polygonOffset: true, polygonOffsetFactor: -1 });
}

const shade = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
function shadow(parent, finish, w, d) {
  const mesh = new T.Mesh(shade, finish);
  mesh.scale.set(w, 1, d);
  mesh.position.y = .018;
  parent.add(mesh);
}

function addMarker(parent, color, radius, hole, alpha = 1) {
  const geometry = new T.RingGeometry(hole, radius, 64).rotateX(-Math.PI / 2);
  const material = new T.MeshBasicMaterial({ color, transparent: true, opacity: alpha, depthWrite: false, side: T.DoubleSide });
  const marker = new T.Mesh(geometry, material);
  marker.position.y = .019;
  parent.add(marker);
  return marker;
}

function addMarkLabel(parent) {
  const map = canvasTexture(256, 92, ctx => {
    ctx.fillStyle = "#132825";
    ctx.fillRect(0, 0, 256, 92);
    ctx.strokeStyle = "#a0f6cf";
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 88);
    ctx.fillStyle = "#9ef0c7";
    ctx.beginPath();
    ctx.arc(29, 46, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = "800 29px monospace";
    ctx.fillText("STOCKTRACE", 50, 56);
  });
  const label = new T.Sprite(new T.SpriteMaterial({ map, transparent: true }));
  label.position.set(0, 2.05, 0);
  label.scale.set(6.5, 2.32, 1);
  parent.add(label);
  return label;
}

function fallbackCart(parent) {
  const shape = new T.Group();
  const shell = material(0x496c64, { roughness: .56 });
  const top = material(0xa9b9af, { roughness: .58 });
  const wheel = material(0x172423);
  piece(shape, box, shell, [.77, .20, .57], [0, .21, 0]);
  piece(shape, box, top, [.63, .07, .50], [0, .345, 0]);
  for (const x of [-.238, .238]) for (const z of [-.252, .252]) {
    const tire = piece(shape, cylinder, wheel, [.19, .095, .19], [x, .103, z]);
    tire.rotation.x = Math.PI / 2;
  }
  parent.add(shape);
  return shape;
}

async function cartVisual(parent, shadeMaterial) {
  const group = new T.Group();
  parent.add(group);
  shadow(group, shadeMaterial, .81, 1.06);
  const anchor = new T.Group();
  group.add(anchor);
  const placeholder = fallbackCart(anchor);
  const pivots = [];
  let modelSource = "Procedural fallback";
  try {
    const model = (await new GLTFLoader().loadAsync("/cad/web/mini_cart.glb")).scene;
    model.scale.setScalar(2.6);
    model.rotation.y = -Math.PI / 2;
    anchor.add(model);
    anchor.remove(placeholder);
    placeholder.traverse(node => { if (node.material) node.material.dispose(); });
    modelSource = "Repository mini-cart mesh";
    model.traverse(object => {
      if (!object.isMesh) return;
      object.receiveShadow = true;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const finish of materials) {
        if (!finish) continue;
        if (/^wheel_/i.test(object.name)) finish.color.setHex(0x262a2c);
        if (object.name === "tub") finish.color.setHex(0x394852);
        if (/^tote_/i.test(object.name)) finish.color.setHex(0x7e978f);
        // Preserve the CAD mesh while giving the close-up hardware a readable
        // industrial finish under the store rig.
        if (/^(deck|tub|handle|platform|spacer)/i.test(object.name)) {
          finish.roughness = Math.min(finish.roughness ?? .5, .42);
          finish.metalness = Math.max(finish.metalness ?? 0, .48);
        } else if (/^wheel_/i.test(object.name)) {
          finish.roughness = Math.max(finish.roughness ?? .7, .82);
        } else if (/^tote_/i.test(object.name)) {
          finish.roughness = Math.max(finish.roughness ?? .7, .68);
        }
      }
      if (/^wheel_/.test(object.name) && object.geometry?.attributes.position) {
        object.geometry = object.geometry.clone();
        object.geometry.computeBoundingBox();
        const center = object.geometry.boundingBox.getCenter(new T.Vector3());
        object.geometry.translate(-center.x, -center.y, -center.z);
        object.position.add(center);
        pivots.push(object);
      }
    });
  } catch {
    // A locally cached or remounted scene can still render a route with the fallback mesh.
  }

  const mast = material(0x405158, { roughness: .39, metalness: .46 });
  const rubber = material(0x242d31, { roughness: .83 });
  const rounded = new RoundedBoxGeometry(1, 1, 1, 2, .10);
  for (const side of [-1,1]) {
    piece(anchor, rounded, rubber, [.355,.037,.033], [0,.082,side*.271]);
  }
  const rail = material(0xffffff,{roughness:.53,map:canvasTexture(640,96,ctx => {
    ctx.fillStyle = "#26333b"; ctx.fillRect(0,0,640,96);
    ctx.fillStyle = "#edb74d";
    for (let i=-1;i<4;i++) {
      ctx.beginPath(); ctx.moveTo(20+i*23,82); ctx.lineTo(49+i*23,14);
      ctx.lineTo(60+i*23,14); ctx.lineTo(31+i*23,82); ctx.fill();
    }
    ctx.fillStyle = "#e8eee9"; ctx.font = "bold 41px Arial"; ctx.fillText("STOCKTRACE",136,62);
    ctx.fillStyle = "#7fd2b3"; ctx.fillRect(466,17,2,60); ctx.font = "bold 23px monospace";
    ctx.fillText("ST / 01",494,57);
  })});
  const railFace = new T.PlaneGeometry(.47,.066);
  for (const side of [-1,1]) {
    piece(anchor, box, mast, [.018,.069,.48], [side*.181,.115,0]);
    const face = new T.Mesh(railFace, rail);
    face.rotation.y = side*Math.PI/2; face.position.set(side*.1905,.115,0);
    anchor.add(face);
  }
  piece(anchor, box, mast, [.068, .54, .055], [.04, .51, .28]);
  const cablePath = new T.CatmullRomCurve3([
    new T.Vector3(.09, .75, .251), new T.Vector3(.089, .68, .246),
    new T.Vector3(.085, .35, .246), new T.Vector3(.065, .255, .209),
  ]);
  const cable = new T.Mesh(new T.TubeGeometry(cablePath, 12, .008, 6, false), material(0x252b2c, { roughness: .82 }));
  anchor.add(cable);
  const scannerHead = new T.Group();
  scannerHead.position.set(.04, .797, .29);
  anchor.add(scannerHead);
  piece(scannerHead, rounded, rubber, [.18, .106, .11], [0, 0, 0]);
  const shellMap = canvasTexture(384, 192, ctx => {
    ctx.fillStyle = "#24343c"; ctx.fillRect(0,0,384,192);
    ctx.fillStyle = "#63d7b2"; ctx.fillRect(21,21,8,150);
    ctx.fillStyle = "#f2f3e8"; ctx.font = "bold 71px Arial"; ctx.fillText("ST–01",47,104);
    ctx.fillStyle = "#adc6c6"; ctx.font = "bold 22px Arial"; ctx.fillText("OPTICAL SCANNER",49,148);
    ctx.fillStyle = "#0e1b23";
    for (let i=0;i<4;i++) ctx.fillRect(302,43+i*25,56,9);
  });
  const badge = new T.Mesh(new T.PlaneGeometry(.169,.092), material(0xffffff,{map:shellMap, roughness:.52}));
  badge.position.z = -.0555;
  badge.rotation.y = Math.PI;
  scannerHead.add(badge);
  const lens = material(0x334b48, { emissive: 0x72e2be, emissiveIntensity: .48, roughness: .17, metalness: .27 });
  const glass = piece(scannerHead, sphere, lens, [.07, .066, .026], [0, -.001, .066]);
  const lensMount = new T.Object3D();
  lensMount.position.copy(glass.position);
  lensMount.position.z += glass.scale.z / 2 + .002;
  scannerHead.add(lensMount);
  const lamp = material(0x74e0b4, { emissive: 0x41d4a1, emissiveIntensity: .58, roughness: .36 });
  piece(anchor, cylinder, lamp, [.078, .050, .078], [-.057, .384, .26]);
  const cargoSlot = new T.Group();
  cargoSlot.visible = false;
  cargoSlot.position.set(.02, .262, .12);
  anchor.add(cargoSlot);
  return { group, pivots, lens, lensMount, lamp, scannerHead, cargoSlot, modelSource };
}

function obstacleVisual(scene, shadeMaterial) {
  const group = new T.Group();
  scene.add(group);
  shadow(group, shadeMaterial, 2.13, 2.13);
  const timber = material(0x886b4a, { roughness: .96 });
  const carton = material(0xbb9c65, { roughness: .93 });
  const tape = material(0xe6c788, { roughness: .76 });
  const blob = addMarker(group, gold, .75, .695, .76);
  blob.position.y = .02;
  for (const x of [-.34, 0, .34]) piece(group, box, timber, [.097, .071, .79], [x, .046, 0]);
  for (const z of [-.29, 0, .29]) piece(group, box, timber, [.78, .048, .146], [0, .1, z]);
  piece(group, box, carton, [.662, .363, .61], [-.02, .305, .012]);
  piece(group, box, carton, [.358, .315, .455], [.077, .635, -.025]).rotation.y = -.11;
  piece(group, box, tape, [.08, .009, .594], [-.02, .489, .012]);
  piece(group, box, tape, [.065, .011, .451], [.077, .793, -.025]).rotation.y = -.11;
  group.visible = false;
  return group;
}

const maxRoute = 6144;
function track(scene, color, size, alpha) {
  const geometry = new T.PlaneGeometry(size, size).rotateX(-Math.PI / 2).rotateY(Math.PI / 4);
  const material = new T.MeshBasicMaterial({ color, transparent: true, opacity: alpha, depthWrite: false, side: T.DoubleSide });
  const markers = new T.InstancedMesh(geometry, material, maxRoute);
  markers.count = 0;
  markers.frustumCulled = false;
  markers.instanceMatrix.setUsage(T.DynamicDrawUsage);
  scene.add(markers);
  const matrix = new T.Matrix4();
  const point = (x, z, i) => markers.setMatrixAt(i, matrix.makeTranslation(x, .024, z));
  return {
    update(points, step) {
      const start = markers.count;
      let next = 0;
      let unused = 0;
      for (let i = 1; i < points.length && next < maxRoute; i++) {
        const [x, z] = points[i - 1];
        const [nx, nz] = points[i];
        const distance = Math.hypot(x - nx, z - nz);
        if (!distance) continue;
        for (let j = unused; j < distance && next < maxRoute; j += step) {
          point(T.MathUtils.lerp(x, nx, j / distance), T.MathUtils.lerp(z, nz, j / distance), next++);
          unused = j + step;
        }
        unused = Math.max(0, unused - distance);
      }
      markers.count = next;
      if (next || start) markers.instanceMatrix.needsUpdate = true;
    },
  };
}

function addSweep(scene) {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(new Float32Array(18), 3).setUsage(T.DynamicDrawUsage));
  const material = new T.MeshBasicMaterial({
    color: mint, transparent: true, opacity: .115, side: T.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
  });
  const field = new T.Mesh(geometry, material);
  field.frustumCulled = false;
  scene.add(field);
  const beamGeo = new T.BufferGeometry();
  beamGeo.setAttribute("position", new T.BufferAttribute(new Float32Array(6), 3).setUsage(T.DynamicDrawUsage));
  const beam = new T.Line(beamGeo, new T.LineBasicMaterial({ color: mint, transparent: true, opacity: .66 }));
  beam.frustumCulled = false;
  scene.add(beam);
  return {
    update(group, kind, phase, arc, target) {
      const ground = ["floor", "path", "hold"].includes(kind);
      field.visible = ground || kind === "shelf" || kind === "stock";
      beam.visible = field.visible;
      if (!field.visible) return;
      const base = group.position;
      const heading = group.rotation.y;
      const max = kind === "floor" ? 3.5 : ground ? Math.min(3.8, arc ?? 3.8) : kind === "stock" ? 2.82 : 3.9;
      let bearing = heading;
      if (!ground && target) {
        const dx = target[0] - base.x;
        const dz = target[1] - base.z;
        if (Math.hypot(dx, dz) > .2) bearing = Math.atan2(dx, dz);
      }
      const left = bearing - .29;
      const right = bearing + .29;
      const x = base.x, z = base.z, y = ground ? .034 : .75;
      const startY = ground ? .035 : .78;
      const p = geometry.attributes.position;
      p.setXYZ(0, x, startY, z);
      p.setXYZ(1, x + Math.sin(left) * max, y, z + Math.cos(left) * max);
      p.setXYZ(2, x + Math.sin(bearing) * max, y, z + Math.cos(bearing) * max);
      p.setXYZ(3, x, startY, z);
      p.setXYZ(4, x + Math.sin(bearing) * max, y, z + Math.cos(bearing) * max);
      p.setXYZ(5, x + Math.sin(right) * max, y, z + Math.cos(right) * max);
      p.needsUpdate = true;
      const sweep = bearing + Math.sin(phase * 9) * .25;
      const a = beamGeo.attributes.position;
      a.setXYZ(0, x, startY + .01, z);
      a.setXYZ(1, x + Math.sin(sweep) * max, y + .01, z + Math.cos(sweep) * max);
      a.needsUpdate = true;
      material.color.setHex(kind === "hold" ? gold : mint);
      beam.material.color.setHex(kind === "hold" ? gold : mint);
    },
  };
}

function resolveZone(zone) {
  if (Array.isArray(zone)) return { at: zone, extent: 7.6 };
  const target = [...DEPARTMENTS, ...AISLES].find(entry => entry.id === zone);
  if (!target) return null;
  const [x, z, w, d] = target.rect;
  if (target.number) return { at: [x + w / 2, z + d / 2], extent: Math.max(w * .79, d) };
  return { at: [x + w / 2, z + d / 2], extent: Math.max(w, d) };
}

export function placeLensCamera(camera, mount) {
  mount.getWorldPosition(camera.position);
  // The scanner looks out along local +Z and a Three.js camera looks along −Z.
  mount.getWorldQuaternion(camera.quaternion).multiply(cameraForward);
}

function overviewNear(distance) {
  // Keep millimeter-offset floor markings separate at full-store orbit distances.
  return Math.max(.10, distance * .022);
}

export function frameStoreOverview(camera) {
  const [x, z, w, d] = FLOOR.bounds;
  const center = new T.Vector3(x + w / 2, .20, z + d / 2);
  const projection = new T.Vector3();
  const perimeter = [...FLOOR.outline, ...FLOOR.stockroom];
  camera.updateProjectionMatrix();
  const halfFov = Math.tan(T.MathUtils.degToRad(camera.fov / 2));
  let distance = Math.max(d * .54, w * .53 / camera.aspect) / halfFov;
  for (let i = 0; i < 6; i++) {
    camera.position.copy(center).addScaledVector(overviewDirection, distance);
    camera.lookAt(center);
    camera.updateMatrixWorld();
    let bound = 1;
    for (const [x, z] of perimeter) {
      projection.set(x, 1.2, z).project(camera);
      bound = Math.max(bound, Math.abs(projection.x) / .94, Math.abs(projection.y) / .90);
    }
    if (bound <= 1.001) break;
    distance *= Math.min(1.4, bound * 1.02);
  }
  camera.position.copy(center).addScaledVector(overviewDirection, distance);
  const maxDistance = Math.max(275, distance * 1.2);
  camera.near = overviewNear(distance);
  camera.far = Math.max(420, maxDistance + Math.hypot(w, d));
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return { center, maxDistance };
}

function unobstructedLength(subject, eye, obstacles) {
  boom.origin.copy(subject);
  boom.direction.subVectors(eye, subject);
  const length = boom.direction.length();
  boom.direction.normalize();
  let visible = length;
  for (const obstacle of obstacles) {
    if (obstacle.containsPoint(subject)) continue;
    const hit = obstacle.isBox3 ? boom.intersectBox(obstacle, boomHit) : obstacle.intersectRay(boom, boomHit);
    if (!hit) continue;
    visible = Math.min(visible, Math.max(.045, boomHit.distanceTo(subject) - .15));
  }
  return visible;
}

export function clearFollowBoom(eye, subject, obstacles = followObstructions) {
  let visible = unobstructedLength(subject, eye, obstacles);
  const length = eye.distanceTo(subject);
  if (visible < 1.55 && visible < length) {
    eye.y = Math.max(3.20, eye.y);
    visible = unobstructedLength(subject, eye, obstacles);
    if (visible < 1.0) {
      // In a narrow bay, keep a view of the cart from above the shelf ends.
      eye.set(subject.x + .12, Math.max(2.95, eye.y), subject.z);
      visible = unobstructedLength(subject, eye, obstacles);
    }
  }
  eye.copy(subject).addScaledVector(boom.direction, visible);
}

function productDisplays(scene, robot, furniture) {
  const prototypes = new Map();
  const delivered = new T.Group();
  const floor = new T.Group();
  const inTransfer = new T.Group();
  const mechanism = new T.Group();
  const joints = new T.Group();
  scene.add(delivered, floor, inTransfer, mechanism);
  mechanism.add(joints);
  const chrome = material(0x8a9ca9, { roughness: .31, metalness: .52 });
  const actuator = material(0x344960, { roughness: .43, metalness: .36 });
  const segment = [piece(mechanism, cylinder, actuator, [.077, 1, .077], [0, 0, 0]),
    piece(mechanism, cylinder, chrome, [.048, 1, .048], [0, 0, 0])];
  const gripper = material(0x1c333d, { roughness: .55 });
  for (const x of [-.13, .13]) piece(joints, box, gripper, [.025, .137, .077], [x, .205, 0]);
  piece(joints, box, chrome, [.285, .040, .073], [0, .286, 0]);
  const slot = new T.Vector3(), from = new T.Vector3(), to = new T.Vector3();
  const origin = new T.Vector3(), elbow = new T.Vector3(), tip = new T.Vector3();
  const direction = new T.Vector3(), upright = new T.Vector3(0, 1, 0);
  let floorItems;

  function use(group, itemId, label, layer = 0, assetId = null) {
    const key = assetId ? `asset-${assetId}` : itemId ?? "unknown";
    if (group.userData.displayedItem === key) return;
    if (!prototypes.has(key)) prototypes.set(key, assetId ? createContainerSample(assetId, label) : createProductSample(key, label));
    const prop = prototypes.get(key).clone();
    prop.traverse(object => object.layers.set(layer));
    group.clear();
    group.add(prop);
    group.userData.displayedItem = key;
  }

  function holdingBeam(mesh, start, end) {
    direction.subVectors(end, start);
    mesh.scale.y = direction.length();
    mesh.position.copy(start).lerp(end, .5);
    if (mesh.scale.y > .001) mesh.quaternion.setFromUnitVectors(upright, direction.normalize());
  }

  return {
    update(state, fraction) {
      const transfer = state.transfer;
      const { cargo } = state;
      robot.cargoSlot.visible = !transfer && cargo?.status === "carrying";
      if (robot.cargoSlot.visible) use(robot.cargoSlot, cargo.itemId, cargo.label, cartLayer, cargo.assetId);
      if (state.floorItems !== floorItems) {
        floorItems = state.floorItems;
        floor.clear();
        for (const item of floorItems ?? []) {
          const group = new T.Group();
          use(group, item.itemId, item.label);
          group.userData.at = item.position;
          group.position.set(item.position[0], .018, item.position[1]);
          group.rotation.y = (item.position[0] + item.position[1]) * .27;
          floor.add(group);
        }
      }
      for (const prop of floor.children) {
        prop.visible = !transfer?.fromFloor || Math.hypot(prop.userData.at[0] - transfer.fromFloor[0], prop.userData.at[1] - transfer.fromFloor[1]) > .12;
      }
      const recipient = state.actors?.coworker;
      delivered.visible = cargo?.status === "delivered" && Boolean(recipient);
      if (delivered.visible) {
        use(delivered, cargo.itemId, cargo.label, 0, cargo.assetId);
        delivered.position.set(recipient.position[0] - .22, .025, recipient.position[1] + .22);
      }

      inTransfer.visible = mechanism.visible = Boolean(transfer);
      if (!transfer) return;
      use(inTransfer, transfer.itemId, transfer.label);
      const angle = robot.group.rotation.y;
      const cart = robot.group.position;
      robot.cargoSlot.getWorldPosition(slot);
      const facing = furniture.getFacing(transfer.originZoneId, transfer.itemId, transfer.originSlot);
      const shelf = transfer.slotPosition ? origin.fromArray(transfer.slotPosition)
        : facing ?? origin.set(cart.x + Math.sin(angle) * 1.12, 1.12, cart.z + Math.cos(angle) * 1.12);
      if (transfer.fromFloor) {
        from.set(transfer.fromFloor[0], .018, transfer.fromFloor[1]);
        to.copy(slot);
      } else if (transfer.toFloor) {
        from.copy(slot);
        to.set(transfer.toFloor[0], .018, transfer.toFloor[1]);
      } else if (state.phaseKind === "restore") {
        from.copy(slot);
        to.copy(shelf);
      } else {
        from.copy(shelf);
        to.copy(slot);
      }
      const progress = T.MathUtils.smoothstep(fraction, .03, .94);
      inTransfer.position.copy(from).lerp(to, progress);
      inTransfer.position.y += Math.sin(progress * Math.PI) * .26;
      inTransfer.rotation.y = angle * (state.phaseKind === "restore" ? 1 - progress : progress);
      joints.position.copy(inTransfer.position);
      joints.rotation.y = inTransfer.rotation.y;
      origin.set(cart.x + Math.sin(angle) * .28, .44, cart.z + Math.cos(angle) * .28);
      tip.copy(inTransfer.position);
      tip.y += .307;
      elbow.copy(origin).lerp(tip, .48);
      elbow.y = Math.max(origin.y, tip.y) + .13;
      holdingBeam(segment[0], origin, elbow);
      holdingBeam(segment[1], elbow, tip);
    },
  };
}

export async function createStoreScene(canvas) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
  const gl = renderer.getContext();
  const diagnostics = gl.getExtension("WEBGL_debug_renderer_info");
  const device = diagnostics ? gl.getParameter(diagnostics.UNMASKED_RENDERER_WEBGL) : "";
  const constrained = /swiftshader|llvmpipe|softpipe|software|v3d/i.test(device) ||
    (globalThis.navigator?.hardwareConcurrency ?? 8) <= 4;
  const ratioCeiling = Math.min(globalThis.devicePixelRatio || 1, constrained ? 1 : 1.6);
  const budget = constrained ? 452_000 : 1_670_000;
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  // ACES keeps bright fluorescent panels and white packaging from clipping;
  // the practical rig supplies the perceived brightness instead of exposure.
  renderer.toneMappingExposure = constrained ? 1.00 : .98;
  renderer.shadowMap.enabled = !constrained;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const [fx, fz, fw, fd] = FLOOR.bounds;
  const centerX = fx + fw / 2;
  const centerZ = fz + fd / 2;
  const scene = new T.Scene();
  scene.background = new T.Color(0xaebec5);
  // A compact neutral retail environment gives the metal rails and cart a
  // stable softbox reflection, without adding runtime lights or draw calls.
  let environmentTexture = null;
  if (!constrained) {
    const pmrem = new PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    environmentTexture = pmrem.fromScene(room, .04).texture;
    room.dispose();
    scene.environment = environmentTexture;
    scene.environmentIntensity = .48;
    pmrem.dispose();
  }
  const lighting = installSceneLighting(scene, FLOOR.bounds, constrained);
  buildSite(scene, centerX, centerZ, constrained);
  const shadeMaterial = contactShadow();
  const furniture = buildFixtures(scene, constrained);
  const architecture = addRetailArchitecture(scene, constrained);
  const staff = createRetailStaff(scene, shadeMaterial, constrained);
  const robot = await cartVisual(scene, shadeMaterial);
  const { group } = robot;
  const products = productDisplays(scene, robot, furniture);
  const ring = addMarker(group, mint, .65, .585, .93);
  const pulse = addMarker(group, mint, .88, .852, .85);
  const pin = addMarkLabel(group);
  // All exterior views see the cart, including its contact shadow and tracking markers.
  group.traverse(object => object.layers.set(cartLayer));
  const endpoint = addMarker(scene, 0xd2e6af, 1.14, 1.06, .92);
  const planned = track(scene, 0x158176, .34, .95);
  const visited = track(scene, 0x40634f, .132, .59);
  const people = ["customer", "coworker"].map(role => [role, createStorePerson(scene, shadeMaterial, role)]);
  const occupied = [];
  const pallet = obstacleVisual(scene, shadeMaterial);
  const scanner = addSweep(scene);

  const orbit = new T.PerspectiveCamera(42, 1, .10, 420);
  const map = new T.OrthographicCamera(-1, 1, 1, -1, .1, 333);
  map.position.set(centerX, 126, centerZ);
  map.up.set(0, 0, -1);
  map.lookAt(centerX, 0, centerZ);
  const chase = new T.PerspectiveCamera(58, 1, .10, 240);
  const onboard = new T.PerspectiveCamera(57, 1, .024, 240);
  for (const camera of [orbit, map, chase]) camera.layers.enable(cartLayer);
  const controls = new OrbitControls(orbit, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = .12;
  controls.rotateSpeed = .77;
  controls.zoomSpeed = .88;
  controls.keyPanSpeed = 9;
  controls.minDistance = 1.35;
  controls.maxDistance = 275;
  controls.maxPolarAngle = Math.PI / 2.07;
  controls.minPolarAngle = .055;
  controls.zoomToCursor = true;
  controls.listenToKeyEvents(canvas);
  const planControls = new OrbitControls(map, canvas);
  planControls.target.set(centerX, 0, centerZ);
  planControls.enabled = false;
  planControls.enableRotate = false;
  planControls.enableDamping = true;
  planControls.dampingFactor = .16;
  planControls.minZoom = .6;
  planControls.maxZoom = 5.8;
  planControls.screenSpacePanning = true;
  planControls.mouseButtons.LEFT = T.MOUSE.PAN;
  planControls.touches.ONE = T.TOUCH.PAN;
  planControls.listenToKeyEvents(canvas);
  planControls.update();
  const chaseTarget = new T.Vector3();
  const chaseLook = new T.Vector3();
  const preferredEye = new T.Vector3();
  const preferredLook = new T.Vector3();
  const lensWorldPosition = new T.Vector3();
  const lensWorldRotation = new T.Quaternion();
  const zoomTo = new T.Vector3();
  const zoomAt = new T.Vector3();
  const prev = new T.Vector3();
  const facing = new T.Vector3();
  const side = new T.Vector3();
  const chaseSubject = new T.Vector3();
  let mode = "overview";
  let width = 0, height = 0, pixelRatio = 1;
  let followReady = false;
  let orbitMoving = false, overviewAtHome = true, needsRedraw = true;
  let lastRoute, lastTo, lastTrail, lastTrailSize = 0;
  let lastScenario;
  let angle = 0;
  let initialized = false;
  let previousElapsed, previousState, previousPhase, previousFocus;
  let mediaRevision = -1;

  function resetOverview() {
    const { center, maxDistance } = frameStoreOverview(orbit);
    controls.maxDistance = maxDistance;
    controls.target.copy(center);
    controls.update();
    orbitMoving = false;
    overviewAtHome = true;
    needsRedraw = true;
  }

  function setCamera(next) {
    if (!["overview", "map", "follow", "onboard"].includes(next) || mode === next) return;
    mode = next;
    architecture.setCamera(mode);
    furniture.setCamera(mode);
    lighting.setCamera(mode);
    needsRedraw = true;
    controls.enabled = mode === "overview";
    planControls.enabled = mode === "map";
    followReady = false;
  }

  function focus(zone) {
    const frame = resolveZone(zone);
    if (!frame) {
      resetOverview();
      return false;
    }
    setCamera("overview");
    const [x, z] = frame.at;
    zoomAt.set(x, .24, z);
    zoomTo.copy(zoomAt).addScaledVector(overviewDirection, Math.max(9.8, frame.extent * 2.17));
    orbitMoving = true;
    overviewAtHome = false;
    return true;
  }

  controls.addEventListener("change", () => { needsRedraw = true; });
  planControls.addEventListener("change", () => { needsRedraw = true; });
  controls.addEventListener("start", () => { orbitMoving = false; overviewAtHome = false; });
  resetOverview();

  function size() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h || w === width && h === height) return;
    width = w;
    height = h;
    const aspect = w / h;
    pixelRatio = Math.min(ratioCeiling, Math.sqrt(budget / (w * h)));
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(w, h, false);
    needsRedraw = true;
    for (const camera of [orbit, chase, onboard]) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
    const halfHeight = Math.max(fd * .553, fw * .535 / aspect);
    Object.assign(map, { left: -halfHeight * aspect, right: halfHeight * aspect, top: halfHeight, bottom: -halfHeight });
    map.updateProjectionMatrix();
    if (overviewAtHome) resetOverview();
  }

  function render(state, fraction = 0, dt = 1 / 30) {
    if (!state) return;
    size();
    if (!width || !height) return;
    const ms = state.elapsed ?? 0;
    const elapsed = ms / 1000;
    const step = Math.min(.24, Math.max(.001, dt));
    const [x, z] = state.from ?? state.position ?? WAYPOINTS.dock;
    const [tx, tz] = state.to ?? state.position ?? WAYPOINTS.dock;
    const t = T.MathUtils.clamp(fraction, 0, 1);
    const newPose = !initialized || state !== previousState || ms < previousElapsed;
    prev.copy(group.position);
    group.position.set(T.MathUtils.lerp(x, tx, t), .012, T.MathUtils.lerp(z, tz, t));
    const heading = state.heading ?? 0;
    if (newPose) {
      angle = heading;
      prev.copy(group.position);
      followReady = false;
    }
    const a = Math.atan2(Math.sin(heading - angle), Math.cos(heading - angle));
    angle += Math.abs(a) <= .001 ? a : a * (1 - Math.exp(-step * 9.5));
    group.rotation.y = angle;
    const travel = prev.distanceTo(group.position);
    const roll = -((state.travelled ?? 0) + Math.hypot(tx - x, tz - z) * t) / (.015 * 2.6);
    for (const wheel of robot.pivots) wheel.rotation.z = roll;
    const scenarioChanged = state.scenario !== lastScenario;
    lastScenario = state.scenario;
    furniture.setInventory(lastScenario, state.shelfVacancies, state.transfer, state.phaseKind, state.worldInventory);
    const pitch = T.MathUtils.clamp(((state.hardware?.servoUs ?? 1500) - 1500) / 300, -1, 1) * .52;
    const pitchError = pitch - robot.scannerHead.rotation.x;
    const headMoving = Math.abs(pitchError) > .001;
    robot.scannerHead.rotation.x += newPose || !headMoving ? pitchError : pitchError * (1 - Math.exp(-step * 12));
    products.update(state, t);
    const phase = state.phaseKind;
    const glow = phase === "hold" ? gold : mint;
    robot.lamp.emissive.setHex(glow);
    robot.lamp.emissiveIntensity = phase === "hold" ? .6 + Math.sin(elapsed * 6.5) * .3 : phase === "travel" ? .44 : .95;
    robot.lens.emissiveIntensity = ["floor", "path", "shelf", "stock"].includes(phase) ? 1.3 : .37;
    const overview = mode === "overview" || mode === "map";
    ring.visible = overview;
    pulse.visible = overview;
    pin.visible = overview;
    const pinScale = mode === "overview" ? T.MathUtils.clamp(orbit.position.distanceTo(group.position) / 26, 1.06, 6.1) : 6.1 / map.zoom;
    pin.scale.set(pinScale, pinScale * .359, 1);
    ring.scale.set(overview ? 1.58 : 1, 1, overview ? 1.58 : 1);
    const beat = 1.18 + ((elapsed * 1.2) % 1) * .7;
    pulse.scale.set(beat, 1, beat);
    pulse.material.opacity = (1.87 - beat) * .7;
    ring.material.color.setHex(glow);
    if (state.focus?.position) {
      endpoint.position.set(state.focus.position[0], .022, state.focus.position[1]);
      endpoint.visible = overview && !state.done;
    } else endpoint.visible = false;

    if (state.route !== lastRoute || state.to !== lastTo) {
      lastRoute = state.route;
      lastTo = state.to;
      planned.update([[tx, tz], ...(lastRoute ?? [])], .57);
    }
    if (state.trail !== lastTrail || (state.trail?.length ?? 0) !== lastTrailSize) {
      lastTrail = state.trail;
      lastTrailSize = state.trail?.length ?? 0;
      visited.update(lastTrail ?? [], .91);
    }

    pallet.visible = Boolean(state.obstacle);
    if (pallet.visible) pallet.position.set(state.obstacle[0], 0, state.obstacle[1]);
    const scanTarget = state.focus?.id?.startsWith("aisle-")
      ? AISLES.find(aisle => aisle.id === state.focus.id)?.rect
      : null;
    const sensorPoint = state.focus?.scanPoint ?? (scanTarget ? [scanTarget[0] + scanTarget[2] / 2, scanTarget[1] + scanTarget[3] / 2] : state.focus?.position);
    scanner.update(group, phase, elapsed, state.pathEvidence?.rangeM, sensorPoint);

    let camera = orbit;
    let cameraMoving = false;
    if (mode === "overview") {
      if (orbitMoving) {
        const lerp = 1 - Math.exp(-step * 5.4);
        orbit.position.lerp(zoomTo, lerp);
        controls.target.lerp(zoomAt, lerp);
        if (orbit.position.distanceToSquared(zoomTo) < .0003) orbitMoving = false;
      }
      controls.update();
      const near = overviewNear(orbit.position.distanceTo(controls.target));
      if (Math.abs(orbit.near - near) > .005) {
        orbit.near = near;
        orbit.updateProjectionMatrix();
      }
    } else if (mode === "map") {
      camera = map;
      planControls.update();
    } else if (mode === "onboard") {
      camera = onboard;
      lensWorldPosition.copy(camera.position);
      lensWorldRotation.copy(camera.quaternion);
      placeLensCamera(camera, robot.lensMount);
      cameraMoving = camera.position.distanceToSquared(lensWorldPosition) > .000001 ||
        camera.quaternion.angleTo(lensWorldRotation) > .001;
    } else {
      camera = chase;
      facing.set(Math.sin(angle), 0, Math.cos(angle));
      side.set(facing.z, 0, -facing.x);
      const briefing = phase === "briefing";
      const behind = briefing ? -1.82 : -3.45;
      const shoulder = briefing ? 2.46 : 1.15;
      preferredEye.copy(group.position).addScaledVector(facing, behind).addScaledVector(side, shoulder);
      preferredEye.y = briefing ? 1.08 : 1.65;
      chaseSubject.set(group.position.x, .55, group.position.z);
      clearFollowBoom(preferredEye, chaseSubject);
      let distanceToCart = preferredEye.distanceTo(chaseSubject);
      if (distanceToCart < 2.65) {
        // An aisle obstruction can shorten the chase boom. Prefer the raised
        // angle when it gives the cart and its wheels more room in the frame.
        preferredLook.copy(group.position).addScaledVector(facing, behind).addScaledVector(side, shoulder);
        preferredLook.y = 2.83;
        clearFollowBoom(preferredLook, chaseSubject);
        const raisedDistance = preferredLook.distanceTo(chaseSubject);
        if (raisedDistance > distanceToCart + .12) {
          preferredEye.copy(preferredLook);
          distanceToCart = raisedDistance;
        }
      }
      const moving = x !== tx || z !== tz;
      const room = T.MathUtils.clamp((distanceToCart - 1.35) / 2.6, 0, 1);
      const lead = Math.min(moving ? 1.33 : .86, distanceToCart * .34) * (.35 + .65 * room);
      preferredLook.copy(group.position).addScaledVector(facing, lead);
      preferredLook.y = T.MathUtils.lerp(.58, .93, room);
      cameraMoving = !followReady || chaseTarget.distanceToSquared(preferredEye) > .0002 ||
        chaseLook.distanceToSquared(preferredLook) > .0002;
      chaseTarget.lerp(preferredEye, followReady ? 1 - Math.exp(-step * (travel > .44 ? 11 : 6.8)) : 1);
      chaseLook.lerp(preferredLook, followReady ? 1 - Math.exp(-step * 9) : 1);
      if (followReady && cameraMoving) clearFollowBoom(chaseTarget, chaseSubject);
      camera.position.copy(chaseTarget);
      camera.lookAt(chaseLook);
      followReady = true;
    }
    const changing = state !== previousState || ms !== previousElapsed || phase !== previousPhase
      || state.focus !== previousFocus || travel > .0002 || Math.abs(a) > .002 || headMoving || (mode === "overview" && orbitMoving);
    const eye = mode === "map" ? null : camera.position;
    occupied.length = 0;
    for (const [role, person] of people) {
      person.update(mode === "map" ? null : state.actors?.[role], group.position, eye, elapsed, phase);
      if (person.position) occupied.push(person.position);
    }
    const staffMoved = staff.update(step, mode, group.position, state.obstacle, eye, occupied);
    if (!initialized || changing || needsRedraw || cameraMoving || scenarioChanged || staffMoved || mediaRevision !== architecture.revision) {
      lighting.update(camera);
      renderer.render(scene, camera);
      mediaRevision = architecture.revision;
      needsRedraw = false;
    }
    previousElapsed = ms;
    previousState = state;
    previousPhase = phase;
    previousFocus = state.focus;
    initialized = true;
  }

  return {
    render, setCamera, focus, modelSource: robot.modelSource,
    stats() {
      const { calls, triangles } = renderer.info.render;
      return { drawCalls: calls, triangles, pixelRatio, staff: staff.count, tier: constrained ? "constrained" : "standard" };
    },
    dispose() {
      controls.stopListenToKeyEvents();
      planControls.stopListenToKeyEvents();
      controls.dispose();
      planControls.dispose();
      const resources = new Set();
      scene.traverse(object => {
        if (object.geometry) resources.add(object.geometry);
        if (!object.material) return;
        for (const surface of Array.isArray(object.material) ? object.material : [object.material]) {
          for (const value of Object.values(surface)) if (value?.isTexture) resources.add(value);
          resources.add(surface);
        }
      });
      for (const disposable of resources) disposable.dispose();
      environmentTexture?.dispose();
      renderer.dispose();
    },
  };
}
