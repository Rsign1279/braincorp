import assert from "node:assert/strict";
import { test } from "node:test";
import { matchPitchQuestion, pitchAnswers } from "../web/store/pitch-guide.js";

test("every suggested pitch question returns its matching sourced answer", () => {
  assert.equal(new Set(pitchAnswers.map(({ id }) => id)).size, pitchAnswers.length);
  for (const entry of pitchAnswers) {
    assert.equal(matchPitchQuestion(entry.question), entry);
    assert(entry.answer.length && entry.sourcePages.every(page => page > 0 && page <= 12));
  }
});

test("match casual pitch questions through punctuation and typed identifiers", () => {
  const examples = [
    ["WHY is A-2 stale?", "stale"],
    ["What if the QR is an unreadable code?", "fresh-shelf"],
    ["Does the cart need a 60% drop?", "weight"],
    ["What happens with a lookalike?", "wrong-sku"],
    ["Could you explain the cable drop?", "hardware-loss"],
    ["Is one unit enough?", "partial"],
    ["What is the pitch’s ask?", "ask"],
    ["Show the 171/171 QA evidence", "qa"],
    ["Can this work with shelf-scanning robots?", "scanners"],
  ];
  for (const [question, expected] of examples) {
    assert.equal(matchPitchQuestion(question)?.id, expected, question);
  }
});

test("pitch copy keeps dated QA, lift and fresh evidence conditions explicit", () => {
  const evidence = matchPitchQuestion("What evidence closes a restock?").answer;
  assert.match(evidence, /tote, case and bay QR/);
  assert.match(evidence, /lit cart slot.*stable weight drop of at least 60 percent/);
  assert.match(evidence, /within two minutes.*person confirm/i);
  const qa = matchPitchQuestion("Nov 30").answer;
  assert.match(qa, /Nov 30 pitch checkpoint/);
  assert.match(qa, /171 out of 171.*10 out of 10.*three wrong-tote/);
  assert.match(qa, /simulated hardware/);
});

test("normal store dispatch and empty input can fall through", () => {
  for (const input of ["Scan the whole store", "Go to Electronics", "Check reserve stock for oats", "Pause", "", null]) {
    assert.equal(matchPitchQuestion(input), null, String(input));
  }
});
