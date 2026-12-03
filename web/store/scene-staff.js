import * as T from "three";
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

export function createRetailStaff(scene, shadowMaterial, constrained) {
  const stage = new T.Group();
  stage.name = "Ambient staff";
  scene.add(stage);
  const persons = shifts.slice(0, constrained ? 8 : shifts.length).flatMap((stations, i) => {
    const loop = buildLoop(stations);
    return loop?.metres ? [{
      loop, distance: loop.metres * ((i * .181 + .24) % 1), speed: .87 + (i % 4) * .09,
      size: .92 + (i % 5) * .022, cadence: (i * 2.19) % 6.28, sway: 0,
      yaw: 0, shift: 0, pos: new T.Vector3(), ready: false,
    }] : [];
  });
  if (!persons.length) return { update() { return false; }, count: 0 };

  const fabric = constrained ? new T.MeshLambertMaterial({ color: 0xffffff })
    : new T.MeshStandardMaterial({ color: 0xffffff, roughness: .88 });
  const shadow = new T.InstancedMesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shadowMaterial, persons.length);
  shadow.instanceMatrix.setUsage(T.DynamicDrawUsage);
  shadow.frustumCulled = false;
  stage.add(shadow);
  const geometry = {
    box: new T.BoxGeometry(),
    head: new T.SphereGeometry(.5, 12, 8),
    body: new T.CapsuleGeometry(.5, .6, 5, 12),
    limb: new T.CapsuleGeometry(.5, .8, 3, 7),
  };
  const models = Object.fromEntries(Object.entries({ box: 9, head: 7, body: 3, limb: 8 }).map(([shape, parts]) => {
    const mesh = new T.InstancedMesh(geometry[shape], fabric, persons.length * parts);
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.receiveShadow = !constrained;
    mesh.frustumCulled = false;
    stage.add(mesh);
    return [shape, mesh];
  }));

  const wanted = new T.Vector3(), next = new T.Vector3(), lateral = new T.Vector3();
  const pose = new T.Object3D();
  const ink = new T.Color();
  const reducedMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  let initial = true, elapsed = 0;

  function model(person, i, lens) {
    const { pos, yaw, cadence, sway } = person;
    const size = lens && Math.hypot(pos.x - lens.x, pos.z - lens.z) < .58 ? 0 : person.size;
    const s = Math.sin(yaw), c = Math.cos(yaw);
    const bounce = Math.sin(cadence * 2) * .018 * sway;
    const step = Math.sin(cadence) * sway;
    const tone = skin[i % skin.length];
    const color = vest[i % vest.length];
    const sleeve = i % 3 === 1 ? 0x93a9bd : i % 3 === 2 ? 0x172c4c : 0xe7eef0;

    function part(shape, color, x, y, z, sx, sy, sz, pitch = 0, roll = 0) {
      const mesh = models[shape];
      pose.position.set(pos.x + (x * c + z * s) * size, (y + bounce) * size, pos.z + (z * c - x * s) * size);
      pose.rotation.set(pitch, yaw, roll, "YXZ");
      pose.scale.set(sx * size, sy * size, sz * size);
      pose.updateMatrix();
      const n = mesh.count++;
      mesh.setMatrixAt(n, pose.matrix);
      if (initial) mesh.setColorAt(n, ink.setHex(color));
    }

    const trousers = denim[i % denim.length];
    part("body", trousers, 0, .931, -.007, .352, .179, .228);
    part("body", sleeve, 0, 1.308, 0, .411, .349, .246);
    part("body", color, 0, 1.219, .016, .431, .335, .253);
    part("box", 0xc5e4fb, 0, 1.236, .144, .014, .374, .012);
    part("box", 0xffce48, .127, 1.363, .132, .080, .047, .014);
    part("box", 0xf8f4e5, .143, 1.363, .142, .031, .022, .007);
    part("box", color, -.10, 1.138, .145, .112, .093, .011);
    part("head", tone, 0, 1.511, .012, .112, .128, .111);
    part("head", tone, 0, 1.654, .028, .231, .298, .226);
    part("head", hair[i % hair.length], 0, 1.758, .002, .235, .129, .253);
    part("head", hair[i % hair.length], -.014, 1.676, -.069, .216, i % 3 ? .221 : .336, .124);
    part("head", tone, -.108, 1.644, .015, .048, .072, .045);
    part("head", tone, .108, 1.644, .015, .048, .072, .045);
    part("head", tone, 0, 1.642, .139, .033, .045, .034);

    for (const sign of [-1, 1]) {
      part("box", 0x302728, sign * .041, 1.675, .132, .025, .016, .016);
      const stride = step * sign;
      const forward = stride * .245;
      const lift = Math.max(0, Math.sin(cadence) * sign) * sway * .151;
      part("limb", trousers, sign * .106, .708 + lift * .19, forward * .48, .162, .265, .165, -stride * .58);
      part("limb", trousers, sign * .106, .338 + lift * .64, forward, .143, .245, .143, -stride * .47);
      part("box", 0x25282e, sign * .106, .079 + lift, forward + .052, .162, .113, .253, -stride * .14);
      part("limb", sleeve, sign * .253, 1.199, -forward * .36, .132, .180, .128, stride * .36, sign * .10);
      part("limb", tone, sign * .269, .987, -forward * .68 + .025, .094, .169, .094, stride * .52, sign * .07);
    }
    const matrix = pose.matrix.makeScale(1.20 * size, 1, .99 * size);
    matrix.setPosition(pos.x, .029, pos.z);
    shadow.setMatrixAt(i, matrix);
  }

  function update(dt, mode, robot, obstacle, lens) {
    stage.visible = mode !== "map";
    if (!stage.visible) return false;
    elapsed += dt;
    const interval = mode === "overview" ? constrained ? .125 : .083 : constrained ? .067 : .032;
    if (!initial && (reducedMotion || elapsed < interval)) return false;
    const delta = Math.min(.16, elapsed);
    elapsed = 0;
    for (const mesh of Object.values(models)) mesh.count = 0;
    for (const [index, person] of persons.entries()) {
      positionAt(person, person.distance, wanted);
      positionAt(person, person.distance + .30, next);
      const goal = Math.atan2(next.x - wanted.x, next.z - wanted.z);
      const dx = wanted.x - robot.x, dz = wanted.z - robot.z;
      const robotDistance = Math.hypot(dx, dz);
      const blocked = obstacle && Math.hypot(next.x - obstacle[0], next.z - obstacle[1]) < 1.14;
      const yielding = robotDistance < 1.9 && (next.x - wanted.x) * dx + (next.z - wanted.z) * dz < 0;
      const moving = !reducedMotion && !blocked && !yielding;
      person.sway = T.MathUtils.lerp(person.sway, moving ? 1 : 0, 1 - Math.exp(-delta * 8));
      person.cadence += delta * (moving ? 5.4 : 2.2);
      if (moving) person.distance += delta * person.speed;
      const yawError = Math.atan2(Math.sin(goal - person.yaw), Math.cos(goal - person.yaw));
      person.yaw += person.ready ? yawError * (1 - Math.exp(-delta * 12)) : yawError;
      person.ready = true;

      // The staff are visual only. Step to the clear side when the cart passes.
      const side = Math.cos(person.yaw) * dx - Math.sin(person.yaw) * dz < 0 ? -1 : 1;
      const offset = robotDistance < 1.5 ? side * .76 * (1 - robotDistance / 1.5) : 0;
      person.shift = T.MathUtils.lerp(person.shift, offset, 1 - Math.exp(-delta * 8));
      lateral.set(wanted.x + Math.cos(person.yaw) * person.shift, 0, wanted.z - Math.sin(person.yaw) * person.shift);
      person.pos.copy(person.shift && clearance(lateral.x, lateral.z) ? lateral : wanted);
      model(person, index, lens);
    }
    for (const mesh of Object.values(models)) {
      mesh.instanceMatrix.needsUpdate = true;
      if (initial && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    shadow.instanceMatrix.needsUpdate = true;
    initial = false;
    return true;
  }
  return { update, count: persons.length };
}
