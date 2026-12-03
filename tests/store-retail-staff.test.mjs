import assert from "node:assert/strict";
import test from "node:test";
import { Matrix4, MeshBasicMaterial, Scene, Vector3 } from "three";
import { floorContains } from "../web/store/layout.js";
import { createRetailStaff } from "../web/store/scene-staff.js";

const farFromCart = new Vector3(100, 0, 100);

function setup(constrained) {
  const scene = new Scene();
  const staff = createRetailStaff(scene, new MeshBasicMaterial(), constrained);
  const stage = scene.getObjectByName("Ambient staff");
  return { staff, stage, shadows: stage.children[0] };
}

function poses(shadows) {
  return Array.from({ length: shadows.count }, (_, index) => {
    const matrix = new Matrix4();
    shadows.getMatrixAt(index, matrix);
    return { point: new Vector3().setFromMatrixPosition(matrix) };
  });
}

test("associate loops keep the configured crowd on the floor and animate at walking pace", () => {
  for (const constrained of [false, true]) {
    const { staff, stage, shadows } = setup(constrained);
    assert.equal(staff.count, constrained ? 8 : 12);
    staff.update(.10, "follow", farFromCart, null);
    const start = poses(shadows);
    for (let frame = 0; frame < 50; frame++) {
      staff.update(.10, "follow", farFromCart, null);
      for (const { point } of poses(shadows)) assert.ok(floorContains([point.x, point.z]));
    }
    assert.ok(poses(shadows).every(({ point }, i) => point.distanceTo(start[i].point) > .25));
    assert.equal(staff.update(.1, "map", farFromCart, null), false);
    assert.equal(stage.visible, false);
    staff.update(.1, "onboard", farFromCart, null);
    assert.equal(stage.visible, true);
  }
});

test("the onboard lens stays clear when an associate passes through its close plane", () => {
  const { staff, shadows } = setup(true);
  staff.update(.10, "onboard", farFromCart, null);
  const near = poses(shadows)[0].point;
  staff.update(.10, "onboard", farFromCart, null, near);
  assert(poses(shadows).every(({ point }) => Math.hypot(point.x - near.x, point.z - near.z) >= 1.849));
  staff.update(.10, "follow", farFromCart, null);
  assert(poses(shadows).some(({ point }) => Math.hypot(point.x - near.x, point.z - near.z) < .5));
});

test("reduced motion keeps staff illustrations in view without walking", t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "matchMedia");
  Object.defineProperty(globalThis, "matchMedia", { configurable: true, value: () => ({ matches: true }) });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "matchMedia", previous);
    else delete globalThis.matchMedia;
  });
  const { staff, shadows } = setup(false);
  assert.equal(staff.update(.10, "follow", farFromCart, null), true);
  const before = poses(shadows);
  assert.equal(staff.update(10, "follow", farFromCart, null), false);
  assert.deepEqual(poses(shadows), before);
});
