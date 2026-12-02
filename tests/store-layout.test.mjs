import assert from "node:assert/strict";
import { test } from "node:test";
import { AISLES, DEPARTMENTS, FIXTURES, FLOOR, WALLS, WAYPOINTS, floorContains, world } from "../web/store/layout.js";

const mapClearance = .38;

function fixtureClear([x, z]) {
  return FIXTURES.every(({ rect: [left, top, width, depth] }) =>
    x <= left - mapClearance || x >= left + width + mapClearance ||
    z <= top - mapClearance || z >= top + depth + mapClearance,
  );
}

function dFromLine(point, start, end) {
  const dx = end[0] - start[0];
  const dz = end[1] - start[1];
  const t = ((point[0] - start[0]) * dx + (point[1] - start[1]) * dz) / (dx * dx + dz * dz);
  const along = Math.max(0, Math.min(1, t));
  return Math.hypot(point[0] - start[0] - along * dx, point[1] - start[1] - along * dz);
}

test("reference image coordinates map to a centered schematic without rotating the compass", () => {
  assert.deepEqual(world([640, 385]), [0, 0]);
  assert.deepEqual(world([650, 395]), [1, 1]);
  const [left, top, width, depth] = FLOOR.bounds;
  for (const [x, z] of [...FLOOR.outline, ...FLOOR.stockroom]) {
    assert(x >= left && x <= left + width + 1e-8 && z >= top && z <= top + depth);
  }
});

test("all fourteen shelf rows have a distinct fixture and a valid scan approach", () => {
  assert.deepEqual(AISLES.map(aisle => aisle.number), Array.from({ length: 14 }, (_, i) => i + 1));
  for (const aisle of AISLES) {
    const rack = FIXTURES.find(fixture => fixture.id === aisle.id);
    assert.deepEqual(rack.rect, aisle.rect);
    assert(floorContains(aisle.scan) && fixtureClear(aisle.scan), aisle.id);
  }
  assert(AISLES.every((aisle, index) => !index || aisle.rect[1] < AISLES[index - 1].rect[1]));
});

test("the traced departments and tour stops have floor and fixture clearance", () => {
  for (const [id, approach] of [
    ...DEPARTMENTS.map(department => [department.id, department.approach]),
    ...Object.entries(WAYPOINTS),
  ]) {
    assert(floorContains(approach), id + " falls outside the floor");
    assert(fixtureClear(approach), id + " intersects a fixture or its clearance");
    assert(WALLS.every(({ a, b }) => dFromLine(approach, a, b) >= mapClearance), id + " lacks wall clearance");
  }
});

test("the inference layer identifies the stockroom and preserves both public entrances", () => {
  assert.deepEqual(DEPARTMENTS.filter(part => part.inferred).map(part => part.id), ["stockroom"]);
  assert.deepEqual(FLOOR.openings.map(opening => opening.id), ["stockroom-door", "entrance-east", "entrance-west"]);
  for (const { id, a, b } of FLOOR.openings) {
    const center = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    assert(floorContains(center));
    assert(WALLS.every(wall => dFromLine(center, wall.a, wall.b) >= mapClearance), id + " is blocked");
  }
  assert(!floorContains(world([1210, 340])), "exterior between Tire & Lube and Garden");
  assert(!floorContains(world([0, 300])), "exterior west of the grocery wall");
});
