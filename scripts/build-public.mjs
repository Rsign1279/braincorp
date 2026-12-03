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
        <a href="#store" data-view="store">Store operations</a>
        <a href="#hardware" data-view="hardware">Hardware</a>
        <a href="#autonomy" data-view="autonomy">3D Simulator</a>
        <a href="#shelf" data-view="shelf">Shelf check</a>
        <a href="#lab" data-view="lab">Simulation lab</a>
        <a href="#fool" data-view="fool">Try to fool it</a>`;

const LIVE_QR = `<section id="live-qr" class="live-qr" aria-label="Scanner input">
      <div class="live-qr-copy">
        <h2>Scanner input</h2>
        <p class="muted">A USB scanner types its code and presses Enter, so click away from any field before you scan. The webcam reads QR codes with the browser's BarcodeDetector where it exists. No QR library is bundled.</p>
      </div>
      <div class="live-qr-actions">
        <div class="row">
          <button type="button" class="btn" id="cart-connect">Connect cart (USB)</button>
          <button type="button" class="btn ghost hidden" id="cart-disconnect">Disconnect cart</button>
          <span class="muted" id="cart-status" role="status">Cart hardware is simulated until a cart is connected in Chrome or Edge.</span>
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
  ["<title>StockTrace — laptop-only demo (simulated)</title>", "<title>StockTrace</title>\n  <meta name=\"description\" content=\"StockTrace closes a restock only when the QR code, the scale, and a fresh look at the shelf agree. Simulated, live, recorded and proposed parts are labeled.\">\n  <meta name=\"theme-color\" content=\"#11151a\">"],
  ['<link rel="stylesheet" href="/app/styles.css">', '<link rel="preload" href="/web/fonts/archivo.woff2" as="font" type="font/woff2" crossorigin>\n  <link rel="preload" href="/web/fonts/atkinson.woff2" as="font" type="font/woff2" crossorigin>\n  <link rel="stylesheet" href="/app/styles.css">\n  <link rel="stylesheet" href="/web/theme.css">\n  <link rel="stylesheet" href="/web/extras.css">\n  <link rel="stylesheet" href="/web/autonomy.css">\n  <link rel="stylesheet" href="/web/store.css">\n  <link rel="stylesheet" href="/web/hardware.css">'],
  ['<a href="#runner" data-view="runner">Scenario runner</a>', (m) => m + ADD_TABS],
  ['<script src="/app/ui.js" type="module"></script>', (m) => `<script src="/web/extras.js" type="module"></script>\n  ${m}`],
  ['data-go="twin">See how it works</button>', 'data-go="twin">Open the aisle</button>'],
  ['data-go="twin">Open the aisle</button>', (m) => m + '\n            <a class="cta ghost" href="#store">Open store simulation</a>'],
  ["<dt>160</dt><dd>automated tests</dd>", "<dt>__TESTS__</dt><dd>automated tests in the recorded run</dd>"],
  [`<div class="console-head">
        <h2 class="display">The restock,<br>step by step</h2>
      </div>`,
   `<div class="console-head">
        <h2 class="view-title" id="view-title">Twin view</h2>
        <p class="view-lede" id="view-lede"></p>
      </div>`],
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
    b.onResolve({ filter: /^(?:node:)?(fs|path|url)$/ }, () => ({ path: join(root, "web/node-stubs.js") }));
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
  const index = await transformIndex(await readFile(join(root, "app/index.html"), "utf8"));

  // The serial protocol module that app/lib imports as ../../firmware/host/.
  await cp(join(root, "firmware/host"), join(outDir, "firmware/host"), { recursive: true });

  // His CAD web exports: the glb, the point exports and the morph targets.
  await cp(join(root, "cad/web"), join(outDir, "cad/web"), { recursive: true });
  await cp(join(root, "cad/stl/mini"), join(outDir, "cad/stl/mini"), { recursive: true });

  // Our additions.
  await mkdir(join(outDir, "web/licenses"), { recursive: true });
  await cp(join(root, "node_modules/jsqr/LICENSE"), join(outDir, "web/licenses/jsqr.txt"));
  await cp(join(root, "web/autonomy/QR-CODE-LICENSE.txt"), join(outDir, "web/licenses/qrcode-generator.txt"));
  await cp(join(root, "web/public"), join(outDir, "web"), { recursive: true });
  await cp(join(root, "web/extras.css"), join(outDir, "web/extras.css"));
  await cp(join(root, "web/theme.css"), join(outDir, "web/theme.css"));
  await cp(join(root, "web/autonomy/style.css"), join(outDir, "web/autonomy.css"));
  await cp(join(root, "web/store/style.css"), join(outDir, "web/store.css"));
  await cp(join(root, "web/hardware/style.css"), join(outDir, "web/hardware.css"));
  await mkdir(join(outDir, "web/fonts"), { recursive: true });
  for (const [from, to] of [
    ["node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2", "archivo.woff2"],
    ["node_modules/@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2", "atkinson.woff2"],
  ]) await cp(join(root, from), join(outDir, "web/fonts", to));
  for (const [from, to] of [
    ["node_modules/@fontsource-variable/archivo/LICENSE", "LICENSE-archivo.txt"],
    ["node_modules/@fontsource-variable/atkinson-hyperlegible-next/LICENSE", "LICENSE-atkinson.txt"],
  ]) await cp(join(root, from), join(outDir, "web/fonts", to));
  await build({
    entryPoints: {
      extras: join(root, "web/extras.js"),
      "voice-worker": join(root, "web/store/voice-worker.js"),
    },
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

  // A legacy service worker may still have the unversioned entry cached.
  const extrasPath = join(outDir, "web/extras.js");
  const extras = scrubText(await readFile(extrasPath, "utf8"));
  const entryName = `extras-${createHash("sha256").update(extras).digest("hex").slice(0, 12)}.js`;
  await writeFile(join(outDir, "web", entryName), extras);
  await writeFile(extrasPath, `import "./${entryName}";\n`);
  await writeFile(join(outDir, "index.html"), index.replace('src="/web/extras.js"', `src="/web/${entryName}"`));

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
const SHELL = ${JSON.stringify(["/", ...files.filter((f) => f !== "/index.html" && !f.startsWith("/cad/stl/"))], null, 1)};
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("stocktrace-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
const fromCache = (key) => caches.open(CACHE).then((cache) => cache.match(key));
async function networkFirst(request, fallback = request) {
  try {
    return await fetch(request, request.mode === "navigate" ? undefined : { cache: "no-cache" });
  } catch (error) {
    const stored = await fromCache(fallback);
    if (stored) return stored;
    throw error;
  }
}
self.addEventListener("fetch", (e) => {
  const request = e.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith("/api/")) return;
    if (request.mode === "navigate" && (url.pathname === "/" || url.pathname === "/index.html")) {
      e.respondWith(networkFirst(request, "/"));
      return;
    }
    const versioned = url.pathname === "/web/${entryName}" || url.pathname.startsWith("/web/chunks/");
    if (!versioned && (request.destination === "script" || request.destination === "style" || request.destination === "worker")) {
      e.respondWith(networkFirst(request));
      return;
    }
    e.respondWith(fromCache(request).then((hit) => hit || fetch(request)));
    return;
  }
  e.respondWith(fetch(request).then((res) => {
    const copy = res.clone();
    caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
    return res;
  }).catch(() => fromCache(request)));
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
