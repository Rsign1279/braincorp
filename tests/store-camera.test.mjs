import assert from "node:assert/strict";
import { test } from "node:test";
import { Box3, Group, Matrix4, MeshBasicMaterial, Object3D, PerspectiveCamera, Ray, Scene, Vector3 } from "three";
import { FLOOR, WALLS } from "../web/store/layout.js";
import { clearFollowBoom, frameStoreOverview, placeLensCamera } from "../web/store/scene.js";
import { createRetailStaff, createStorePerson, personBlocksView } from "../web/store/scene-staff.js";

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

test("ambient staff in close cameras yield a wider foreground than a mission actor", () => {
  const eye = new Vector3(0, .82, 0);
  const person = new Vector3(1.23, 0, .40);
  assert.equal(personBlocksView(person, eye, false), true);
  assert.equal(personBlocksView(person, eye, false, true), false);
  person.x = 1.91;
  assert.equal(personBlocksView(person, eye, false), false);
  assert.equal(personBlocksView(person, eye, true), true, "hysteresis keeps a crossing from flickering");
  eye.y = 3;
  assert.equal(personBlocksView(person, eye, true), false);
});

test("animated staff give mission actors, peers, and the foreground space", () => {
  const scene = new Scene();
  const shade = new MeshBasicMaterial();
  const staff = createRetailStaff(scene, shade, true);
  const robot = new Vector3(0, 0, 0);
  const shadows = scene.getObjectByName("Ambient staff").children[0];
  const transform = new Matrix4();
  const readPositions = () => Array.from({ length: shadows.count }, (_, index) => {
    shadows.getMatrixAt(index, transform);
    return new Vector3().setFromMatrixPosition(transform);
  });
  staff.update(.2, "overview", robot);
  assert(shadows.count >= 3);
  const associate = readPositions()[0];
  const eye = associate.clone().add(new Vector3(.12, .84, 0));
  let visited = 0;
  for (let sample = 0; sample < 90; sample++) {
    staff.update(.16, sample % 2 ? "onboard" : "follow", robot, null, eye, [associate]);
    const present = readPositions();
    visited += present.length;
    for (const [index, here] of present.entries()) {
      assert(Math.hypot(here.x - eye.x, here.z - eye.z) >= 1.849);
      assert(Math.hypot(here.x - associate.x, here.z - associate.z) >= .759);
      assert(present.slice(index + 1).every(peer => here.distanceTo(peer) >= .759));
    }
  }
  assert(visited > 90, "the close-up still shows staff outside its foreground");
});

test("a named associate avoids model clipping and returns once the lens backs away", () => {
  const scene = new Scene();
  const associate = createStorePerson(scene, new MeshBasicMaterial(), "coworker");
  const robot = new Vector3(0, 0, 2.9);
  associate.update({ position: [0, 0] }, robot, new Vector3(.2, .8, .11), 0, "notify");
  assert.equal(scene.children[0].visible, false);
  associate.update({ position: [0, 0] }, robot, new Vector3(.2, .8, 2.6), 1, "notify");
  assert.equal(scene.children[0].visible, true);
  assert(scene.children[0].children.length > 20);
});
