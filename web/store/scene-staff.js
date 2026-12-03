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
  // A deliberately small procedural donor: no external model or texture license is
  // involved. Shared low-poly primitives keep the crowd to a bounded set of draws,
  // while the per-person proportions, hair, skin and clothing colours prevent the
  // scene from reading as a row of identical mannequins.
  const geometry = {
    box: new T.BoxGeometry(),
    head: new T.SphereGeometry(.5, 12, 8),
    body: new T.CapsuleGeometry(.5, .6, 5, 12),
    limb: new T.CapsuleGeometry(.5, .8, 4, 8),
    neck: new T.CylinderGeometry(.5, .5, 1, 8),
  };
  const models = Object.fromEntries(Object.entries({ box: 20, head: 14, body: 4, limb: 12, neck: 1 }).map(([shape, parts]) => {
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

  const bodyType = [
    { shoulder: .94, waist: .92, leg: 1.02, head: .98 },
    { shoulder: 1.04, waist: 1.01, leg: .98, head: 1.02 },
    { shoulder: .88, waist: .86, leg: 1.06, head: .96 },
    { shoulder: 1.00, waist: .95, leg: 1.00, head: 1.00 },
  ];

  function model(person, i, lens) {
    const { pos, yaw, cadence, sway } = person;
    const size = lens && Math.hypot(pos.x - lens.x, pos.z - lens.z) < .58 ? 0 : person.size;
    const type = bodyType[i % bodyType.length];
    const s = Math.sin(yaw), c = Math.cos(yaw);
    const bounce = Math.sin(cadence * 2) * .018 * sway;
    const step = Math.sin(cadence) * sway;
    // A barely perceptible counter-rotation keeps the chest from looking bolted to
    // the hips while walking, without introducing expensive skeletal animation.
    const torsoTwist = Math.sin(cadence) * sway * .026;
    const tone = skin[i % skin.length];
    const color = vest[i % vest.length];
    const sleeve = i % 3 === 1 ? 0x9fb6c5 : i % 3 === 2 ? 0x1b3150 : 0xe8edf0;

    function part(shape, color, x, y, z, sx, sy, sz, pitch = 0, roll = 0, yawOffset = 0) {
      const mesh = models[shape];
      pose.position.set(pos.x + (x * c + z * s) * size, (y + bounce) * size, pos.z + (z * c - x * s) * size);
      pose.rotation.set(pitch, yaw + yawOffset, roll, "YXZ");
      pose.scale.set(sx * size, sy * size, sz * size);
      pose.updateMatrix();
      const n = mesh.count++;
      mesh.setMatrixAt(n, pose.matrix);
      if (initial) mesh.setColorAt(n, ink.setHex(color));
    }

    const trousers = denim[i % denim.length];
    const hairTone = hair[i % hair.length];
    const scaleX = type.shoulder;
    // Legs, belt and a fitted undershirt give the silhouette a grounded waist.
    part("body", trousers, 0, .905, -.007, .345 * type.waist, .175, .226, 0, 0, torsoTwist * .55);
    part("box", 0x121a29, 0, 1.105, .01, .355 * type.waist, .055, .232, 0, 0, torsoTwist);
    part("body", sleeve, 0, 1.292, 0, .410 * scaleX, .320, .241, 0, 0, torsoTwist);
    // Blue store vest: body, bright shoulder yoke, seam, and a small name badge.
    part("body", color, 0, 1.215, .018, .432 * scaleX, .329, .253, 0, 0, torsoTwist);
    part("box", 0x83bde1, 0, 1.226, .145, .014, .365, .012, 0, 0, torsoTwist);
    part("box", 0x0a4f93, 0, 1.410, .048, .405 * scaleX, .025, .035, 0, 0, torsoTwist);
    part("box", 0xffcf48, .127 * scaleX, 1.355, .132, .080, .047, .014, 0, 0, torsoTwist);
    part("box", 0xf8f4e5, .143 * scaleX, 1.355, .142, .031, .022, .007, 0, 0, torsoTwist);
    part("box", color, -.10 * scaleX, 1.138, .145, .112, .093, .011, 0, 0, torsoTwist);
    // Neck, head, ears, nose and hair cap. These details remain readable in follow view.
    part("neck", tone, 0, 1.505, .012, .105, .115, .105);
    part("head", tone, 0, 1.655, .028, .231 * type.head, .298 * type.head, .226 * type.head);
    part("head", hairTone, 0, 1.758, .002, .235 * type.head, .129 * type.head, .253 * type.head);
    part("head", hairTone, -.014, 1.676, -.069, .216 * type.head, i % 3 ? .221 : .336, .124);
    part("head", tone, -.108 * type.head, 1.644, .015, .048, .072, .045);
    part("head", tone, .108 * type.head, 1.644, .015, .048, .072, .045);
    // Soft light eye whites and tiny pupils avoid the uncanny all-dark facial marks
    // while staying intentionally schematic at the store's camera distance.
    for (const sign of [-1, 1]) {
      part("box", 0xf8f4e9, sign * .043 * type.head, 1.675, .137, .031, .026, .010);
      part("box", 0x29232a, sign * .043 * type.head, 1.675, .145, .012, .014, .006);
    }
    part("head", tone, 0, 1.642, .139, .033, .045, .034);
    part("box", 0x67313b, 0, 1.603, .140, .040, .012, .008);

    for (const sign of [-1, 1]) {
      const stride = step * sign;
      const forward = stride * .245;
      const lift = Math.max(0, Math.sin(cadence) * sign) * sway * .151;
      part("limb", trousers, sign * .106 * type.waist, .708 + lift * .19, forward * .48, .162, .265, .165, -stride * .58);
      part("limb", trousers, sign * .106 * type.waist, .338 + lift * .64, forward, .143, .245 * type.leg, .143, -stride * .47);
      part("box", 0x20242b, sign * .106 * type.waist, .079 + lift, forward + .052, .162, .113, .253, -stride * .14);
      // Counter-swinging arms and visible hands make the walk read as human.
      part("limb", sleeve, sign * .253 * scaleX, 1.199, -forward * .36, .132, .180, .128, stride * .36, sign * .10);
      part("limb", tone, sign * .269 * scaleX, .987, -forward * .68 + .025, .094, .169, .094, stride * .52, sign * .07);
      part("head", tone, sign * .269 * scaleX, .865, -forward * .78 + .025, .075, .082, .075, stride * .32, sign * .07);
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
