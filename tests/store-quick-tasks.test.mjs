import assert from "node:assert/strict";
import { test } from "node:test";
import { interpretAssociateAction } from "../web/store/assistant-actions.js";
import { interpretStoreCommand, isReadOnlyStoreRequest } from "../web/store/commands.js";
import { createStoreMission } from "../web/store/mission.js";
import { STORE_QUICK_TASKS } from "../web/store/quick-tasks.js";
import { interpretWorldRequest } from "../web/store/world-language.js";

test("every quick task dispatches offline and reports a final result from a fresh store", () => {
  assert(STORE_QUICK_TASKS.length > 50);
  for (const field of ["prompt", "label"]) {
    assert.equal(new Set(STORE_QUICK_TASKS.map(task => task[field])).size, STORE_QUICK_TASKS.length);
  }
  const review = new Set(["Inspect store conditions", "Check expiration dates", "Check cooler temperatures", "Run opening checks"]);
  for (const { label, prompt } of STORE_QUICK_TASKS) {
    const command = interpretAssociateAction(prompt) ?? interpretStoreCommand(prompt);
    assert(!isReadOnlyStoreRequest(prompt) && !command.confirm, prompt);
    const local = interpretWorldRequest(prompt);
    const options = command.action === "mission" ? { scenario: command.mission }
      : ["pilot", "associate"].includes(command.action) ? { task: { ...command, type: command.action } }
      : local?.outcome === "plan" ? { task: { type: "world", plan: local.plan } }
      : { task: { ...command, type: command.action } };
    const { done, result, resultSummary } = createStoreMission(options).advance(3_600_000);
    assert(done, prompt);
    assert.equal(result, review.has(label) ? "needs-review" : "complete", `${prompt} ${resultSummary}`);
    assert(resultSummary, prompt);
  }
});
