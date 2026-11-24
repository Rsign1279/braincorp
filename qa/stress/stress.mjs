// Sentinel stress harness entry point: node qa/stress/stress.mjs [outfile]
import { writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { Recorder } from "./lib.mjs";
import { runDirected } from "./directed.mjs";
import { runFuzz } from "./fuzz.mjs";
import { runHttp } from "./http.mjs";

const out = process.argv[2] ?? new URL("./results.json", import.meta.url).pathname;
const port = Number(process.env.QA_PORT ?? 48410);
const commit = execSync("git rev-parse --short HEAD").toString().trim();
const R = new Recorder();
const { matrix } = runDirected(R);
const http = await runHttp(R, port);
const seedsA = Array.from({ length: 3000 }, (_, i) => 1000 + i);
const seedsB = Array.from({ length: 1000 }, (_, i) => 50000 + i);
const seedsC = Array.from({ length: 1000 }, (_, i) => 90000 + i);
const fuzz = {
  sim: runFuzz({ seeds: seedsA, steps: 80 }),
  simShelfGuide: runFuzz({ seeds: seedsB, steps: 80, shelfGuide: true }),
  live: runFuzz({ seeds: seedsC, steps: 80, live: true }),
  simGuided: runFuzz({ seeds: Array.from({ length: 2000 }, (_, i) => 200000 + i), steps: 100, guided: 0.6 }),
  simGuidedShelfGuide: runFuzz({ seeds: Array.from({ length: 500 }, (_, i) => 300000 + i), steps: 100, guided: 0.6, shelfGuide: true }),
  liveGuided: runFuzz({ seeds: Array.from({ length: 1000 }, (_, i) => 400000 + i), steps: 100, guided: 0.6, live: true }),
};
const fails = R.cases.filter((c) => !c.pass);
const summary = {
  commit, cases: R.cases.length, passed: R.cases.length - fails.length, failed: fails.length,
  fuzz: Object.fromEntries(Object.entries(fuzz).map(([k, v]) => [k, { ...v.counts, violations: v.violations.length, byKind: v.violations.reduce((a, x) => ((a[x.kind] = (a[x.kind] ?? 0) + 1), a), {}) }])),
  seeds: { sim: "1000-3999 (80 steps)", simShelfGuide: "50000-50999 (80)", live: "90000-90999 (80)", simGuided: "200000-201999 (100, 60% guided)", simGuidedShelfGuide: "300000-300499 (100, 60% guided)", liveGuided: "400000-400999 (100, 60% guided)" },
};
writeFileSync(out, JSON.stringify({ summary, fails, cases: R.cases, matrix, http,
  fuzzViolationSamples: Object.fromEntries(Object.entries(fuzz).map(([k, v]) => [k, Object.values(v.violations.reduce((a, x) => (a[x.kind] ??= [], a[x.kind].length < 3 && a[x.kind].push(x), a), {})).flat()])) }, null, 2));
console.log(JSON.stringify(summary, null, 2));
for (const f of fails) console.log(`FAIL [${f.group}] ${f.id}: expected ${f.expected} | actual ${f.actual}`);
