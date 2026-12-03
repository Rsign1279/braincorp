import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { FIXTURES, floorContains, WALLS, WAYPOINTS } from "./layout.js";
import { planStoreRoute } from "./mission.js";

const shifts = [
  ["produce", "grocery", "dock"],
  ["entranceWest", "customer", "checkout"],
  ["electronics", "hardware", "health"],
  ["associate", "hardware", "garden"],
  ["checkout", "entranceEast", "health"],
  ["stockroom", "dock", "crossAisle"],
  ["crossAisle", "produce", "customer"],
  ["electronics", "checkout", "associate"],
  ["health", "garden", "associate"],
  ["grocery", "electronics", "dock"],
  ["entranceWest", "produce", "customer"],
  ["entranceEast", "associate", "checkout"],
];

function buildLoop(names) {
  const points = [], distances = [];
  let metres = 0;
  for (let i = 0; i < names.length; i++) {
    const start = WAYPOINTS[names[i]];
    const end = WAYPOINTS[names[(i + 1) % names.length]];
    const route = planStoreRoute(start, end);
    if (!route) return null;
    for (const [x, z] of route) {
      const last = points.at(-1);
      if (last) {
        const length = Math.hypot(x - last[0], z - last[1]);
        if (length < .001) continue;
        metres += length;
      }
      points.push([x, z]);
      distances.push(metres);
    }
  }
  return { points, distances, metres };
}

function positionAt(person, distance, point) {
  const { points, distances, metres } = person.loop;
  const offset = distance % metres;
  let lo = 0, hi = points.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (distances[mid] <= offset) lo = mid;
    else hi = mid;
  }
  const t = (offset - distances[lo]) / (distances[hi] - distances[lo]);
  point.set(T.MathUtils.lerp(points[lo][0], points[hi][0], t), 0, T.MathUtils.lerp(points[lo][1], points[hi][1], t));
}

function clearance(x, z) {
  const radius = .35;
  if (!floorContains([x, z])) return false;
  if (FIXTURES.some(({ rect: [fx, fz, w, d] }) =>
    x > fx - radius && x < fx + w + radius && z > fz - radius && z < fz + d + radius)) return false;
  return !WALLS.some(({ a: [ax, az], b: [bx, bz] }) => {
    const dx = bx - ax, dz = bz - az;
    const t = T.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    return (x - ax - t * dx) ** 2 + (z - az - t * dz) ** 2 < radius ** 2;
  });
}

const skin = [0xd5a17f, 0x946447, 0xc98b61, 0xebc7a3, 0x784a33, 0xaa7557];
const hair = [0x292221, 0x302015, 0x160f11, 0x71604c, 0x241c20, 0x4a3024];
const denim = [0x202f4c, 0x304362, 0x475463, 0x32383d];
const vest = [0x006bc1, 0x1573be, 0x0984d1, 0x0055a4];
const shoulderCuts = [.96, 1.07, .91, 1.02];
const separation = .76;
const flatDistanceSquared = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

function taperedBall(widthSegments, heightSegments, bottom) {
  const geometry = new T.SphereGeometry(.5, widthSegments, heightSegments);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const y = positions.getY(i), taper = T.MathUtils.lerp(bottom, 1.09, Math.min(1, y + .55));
    positions.setXYZ(i, positions.getX(i) * taper, y, positions.getZ(i) * Math.sqrt(taper));
  }
  geometry.computeVertexNormals();
  return geometry;
}

const geometry = {
  seam: new T.BoxGeometry(),
  shoe: new RoundedBoxGeometry(1, 1, 1, 1, .16),
  face: taperedBall(16, 12, .72),
  round: new T.SphereGeometry(.5, 10, 7),
  body: taperedBall(14, 10, .76),
  limb: new T.CapsuleGeometry(.5, .85, 4, 8),
};

function personProfile(index, customer = false) {
  return {
    shoulder: shoulderCuts[index % shoulderCuts.length],
    complexion: skin[index % skin.length],
    hair: hair[index % hair.length],
    hairStyle: index % 4,
    trousers: denim[index % denim.length],
    outer: customer ? 0x99735e : vest[index % vest.length],
    shirt: customer ? 0xe4d8b9 : [0x293e56, 0xdee5e9, 0x263746][index % 3],
    customer,
  };
}

function posePerson(profile, part, { cadence = 0, gait = 0, gesture = 0 } = {}) {
  const { shoulder, complexion, hair, hairStyle, trousers, outer, shirt, customer } = profile;
  const bodyRock = Math.sin(cadence) * gait * .032;
  const hip = .92;
  const neckline = 1.429;
  const head = 1.625;
  const detail = id => T.MathUtils.lerp(complexion >> id & 255, hair >> id & 255, .56) << id;
  const crease = detail(16) | detail(8) | detail(0);
  const seam = customer ? 0xb3957f : 0x61a9d5;
  const neckOpening = customer ? 0x645247 : 0x193c66;

  function limb(color, x, y, z, endY, endZ, width, depth = width) {
    const spanY = y - endY, spanZ = z - endZ;
    part("limb", color, x, (y + endY) / 2, (z + endZ) / 2, width,
      (Math.hypot(spanY, spanZ) + .057) / 1.85, depth, Math.atan2(spanZ, spanY));
  }

  part("body", trousers, 0, .947, 0, .367 * shoulder, .256, .238);
  part("body", shirt, 0, 1.268, 0, .424 * shoulder, .499, .254, 0, 0, bodyRock);
  part("body", outer, 0, 1.204, .008, .437 * shoulder, .492, .271, 0, 0, bodyRock);
  part("round", neckOpening, 0, neckline, .025, .146, .071, .145);
  part("limb", complexion, 0, 1.477, .019, .094, .085, .086);
  part("seam", seam, 0, 1.208, .139, .011, .327, .007, 0, 0, bodyRock);
  if (!customer) {
    part("seam", 0x305d84, -.09 * shoulder, 1.141, .134, .108, .032, .012, 0, 0, bodyRock);
    part("seam", 0xf9cd5a, .107 * shoulder, 1.327, .127, .076, .033, .01, 0, 0, bodyRock);
    part("seam", 0xf0eee2, .122 * shoulder, 1.327, .133, .035, .010, .003, 0, 0, bodyRock);
  }

  part("face", complexion, 0, head, .026, .207, .237, .205);
  part("round", hair, -.009, head + .087, .005, .204, .100, .201, 0, hairStyle === 2 ? -.12 : .04);
  part("round", hair, 0, head + .015, -.046, .186, hairStyle % 2 ? .205 : .156, .122);
  if (hairStyle === 3) part("round", hair, 0, head - .080, -.091, .109, .238, .082);
  if (hairStyle === 2) part("round", hair, -.052, head + .081, .071, .103, .059, .107, -.18, .16);
  for (const side of [-1, 1]) {
    part("round", complexion, side * .093, head - .006, .014, .036, .058, .039);
    part("round", crease, side * .039, head + .019, .117, .025, .007, .010, 0, side * -.08, side * .19);
    part("round", hair, side * .04, head + .041, .110, .030, .004, .010, 0, side * -.13, side * .20);
  }
  part("round", complexion, 0, head - .009, .126, .023, .038, .032, -.38);
  part("round", crease, 0, head - .049, .115, .034, .006, .008);

  for (const side of [-1, 1]) {
    const x = side * .098 * shoulder;
    const wave = cadence + (side === 1 ? Math.PI : 0);
    const stride = Math.sin(wave) * gait;
    const swing = Math.max(0, Math.cos(wave)) * gait;
    const footY = .067 + .12 * swing;
    const footZ = .045 + .20 * stride;
    const kneeY = .498 + .046 * swing;
    const kneeZ = .076 + .50 * (footZ - .045) + .16 * swing;
    limb(trousers, x, hip, 0, kneeY, kneeZ, .164, .175);
    limb(trousers, x, kneeY, kneeZ, footY + .044, footZ - .037, .124, .133);
    part("shoe", 0x202832, x, footY, footZ, .147, .109, .249, stride * .086);

    const armX = side * .220 * shoulder;
    const lifted = side === 1 ? gesture : 0;
    const elbowY = 1.119 + .029 * lifted;
    const elbowZ = -.107 * stride + .05 * lifted;
    const wristY = .904 + .146 * lifted;
    const wristZ = -.177 * stride + .203 * lifted;
    limb(shirt, armX, 1.384, .002, elbowY, elbowZ, .135);
    limb(complexion, armX, elbowY, elbowZ, wristY, wristZ, .087);
    part("round", complexion, armX, wristY - .026, wristZ, .074, .091, .057);
    if (side === 1 && !customer && lifted > 0) {
      part("shoe", 0x293847, armX, wristY + .029, wristZ + .035, .062, .121, .015, -.42);
    }
  }
}

export function personBlocksView(position, eye, hidden, actor = false) {
  if (!eye || eye.y > 2.4) return false;
  const comfort = (actor ? 1.03 : 1.85) + (hidden ? .28 : 0);
  return flatDistanceSquared(position, eye) < comfort ** 2;
}

export function createStorePerson(scene, shadeMaterial, role) {
  const person = new T.Group();
  const customer = role === "customer";
  const profile = personProfile(customer ? 4 : 2, customer);
  const finishes = new Map(), parts = [];
  const shade = new T.Mesh(new T.PlaneGeometry(1.25, 1.1).rotateX(-Math.PI / 2), shadeMaterial);
  shade.position.y = .020;
  scene.add(person);
  person.add(shade);
  const marker = new T.Mesh(new T.RingGeometry(.443, .467, 32).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ color: customer ? 0xffc478 : 0x8ff2c9, transparent: true, opacity: .8, depthWrite: false }));
  marker.position.y = .022;
  person.add(marker);
  const reducedMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  let hidden = false, present = false;
  function update(model, robot, eye, elapsed, phase) {
    person.visible = false;
    present = Boolean(model?.position);
    if (!present) {
      hidden = false;
      return;
    }
    person.position.set(model.position[0], 0, model.position[1]);
    hidden = personBlocksView(person.position, eye, hidden, true);
    if (hidden) return;
    person.visible = true;
    person.rotation.y = Math.atan2(robot.x - person.position.x, robot.z - person.position.z);
    let index = 0;
    const speaking = phase === "customer" || phase === "notify";
    const gestureWave = reducedMotion ? 0 : Math.sin(elapsed * 4.4);
    // Keep the optional handset part in the same slot between poses.
    const gesture = customer ? (speaking ? .49 + .19 * gestureWave : 0)
      : speaking ? .83 + .12 * gestureWave : .04;
    posePerson(profile, (shape, color, x, y, z, sx, sy, sz, pitch = 0, roll = 0, yaw = 0) => {
      if (!parts[index]) {
        if (!finishes.has(color)) finishes.set(color, new T.MeshStandardMaterial({ color, roughness: .83 }));
        const part = new T.Mesh(geometry[shape], finishes.get(color));
        person.add(part);
        parts.push(part);
      }
      const part = parts[index++];
      part.position.set(x, y, z);
      part.rotation.set(pitch, yaw, roll, "YXZ");
      part.scale.set(sx, sy, sz);
    }, { gesture });
  }
  return { update, get position() { return present ? person.position : null; } };
}

export function createRetailStaff(scene, shadowMaterial, constrained) {
  const stage = new T.Group();
  stage.name = "Ambient staff";
  scene.add(stage);
  const persons = shifts.slice(0, constrained ? 8 : shifts.length).flatMap((stations, i) => {
    const loop = buildLoop(stations);
    return loop?.metres ? [{
      loop, distance: loop.metres * ((i * .181 + .24) % 1), speed: .87 + (i % 4) * .09,
      profile: personProfile(i), size: .96 + (i % 5) * .023, cadence: (i * 2.19) % 6.28, sway: 0,
      yaw: 0, shift: 0, pos: new T.Vector3(), ready: false, hidden: false,
    }] : [];
  });
  if (!persons.length) return { update() { return false; }, count: 0 };

  const fabric = constrained ? new T.MeshLambertMaterial({ color: 0xffffff })
    : new T.MeshStandardMaterial({ color: 0xffffff, roughness: .88 });
  const shadow = new T.InstancedMesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shadowMaterial, persons.length);
  shadow.instanceMatrix.setUsage(T.DynamicDrawUsage);
  shadow.frustumCulled = false;
  stage.add(shadow);
  const parts = { seam: 4, shoe: 2, face: 1, round: 16, body: 3, limb: 9 };
  const meshes = Object.fromEntries(Object.entries(parts).map(([shape, capacity]) => {
    const mesh = new T.InstancedMesh(geometry[shape], fabric, persons.length * capacity);
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.receiveShadow = !constrained;
    mesh.frustumCulled = false;
    stage.add(mesh);
    return [shape, mesh];
  }));

  const wanted = new T.Vector3(), next = new T.Vector3(), candidate = new T.Vector3();
  const pose = new T.Object3D(), ink = new T.Color();
  const reducedMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const onFloor = [];
  const lastEye = new T.Vector3(), lastRobot = new T.Vector3();
  const lastActors = [];
  let previousMode, lastObstacle, closeCamera = false, elapsed = 0;

  function renderPerson(person) {
    const { profile, size, pos, yaw, cadence, sway } = person;
    const s = Math.sin(yaw), c = Math.cos(yaw);
    const bob = (Math.cos(cadence * 2) - 1) * .010 * sway;
    posePerson(profile, (shape, color, x, y, z, sx, sy, sz, pitch = 0, roll = 0, yawOffset = 0) => {
      const mesh = meshes[shape];
      pose.position.set(pos.x + (x * c + z * s) * size, (y + bob) * size, pos.z + (z * c - x * s) * size);
      pose.rotation.set(pitch, yaw + yawOffset, roll, "YXZ");
      pose.scale.set(sx * size, sy * size, sz * size);
      pose.updateMatrix();
      mesh.setMatrixAt(mesh.count, pose.matrix);
      mesh.setColorAt(mesh.count++, ink.setHex(color));
    }, { cadence, gait: sway });
    const matrix = pose.matrix.makeScale(1.13 * size, 1, .93 * size);
    matrix.setPosition(pos.x, .028, pos.z);
    shadow.setMatrixAt(shadow.count++, matrix);
  }

  function update(dt, mode, robot, obstacle, eye, actors = []) {
    stage.visible = mode !== "map";
    if (!stage.visible) {
      previousMode = mode;
      return false;
    }
    elapsed += dt;
    const interval = mode === "overview" ? constrained ? .125 : .083 : constrained ? .067 : .032;
    const checksForeground = Boolean(eye && eye.y <= 2.4);
    const changedForeground = closeCamera !== checksForeground ||
      checksForeground && flatDistanceSquared(eye, lastEye) > .24 ** 2;
    const changedClearance = reducedMotion && (flatDistanceSquared(robot, lastRobot) > .1 ** 2 ||
      lastObstacle !== obstacle || lastActors.length !== actors.length ||
      actors.some((position, i) => flatDistanceSquared(position, lastActors[i]) > .07 ** 2));
    if (previousMode === mode && !changedForeground && (elapsed < interval || reducedMotion && !changedClearance)) return false;
    closeCamera = checksForeground;
    if (closeCamera) lastEye.copy(eye);
    if (reducedMotion) {
      lastRobot.copy(robot);
      lastObstacle = obstacle;
      lastActors.length = actors.length;
      for (const [i, position] of actors.entries()) (lastActors[i] ??= new T.Vector3()).copy(position);
    }
    previousMode = mode;
    const delta = Math.min(.16, elapsed);
    elapsed = 0;
    for (const mesh of Object.values(meshes)) mesh.count = 0;
    shadow.count = 0;
    onFloor.length = 0;
    for (const actor of actors) if (actor) onFloor.push(actor);

    for (const person of persons) {
      positionAt(person, person.distance, wanted);
      positionAt(person, person.distance + .33, next);
      const goal = Math.atan2(next.x - wanted.x, next.z - wanted.z);
      const dx = wanted.x - robot.x, dz = wanted.z - robot.z;
      const robotDistance = Math.hypot(dx, dz);
      const blocked = obstacle && Math.hypot(next.x - obstacle[0], next.z - obstacle[1]) < 1.15;
      const yielding = robotDistance < 1.96 && (next.x - wanted.x) * dx + (next.z - wanted.z) * dz < 0;
      const moving = !reducedMotion && !blocked && !yielding;
      const yawError = Math.atan2(Math.sin(goal - person.yaw), Math.cos(goal - person.yaw));
      person.yaw += person.ready ? yawError * (1 - Math.exp(-delta * 12)) : yawError;
      person.ready = true;
      if (moving) person.distance += delta * person.speed;
      positionAt(person, person.distance, wanted);
      const side = Math.cos(person.yaw) * dx - Math.sin(person.yaw) * dz < 0 ? -1 : 1;
      const preferred = robotDistance < 1.7 ? side * .82 * (1 - robotDistance / 1.7) : 0;
      const shift = reducedMotion ? person.shift : T.MathUtils.lerp(person.shift, preferred, 1 - Math.exp(-delta * 8));
      const lanes = reducedMotion ? [shift] : [shift, side * .62, -side * .62, side * .95, -side * .95];
      const offset = lanes.find(offset => {
        candidate.set(wanted.x + Math.cos(person.yaw) * offset, 0, wanted.z - Math.sin(person.yaw) * offset);
        return flatDistanceSquared(candidate, robot) >= .67 ** 2 &&
          (!obstacle || Math.hypot(candidate.x - obstacle[0], candidate.z - obstacle[1]) >= .90) &&
          !onFloor.some(other => flatDistanceSquared(candidate, other) < separation ** 2) &&
          clearance(candidate.x, candidate.z);
      });
      person.sway = T.MathUtils.lerp(person.sway, moving && offset !== undefined ? 1 : 0, 1 - Math.exp(-delta * 8));
      person.cadence += delta * 5.6 * person.sway;
      // A narrow crossing can have no free lane. In that case omit the ambient
      // draw rather than creating interpenetrating people or an obstructed view.
      if (offset === undefined) continue;
      person.shift = offset;
      person.pos.copy(candidate);
      onFloor.push(person.pos);
      person.hidden = personBlocksView(person.pos, eye, person.hidden);
      if (!person.hidden) renderPerson(person);
    }
    for (const mesh of Object.values(meshes)) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    shadow.instanceMatrix.needsUpdate = true;
    return true;
  }
  return { update, count: persons.length };
}
