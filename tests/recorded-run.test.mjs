import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("the published test count comes from a recorded run", () => {
  const run = JSON.parse(readFileSync(new URL("../site/public/test-run.json", import.meta.url), "utf8"));
  assert.equal(run.kind, "RECORDED");
  assert.match(run.command, /node --test/);
  assert.equal(run.failed, 0);
  assert.equal(typeof run.passed, "number");
  assert.ok(run.passed >= 180);
  assert.equal(run.total, run.passed + run.failed + (run.skipped || 0));
  assert.equal(typeof run.recordedAt, "string");
});
