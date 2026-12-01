// Public static build: Rahul's app (app/) plus our modules (web/) into dist/.
// - app/ is copied as it is. Only app/index.html is transformed, to add our tabs, styles and script.
// - web/extras.js (our tabs, the in-browser /api/* server, the 3D twin) is bundled with esbuild.
// - Brand names are removed here, in the output only. The repo source keeps Rahul's text.
// - pitch/, qa/, the rest of firmware/ and cad/ (only firmware/host and cad/web) and the tests are not shipped.
import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join, extname, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));

// Ordered, longest first. Applied to every text file in the output.
export const SCRUB = [
  ["Laptop-only demo · IGNITE Brain Corp pitch", "Laptop-only demo · class pitch"],
  ["LocateAnything, if shown, is recorded — research evaluation, not part of the product.",
    "A precomputed shelf fallback, when shown, is recorded. It is not a live detector result. Nothing in this demo has been flashed to hardware."],
  ["Not live Walmart or BrainOS data", "Not live store data"],
  ["observations, and BrainOS/Walmart data are simulated", "observations, and store data are simulated"],
  ["LocateAnything", "the shelf fallback"],
];

const TEXT_EXT = new Set([".html", ".js", ".mjs", ".css", ".json", ".txt", ".svg", ".csv", ".md"]);

async function walk(dir, out = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, out);
    else out.push(full);
  }
  return out;
}

export function scrubText(text) {
  let out = text;
  for (const [from, to] of SCRUB) out = out.split(from).join(to);
  return out;
}

async function bannedWords() {
  const raw = await readFile(join(root, "banned-words.txt"), "utf8");
  return raw.split(/\r?\n/).map((l) => l.replace(/#.*/, "").trim().toLowerCase()).filter(Boolean);
}

const ADD_TABS = `
        <a href="#shelf" data-view="shelf">Shelf check</a>
        <a href="#lab" data-view="lab">Simulation lab</a>
        <a href="#fool" data-view="fool">Try to fool it</a>`;

function transformIndex(html) {
  const edits = [
    ['<a href="#runner" data-view="runner">Scenario runner</a>', (m) => m + ADD_TABS],
    ['<link rel="stylesheet" href="/app/styles.css">', (m) => `${m}\n  <link rel="stylesheet" href="/web/extras.css">`],
    ['<script src="/app/ui.js" type="module"></script>', (m) => `<script src="/web/extras.js" type="module"></script>\n  ${m}`],
    ["<title>StockTrace — laptop-only demo (SIMULATED)</title>", (m) => `${m}\n  <meta name="description" content="StockTrace is a student demo. A restock closes only when the QR code, the scale, and a fresh look at the shelf agree. Simulated, live, recorded and proposed parts are labeled.">\n  <meta name="theme-color" content="#12161c">`],
  ];
  let out = html;
  for (const [anchor, fn] of edits) {
    if (!out.includes(anchor)) throw new Error(`app/index.html changed: cannot find ${anchor}`);
    out = out.replace(anchor, fn);
  }
  return out;
}

const nodeStubs = {
  name: "node-stubs",
  setup(b) {
    b.onResolve({ filter: /^node:(fs|path|url)$/ }, () => ({ path: join(root, "web/node-stubs.js") }));
  },
};

export async function buildPublic({ outDir = join(root, "dist"), quiet = false } = {}) {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });

  // Rahul's app, unchanged (his index.html is transformed below).
  await cp(join(root, "app"), join(outDir, "app"), {
    recursive: true,
    filter: (src) => !src.endsWith("README.md"),
  });
  await rm(join(outDir, "app/index.html"));
  await writeFile(join(outDir, "index.html"), transformIndex(await readFile(join(root, "app/index.html"), "utf8")));

  // The serial protocol module that app/lib imports as ../../firmware/host/.
  await cp(join(root, "firmware/host"), join(outDir, "firmware/host"), { recursive: true });

  // His CAD web exports: the glb, the point exports and the morph targets.
  await cp(join(root, "cad/web"), join(outDir, "cad/web"), { recursive: true });

  // Our additions.
  await cp(join(root, "web/public"), join(outDir, "web"), { recursive: true });
  await cp(join(root, "web/extras.css"), join(outDir, "web/extras.css"));
  await build({
    entryPoints: { extras: join(root, "web/extras.js") },
    outdir: join(outDir, "web"),
    chunkNames: "chunks/[name]-[hash]",
    bundle: true,
    splitting: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    minify: true,
    legalComments: "none",
    plugins: [nodeStubs],
    logLevel: quiet ? "silent" : "warning",
  });

  // Brand scrub on the output only.
  for (const file of await walk(outDir)) {
    if (!TEXT_EXT.has(extname(file))) continue;
    const before = await readFile(file, "utf8");
    const after = scrubText(before);
    if (after !== before) await writeFile(file, after);
  }

  // Self check, so a bad deploy cannot happen.
  const words = await bannedWords();
  const hits = [];
  for (const file of await walk(outDir)) {
    if (!TEXT_EXT.has(extname(file))) continue;
    const lower = (await readFile(file, "latin1")).toLowerCase();
    for (const word of words) if (lower.includes(word)) hits.push(`${relative(outDir, file)}: ${word}`);
  }
  if (hits.length) throw new Error(`banned names in the build output:\n${hits.join("\n")}`);

  // Service worker: cache the shell after the first visit so the demo opens offline.
  const files = (await walk(outDir)).map((f) => `/${relative(outDir, f).split("\\").join("/")}`).sort();
  const hash = createHash("sha256");
  for (const f of files) hash.update(f).update(await readFile(join(outDir, f)));
  const version = hash.digest("hex").slice(0, 12);
  const sw = `/* Generated by scripts/build-public.mjs. Caches the static shell after the first visit. */
const CACHE = "stocktrace-${version}";
const SHELL = ${JSON.stringify(["/", ...files.filter((f) => f !== "/index.html")], null, 1)};
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const r = e.request;
  if (r.method !== "GET") return;
  const url = new URL(r.url);
  if (url.origin === self.location.origin) {
    e.respondWith(caches.match(r, { ignoreSearch: true }).then((hit) => hit || fetch(r)));
    return;
  }
  e.respondWith(fetch(r).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(r, copy)).catch(() => {}); return res; }).catch(() => caches.match(r)));
});
`;
  await writeFile(join(outDir, "sw.js"), sw);

  if (!quiet) {
    let bytes = 0;
    for (const f of await walk(outDir)) bytes += (await stat(f)).size;
    console.log(`public build: ${files.length + 1} files, ${(bytes / 1048576).toFixed(2)} MB in ${relative(root, outDir) || "."}`);
  }
  return { outDir, files: files.length + 1, version };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildPublic();
}
