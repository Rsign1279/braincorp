import assert from "node:assert/strict";
import { test } from "node:test";
import { Box3, Group, Object3D, PerspectiveCamera, Ray, Vector3 } from "three";
import { FLOOR, WALLS } from "../web/store/layout.js";
import { clearFollowBoom, frameStoreOverview, placeLensCamera } from "../web/store/scene.js";

function near(actual, expected) {
  assert(actual.distanceTo(expected) < 1e-8, `Expected ${actual.toArray()} to match ${expected.toArray()}`);
}

test("onboard view starts exactly at the scanner lens and faces out of it", () => {
  const cart = new Group();
  cart.position.set(-9, .012, 18);
  const scanner = new Group();
  scanner.position.set(.04, .797, .29);
  const lens = new Object3D();
  lens.position.set(0, -.001, .081);
  cart.add(scanner);
  scanner.add(lens);
  const camera = new PerspectiveCamera();

  placeLensCamera(camera, lens);
  near(camera.position, new Vector3(-8.96, .808, 18.371));
  near(camera.getWorldDirection(new Vector3()), new Vector3(0, 0, 1));
});

test("onboard view follows cart heading and scanner pitch in the same frame", () => {
  const cart = new Group();
  const scanner = new Group();
  scanner.position.set(.04, .797, .29);
  const lens = new Object3D();
  lens.position.set(0, -.001, .081);
  scanner.add(lens);
  cart.add(scanner);
  const camera = new PerspectiveCamera();
  placeLensCamera(camera, lens);

  cart.position.set(4, .012, -12);
  cart.rotation.y = Math.PI / 2;
  scanner.rotation.x = Math.PI / 6;
  placeLensCamera(camera, lens);

  near(camera.position, lens.getWorldPosition(new Vector3()));
  near(camera.getWorldDirection(new Vector3()), new Vector3(Math.sqrt(3) / 2, -.5, 0));
});


test("Overview keeps the entire floor within its framing margins in portrait and landscape", () => {
  for (const aspect of [.44, .50, .55, .65, 1, 1.78]) {
    const camera = new PerspectiveCamera(42, aspect, .10, 420);
    const { center, maxDistance } = frameStoreOverview(camera);
    const distance = camera.position.distanceTo(center);
    assert(distance <= maxDistance);
    assert(camera.near > distance * .02, "Keep depth precision at portrait framing distances");
    for (const [x, z] of [...FLOOR.outline, ...FLOOR.stockroom]) {
      const ndc = new Vector3(x, 1.2, z).project(camera);
      assert(Math.abs(ndc.x) <= .942 && Math.abs(ndc.y) <= .902 && ndc.z >= -1 && ndc.z <= 1,
        `Aspect ${aspect} clipped a floor corner at ${ndc.toArray()}`);
    }
  }
});

test("Follow shortens through a blocked aisle and lifts above a nearby rack", () => {
  const pivot = new Vector3(0, .55, 0);
  const preferred = new Vector3(0, 2.64, -3.15);
  const nearCamera = preferred.clone();
  clearFollowBoom(nearCamera, pivot, []);
  near(nearCamera, preferred);

  for (const fixture of [
    new Box3(new Vector3(-.7, 0, -2), new Vector3(.7, 2.60, -1.55)),
    new Box3(new Vector3(-.7, 0, -.55), new Vector3(.7, 2.60, -.15)),
  ]) {
    const fixed = preferred.clone();
    clearFollowBoom(fixed, pivot, [fixture]);
    assert(fixed.distanceTo(preferred) > .5);
    const ray = new Ray(pivot, fixed.clone().sub(pivot).normalize());
    const obstruction = ray.intersectBox(fixture, new Vector3());
    assert(!obstruction || obstruction.distanceTo(pivot) > fixed.distanceTo(pivot));
  }
});

test("Follow blocks both Garden Center partitions and leaves the opening clear", () => {
  const north = WALLS.find(wall => wall.id === "garden-partition-north");
  const south = WALLS.find(wall => wall.id === "garden-partition-south");
  for (const wall of [north, south]) {
    const [x, z] = [wall.a[0], (wall.a[1] + wall.b[1]) / 2];
    const pivot = new Vector3(x + .9, .55, z);
    const eye = new Vector3(x - 2.4, 2.34, z);
    clearFollowBoom(eye, pivot);
    assert(eye.x >= x + .195, `${wall.id} clipped the Follow camera`);
  }

  const z = (north.b[1] + south.a[1]) / 2;
  const x = north.a[0];
  const preferred = new Vector3(x - 2.4, 2.34, z);
  const eye = preferred.clone();
  clearFollowBoom(eye, new Vector3(x + .9, .55, z));
  near(eye, preferred);
});
