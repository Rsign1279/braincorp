import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { HARDWARE_GROUPS, HARDWARE_PARTS } from "../web/hardware/parts.js";

const root = new URL("../", import.meta.url);
const glb = readFileSync(new URL("cad/web/store_hardware.glb", root));
const gltf = JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)));
const manifest = JSON.parse(readFileSync(new URL("cad/stl/mini/manifest.json", root), "utf8"));
const partById = new Map(HARDWARE_PARTS.map(part => [part.id, part]));
const meshByName = new Map(gltf.nodes.filter(node => node.mesh !== undefined)
  .map(node => [node.name, gltf.meshes[node.mesh]]));

function extent(part) {
  const boxes = part.meshNames.flatMap(name => meshByName.get(name).primitives
    .map(primitive => gltf.accessors[primitive.attributes.POSITION]));
  return [0, 1, 2].map(axis => [
    Math.min(...boxes.map(box => box.min[axis])),
    Math.max(...boxes.map(box => box.max[axis])),
  ]);
}

test("exploded hardware catalog and glTF name every selectable solid once", () => {
  assert.equal(glb.toString("utf8", 0, 4), "glTF");
  assert.equal(glb.readUInt32LE(4), 2);
  assert.equal(glb.readUInt32LE(8), glb.length);
  assert.equal(partById.size, HARDWARE_PARTS.length);
  const everyMesh = HARDWARE_PARTS.flatMap(part => part.meshNames);
  assert.equal(new Set(everyMesh).size, everyMesh.length);
  assert.deepEqual(new Set(everyMesh), new Set(meshByName.keys()));

  const groups = new Set(HARDWARE_GROUPS.map(group => group.id));
  for (const part of HARDWARE_PARTS) {
    assert(groups.has(part.group), part.id);
    assert(part.detail && part.alignment && part.meshNames.length, part.id);
    assert(existsSync(fileURLToPath(new URL(part.source, root))), part.source);
    assert(part.explode.length === 3 && part.explode.every(Number.isFinite), part.id);
    const center = extent(part).map(([min, max]) => (min + max) / 2);
    assert(center.every((value, axis) => Math.abs(value - part.anchor[axis]) <= .000006), part.id);
  }
});

test("all printable quantities match the checked TAL220B STL manifest", () => {
  const expected = Object.fromEntries(manifest.parts.map(part => ["cad/stl/mini/" + part.file, part.qty]));
  const counted = {};
  for (const part of HARDWARE_PARTS.filter(item => item.status === "printable")) {
    counted[part.source] = (counted[part.source] || 0) + part.quantity;
  }
  assert.deepEqual(counted, expected);
});

test("original cart alignment stays grounded and proposed hardware is detached", () => {
  const bounds = id => extent(partById.get(id));
  const center = id => partById.get(id).anchor;
  const near = (a, b) => Math.abs(a - b) < .000006;
  assert(near(bounds("tub")[0][1] - bounds("tub")[0][0], .2032));
  assert(near(bounds("tub")[1][1], bounds("deck")[1][0]));
  assert(near(bounds("wheel-lf")[1][0], 0));
  assert(center("platform-s1")[0] < 0 && center("platform-s2")[0] > 0);
  assert(near(center("platform-s1")[0] + center("platform-s2")[0], 0));
  assert(near(center("tote-t01")[0], center("platform-s1")[0]));
  assert(near(center("tote-t02")[0], center("platform-s2")[0]));
  assert(center("led-s1")[2] > center("platform-s1")[2]);
  const options = HARDWARE_PARTS.filter(part => part.status === "proposed");
  assert(options.length >= 6);
  for (const part of options) {
    assert.equal(part.stage, "roadmap");
    assert(extent(part)[0][1] < bounds("tub")[0][0], part.id);
  }
});
