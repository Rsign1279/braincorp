import assert from "node:assert/strict";
import { test } from "node:test";
import { createMission } from "../web/autonomy/mission.js";

function readyForAssociate() {
  const mission = createMission({ scenario: "pitch", startedAt: 1_000_000 });
  while (!mission.state.confirmation && !mission.state.done) mission.advance(100);
  assert(mission.state.confirmation);
  return mission;
}

test("pitch route refuses the wrong tote and stale bay before requesting a person’s shelf count", () => {
  const mission = readyForAssociate();
  const { state } = mission;
  const rejections = state.engine.events.filter(event => event.accepted === false);
  assert.deepEqual(rejections.map(({ message, state }) => [message, state]), [
    ["Wrong tote", "CLAIMED"], ["Wrong bay", "LOADED"],
  ]);
  assert.equal(state.engine.restockTask.status, "PLACED");
  assert.equal(state.engine.events.some(event => event.type === "shelf-check"), false);
  assert.equal(mission.confirmShelfCount(3), false);
  assert.equal(mission.confirmShelfCount(2), true);
  assert.equal(mission.confirmShelfCount(2), false);
  assert.equal(state.engine.restockTask.status, "VERIFIED");
  mission.advance(60_000);
  assert(state.done);
});

test("a one-case confirmation stays partial", () => {
  const mission = readyForAssociate();
  assert.equal(mission.confirmShelfCount(1), true);
  assert.equal(mission.state.engine.restockTask.status, "PARTIAL");
});

test("associate confirmation is accepted at the deadline and held afterwards", () => {
  const atDeadline = readyForAssociate();
  atDeadline.advance(atDeadline.state.confirmation.remainingMs);
  assert.equal(atDeadline.confirmShelfCount(2), true);
  const expired = readyForAssociate();
  expired.advance(expired.state.confirmation.remainingMs + .5);
  assert.equal(expired.confirmShelfCount(2), false);
  expired.advance(1);
  assert(expired.state.done);
  assert.equal(expired.state.engine.restockTask.status, "PLACED");
  assert.match(expired.state.log[0].text, /expired/);
});

test("cancelling a pitch run closes the outstanding shelf confirmation", () => {
  const mission = readyForAssociate();
  assert.equal(mission.cancel(), true);
  assert.equal(mission.state.confirmation, null);
  assert.equal(mission.state.cancelled, true);
  assert.equal(mission.confirmShelfCount(2), false);
  assert.equal(mission.state.engine.events.some(event => event.type === "shelf-check"), false);
});
