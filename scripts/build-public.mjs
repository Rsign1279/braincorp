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
    "A precomputed shelf fallback, when shown, is recorded. It is not a live detector result."],
  ["Not live Walmart or BrainOS data", "Not live store data"],
  ["observations, and BrainOS/Walmart data are simulated", "observations, and store data are simulated"],
  ["research evaluation, not part of the product — LocateAnything, if shown.", "research evaluation, not part of the product — a precomputed shelf fallback, if shown."],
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

const LIVE_QR = `<section id="live-qr" class="live-qr" aria-label="Scanner input">
      <div class="live-qr-copy">
        <h2>Scanner input</h2>
        <p class="muted">A USB scanner types its code and presses Enter, so click away from any field before you scan. The webcam reads QR codes with the browser's BarcodeDetector where it exists. No QR library is bundled. The shortcut buttons on the Stocker tab are simulated.</p>
      </div>
      <div class="live-qr-actions">
        <div class="row">
          <button type="button" class="btn" id="cart-connect">Connect cart (USB)</button>
          <button type="button" class="btn ghost hidden" id="cart-disconnect">Disconnect cart</button>
          <span class="muted" id="cart-status" role="status">Cart hardware is SIMULATED until a cart is connected in Chrome or Edge.</span>
        </div>
        <div class="row">
          <button type="button" class="btn" id="webcam-start">Start webcam</button>
          <button type="button" class="btn ghost hidden" id="webcam-stop">Stop webcam</button>
          <span class="muted" id="webcam-status" role="status"></span>
        </div>
      </div>
      <video id="webcam-video" class="webcam hidden" autoplay muted playsinline></video>
    </section>`;

// Each entry is [from, to]. A missing "from" fails the build, so a change to app/ is noticed.
const INDEX_COPY = [
  ["<title>StockTrace — laptop-only demo (SIMULATED)</title>", "<title>StockTrace</title>\n  <meta name=\"description\" content=\"StockTrace closes a restock only when the QR code, the scale, and a fresh look at the shelf agree. Simulated, live, recorded and proposed parts are labeled.\">\n  <meta name=\"theme-color\" content=\"#11151a\">"],
  ['<link rel="stylesheet" href="/app/styles.css">', '<link rel="preload" href="/web/fonts/archivo.woff2" as="font" type="font/woff2" crossorigin>\n  <link rel="preload" href="/web/fonts/atkinson.woff2" as="font" type="font/woff2" crossorigin>\n  <link rel="stylesheet" href="/app/styles.css">\n  <link rel="stylesheet" href="/web/theme.css">\n  <link rel="stylesheet" href="/web/extras.css">'],
  ['<a href="#runner" data-view="runner">Scenario runner</a>', (m) => m + ADD_TABS],
  ['<script src="/app/ui.js" type="module"></script>', (m) => `<script src="/web/extras.js" type="module"></script>\n  ${m}`],
  ['<p class="sub">Laptop-only demo · IGNITE Brain Corp pitch</p>', ""],
  ['<p class="float-label reveal">Floating: DEMO-CEREAL case ', '<p class="float-label reveal">DEMO-CEREAL case '],
  [`<div class="hero-chips">
              <span>QR identity</span><span>Slot weights</span>
              <span>Shelf check</span><span>Backroom to shelf</span>
            </div>
            <hr>
            <p class="statement">Restock proof for<br>the last fifty feet.</p>`,
   `<p class="statement">Restock proof for<br>the last fifty feet.</p>
            <p class="hero-lede">A restock closes only when the QR code on the tote, the weight on the cart slot, and a fresh look at the shelf agree.</p>`],
  ['data-go="picker">Start a pick</button>', 'data-go="picker">Start a pick</button>'],
  ['data-go="twin">See how it works</button>', 'data-go="twin">Open the aisle</button>'],
  ["<dt>160</dt><dd>automated tests</dd>", "<dt>__TESTS__</dt><dd>automated tests in the recorded run</dd>"],
  ['<span class="tag">CAD concept</span>', '<span class="tag concept">CAD concept</span>'],
  [`<div class="console-head">
        <p class="eyebrow">Live demo console</p>
        <h2 class="display">The restock,<br>step by step</h2>
      </div>`,
   `<div class="console-head">
        <h2 class="view-title" id="view-title">Twin view</h2>
        <p class="view-lede" id="view-lede"></p>
      </div>`],
];

// Copy in app/ui.js that reads as internal or template text. Applied to dist/app/ui.js only.
const UI_COPY = [
  ['"No message"', '"Ready."'],
  ["Stocker · ${t.id} ", "Restock ${t.id} "],
  ['QR input <span class="tag">manual / SIMULATED</span>', 'QR input <span class="tag sim">SIMULATED</span>'],
  ["SIMULATED shortcut chips — type a payload here only for manual entry. USB wedge scans when this field is not focused.", "The shortcut buttons are simulated. Type a payload only for manual entry. A USB scanner works when no field is focused."],
  ["Fresh shelf check <span class=\"tag\">associate confirms qty</span>", "Fresh shelf check"],
  ["Proof is the bay QR + a fresh check (R6–R8). The shelf guide is not evidence.", "The bay QR and a fresh look at the shelf are the proof (rules R6 to R8), and a person confirms the count. The shelf guide is not evidence."],
  ["Twin view · two-bay aisle ", "Aisle bays "],
  ['<h2>Picker <span class="tag sim">', '<h2>Pick task <span class="tag sim">'],
  ['<h2>Scenario runner <span class="tag sim">', '<h2>Test cards <span class="tag sim">'],
  ["${hardwareMode()} load cell · ${slot} ${slot === \"S1\" ? \"(left)\" : \"(right)\"}", "${slot === \"S1\" ? \"Left\" : \"Right\"} slot ${slot}, ${hardwareMode()} load cell"],
  ["Cards from Sentinel's qa/SCENARIO_CARDS.md. Thresholds from SPEC.md v0.1.", "One card per rule edge case. Thresholds come from SPEC.md v0.1."],
];

function applyCopy(text, pairs, label) {
  let out = text;
  for (const [from, to] of pairs) {
    if (!out.includes(from)) throw new Error(`${label} changed: cannot find ${from.slice(0, 70)}`);
    out = out.replace(from, typeof to === "function" ? to : () => to);
  }
  return out;
}

async function transformIndex(html) {
  const run = JSON.parse(await readFile(join(root, "web/public/test-run.json"), "utf8"));
  let out = applyCopy(html, INDEX_COPY, "app/index.html");
  out = out.replace("__TESTS__", String(run.passed));
  const start = out.indexOf('<section id="live-qr"');
  const end = out.indexOf("</section>", start) + "</section>".length;
  if (start < 0 || end < start) throw new Error("app/index.html changed: cannot find the live-qr section");
  return out.slice(0, start) + LIVE_QR + out.slice(end);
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
  await writeFile(join(outDir, "index.html"), await transformIndex(await readFile(join(root, "app/index.html"), "utf8")));
  await writeFile(join(outDir, "app/ui.js"), applyCopy(await readFile(join(root, "app/ui.js"), "utf8"), UI_COPY, "app/ui.js"));

  // The serial protocol module that app/lib imports as ../../firmware/host/.
  await cp(join(root, "firmware/host"), join(outDir, "firmware/host"), { recursive: true });

  // His CAD web exports: the glb, the point exports and the morph targets.
  await cp(join(root, "cad/web"), join(outDir, "cad/web"), { recursive: true });

  // Our additions.
  await cp(join(root, "web/public"), join(outDir, "web"), { recursive: true });
  await cp(join(root, "web/extras.css"), join(outDir, "web/extras.css"));
  await cp(join(root, "web/theme.css"), join(outDir, "web/theme.css"));
  await mkdir(join(outDir, "web/fonts"), { recursive: true });
  for (const [from, to] of [
    ["node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2", "archivo.woff2"],
    ["node_modules/@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2", "atkinson.woff2"],
    ["node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2", "plex-mono-400.woff2"],
  ]) await cp(join(root, from), join(outDir, "web/fonts", to));
  for (const [from, to] of [
    ["node_modules/@fontsource-variable/archivo/LICENSE", "LICENSE-archivo.txt"],
    ["node_modules/@fontsource-variable/atkinson-hyperlegible-next/LICENSE", "LICENSE-atkinson.txt"],
    ["node_modules/@fontsource/ibm-plex-mono/LICENSE", "LICENSE-plex-mono.txt"],
  ]) await cp(join(root, from), join(outDir, "web/fonts", to));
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
