// Public static build: the hero, Store operations and Hardware, from web/ into dist/.
// - web/site/index.html is the page. web/site/main.js is bundled with esbuild and loads each view on first visit.
// - app/ is not shipped. Only app/fx/shapes.js (the hero's point cloud) and the engine modules the store imports are bundled.
// - Brand names are removed here, in the output only. The repo source keeps Rahul's text.
// - pitch/, qa/, firmware/ and the tests are not shipped. cad/ ships only the two models the views load, and the STL downloads.
import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join, extname, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { writeStoreDirectory } from "./store-directory.mjs";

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

const nodeStubs = {
  name: "node-stubs",
  setup(b) {
    b.onResolve({ filter: /^(?:node:)?(fs|path|url)$/ }, () => ({ path: join(root, "web/node-stubs.js") }));
  },
};

export async function buildPublic({ outDir = join(root, "dist"), quiet = false } = {}) {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });

  // His CAD exports that the views load, and the STL files the Hardware view offers as downloads.
  for (const file of ["mini_cart.glb", "store_hardware.glb"]) {
    await mkdir(join(outDir, "cad/web"), { recursive: true });
    await cp(join(root, "cad/web", file), join(outDir, "cad/web", file));
  }
  await cp(join(root, "cad/stl/mini"), join(outDir, "cad/stl/mini"), { recursive: true });

  await mkdir(join(outDir, "web/licenses"), { recursive: true });
  await cp(join(root, "node_modules/jsqr/LICENSE"), join(outDir, "web/licenses/jsqr.txt"));
  await cp(join(root, "web/autonomy/QR-CODE-LICENSE.txt"), join(outDir, "web/licenses/qrcode-generator.txt"));
  for (const dir of ["store-media", "voice", "editorial"]) await cp(join(root, "web/public", dir), join(outDir, "web", dir), { recursive: true });
  for (const [from, to] of [
    ["web/site/site.css", "site.css"],
    ["web/store/style.css", "store.css"],
    ["web/store/proof.css", "proof.css"],
    ["web/hardware/style.css", "hardware.css"],
  ]) await cp(join(root, from), join(outDir, "web", to));
  await mkdir(join(outDir, "web/fonts"), { recursive: true });
  const fonts = "node_modules/@fontsource-variable";
  for (const [from, to] of [
    [`${fonts}/newsreader/files/newsreader-latin-opsz-normal.woff2`, "newsreader.woff2"],
    [`${fonts}/newsreader/files/newsreader-latin-wght-italic.woff2`, "newsreader-italic.woff2"],
    [`${fonts}/ibm-plex-sans/files/ibm-plex-sans-latin-wght-normal.woff2`, "plex-sans.woff2"],
    ["node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2", "plex-mono-400.woff2"],
    ["node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2", "plex-mono-500.woff2"],
  ]) await cp(join(root, from), join(outDir, "web/fonts", to));
  for (const [from, to] of [
    [`${fonts}/newsreader/LICENSE`, "LICENSE-newsreader.txt"],
    [`${fonts}/ibm-plex-sans/LICENSE`, "LICENSE-ibm-plex-sans.txt"],
    ["node_modules/@fontsource/ibm-plex-mono/LICENSE", "LICENSE-ibm-plex-mono.txt"],
  ]) await cp(join(root, from), join(outDir, "web/fonts", to));
  await build({
    entryPoints: {
      main: join(root, "web/site/main.js"),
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

  // The entry is content-versioned, so a cached shell never pairs with a newer script. web/main.js points at it.
  const mainPath = join(outDir, "web/main.js");
  const entry = scrubText(await readFile(mainPath, "utf8"));
  const entryName = `main-${createHash("sha256").update(entry).digest("hex").slice(0, 12)}.js`;
  await writeFile(join(outDir, "web", entryName), entry);
  await writeFile(mainPath, `import "./${entryName}";\n`);
  const page = await readFile(join(root, "web/site/index.html"), "utf8");
  if (!page.includes('src="/web/main.js"')) throw new Error("web/site/index.html changed: cannot find the entry script");
  await writeFile(join(outDir, "index.html"), page.replace('src="/web/main.js"', `src="/web/${entryName}"`));
  await writeStoreDirectory(outDir);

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
const SHELL = ${JSON.stringify(["/", ...files.filter((f) => f !== "/index.html" && !f.startsWith("/cad/stl/") && !f.startsWith("/store-directory."))], null, 1)};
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
