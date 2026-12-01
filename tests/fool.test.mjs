import test from "node:test";
import assert from "node:assert/strict";
import { runFoolGame } from "../app/lib/fool.mjs";

test("every planted mistake stays open in the rules engine", () => {
  const board = runFoolGame();
  assert.equal(board.kind, "SIMULATED");
  assert.equal(board.attempts, 5);
  assert.equal(board.caught, board.tricks.filter((trick) => trick.status !== "VERIFIED").length);
  assert.equal(board.caught, 5);
  const byId = Object.fromEntries(board.tricks.map((trick) => [trick.id, trick]));
  assert.match(byId["wrong-tote"].message, /Wrong tote/);
  assert.match(byId.lookalike.message, /Wrong SKU/);
  assert.equal(byId["half-lift"].status, "AT_BAY");
  assert.match(byId["half-lift"].message, /never accepted a lift/);
  assert.match(byId.unplugged.message, /HARDWARE LOST/);
  assert.notEqual(byId.unplugged.status, "VERIFIED");
  assert.match(byId["wrong-bay"].message, /Wrong bay/);
  for (const trick of board.tricks) {
    assert.equal(trick.scanOnlyCloses, true);
    assert.equal(trick.caught, true);
  }
});
