import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { buildPublic } from "../scripts/build-public.mjs";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { runInNewContext } from "node:vm";
import { join, extname } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const listPath = join(root, "banned-words.txt");

function bannedWords() {
  return readFileSync(listPath, "utf8")
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*/, "").trim().toLowerCase())
    .filter(Boolean);
}

const TEXT_EXT = new Set([
  ".md", ".html", ".js", ".mjs", ".cjs", ".css", ".json", ".yml", ".yaml",
  ".txt", ".svg", ".ino", ".py", ".csv", ".xml", ".map",
]);
const BINARY_EXT = new Set([".png", ".pdf", ".jpg", ".jpeg", ".gif", ".webp"]);
function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

function hitsInBuffer(buf, words) {
  const lower = buf.toString("latin1").toLowerCase();
  return words.filter((word) => lower.includes(word));
}

function pngBytes(buf) {
  const parts = [];
  const idat = [];
  let offset = 8;
  while (offset + 8 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.toString("latin1", offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + len);
    if (type === "IDAT") idat.push(data);
    else parts.push(data);
    offset += 12 + len;
    if (type === "IEND") break;
  }
  if (idat.length) {
    try {
      parts.push(inflateSync(Buffer.concat(idat)));
    } catch {
      parts.push(Buffer.concat(idat));
    }
  }
  return Buffer.concat(parts);
}

function scanFile(abs, words) {
  const ext = extname(abs).toLowerCase();
  if (!TEXT_EXT.has(ext) && !BINARY_EXT.has(ext)) return [];
  const buf = readFileSync(abs);
  if (ext === ".png") return hitsInBuffer(pngBytes(buf), words);
  return hitsInBuffer(buf, words);
}

// The brand names stay in the repo source (Rahul's pitch/ and qa/ files are untouched).
// What must be clean is the public deploy, so this builds one into a temp folder and scans it.
const outDir = mkdtempSync(join(tmpdir(), "stocktrace-dist-"));
await buildPublic({ outDir, quiet: true });
const words = bannedWords();

test("banned word list is present and not trivially short", () => {
  assert.ok(words.length >= 8, "banned-words.txt should list the names that must never ship");
});

test("the public build contains no banned names (text files and PNG pixels)", () => {
  const hits = [];
  for (const file of walk(outDir)) {
    const found = scanFile(file, words);
    if (found.length) hits.push(`${file.slice(outDir.length + 1)}: ${found.join(", ")}`);
  }
  assert.deepEqual(hits, [], `banned names in the public build:\n${hits.join("\n")}`);
});

test("the public build does not ship pitch/ or qa/", () => {
  assert.equal(existsSync(join(outDir, "pitch")), false);
  assert.equal(existsSync(join(outDir, "qa")), false);
});

test("index.html is at the root of the build and loads the site, linking only the hero, Store operations and Hardware", () => {
  const html = readFileSync(join(outDir, "index.html"), "utf8");
  for (const part of ["/web/site.css", "/web/store.css", "/web/proof.css", "/web/hardware.css", 'href="#store"', 'href="#hardware"']) {
    assert.ok(html.includes(part), `index.html is missing ${part}`);
  }
  const links = [...html.matchAll(/href="(#[^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(links)].sort(), ["#hardware", "#home", "#store"]);
  for (const gone of ["/app/", "/web/extras", "/web/theme.css", "/web/autonomy.css"]) {
    assert.equal(html.includes(gone), false, `index.html still references ${gone}`);
  }
  const entry = /src="(\/web\/main-[a-f0-9]{12}\.js)"/.exec(html)?.[1];
  assert.ok(entry, "index.html must use a content-versioned app entry");
  assert.ok(existsSync(join(outDir, entry)));
  assert.ok(readFileSync(join(outDir, "web/main.js"), "utf8").includes(entry.split("/").at(-1)));
});

test("the build ships nothing for the pages that were removed", () => {
  for (const gone of ["app", "firmware", "web/samples", "web/shelf-eval.json", "web/model-eval.json", "web/test-run.json", "cad/web/concept_rig.glb", "cad/web/concept_rig_points.bin"]) {
    assert.equal(existsSync(join(outDir, gone)), false, `${gone} should not be in the build`);
  }
});

test("the worker loads the current shell online and keeps the offline shell available", async () => {
  const origin = "https://stocktrace.example";
  const handlers = {};
  const cached = [];
  const network = [];
  let offline = false;
  const live = {};
  const saved = {};
  runInNewContext(readFileSync(join(outDir, "sw.js"), "utf8"), {
    URL,
    self: { location: { origin }, addEventListener(name, callback) { handlers[name] = callback; } },
    caches: { async open() {
      return { match(key) { cached.push(key); return saved; } };
    } },
    async fetch(request, options) {
      network.push([request, options?.cache]);
      if (offline) throw new Error("offline");
      return live;
    },
  });

  function handle(path, mode, destination) {
    let handled;
    handlers.fetch({ request: { method: "GET", url: origin + path, mode, destination },
      respondWith(response) { handled = response; } });
    return handled;
  }

  assert.equal(await handle("/?build=new", "navigate", "document"), live);
  assert.equal(await handle("/web/site.css", "cors", "style"), live);
  assert.equal(network.length, 2);
  assert.deepEqual(network.map(call => call[1]), [undefined, "no-cache"]);
  assert.equal(cached.length, 0);
  const entry = /src="(\/web\/main-[a-f0-9]{12}\.js)"/.exec(readFileSync(join(outDir, "index.html"), "utf8"))[1];
  assert.equal(await handle(entry, "cors", "script"), saved);
  assert.equal(network.length, 2);
  offline = true;
  assert.equal(await handle("/index.html", "navigate", "document"), saved);
  assert.equal(cached.at(-1), "/");
  assert.equal(handle("/api/store-agent", "cors", ""), undefined);
});

test("Store operations and Hardware ship their CAD models and print files", () => {
  for (const f of ["mini_cart.glb", "store_hardware.glb"]) {
    assert.ok(existsSync(join(outDir, "cad/web", f)), `cad/web/${f} missing from the build`);
  }
  assert.ok(existsSync(join(outDir, "cad/stl/mini/mini_tub.stl")), "the STL downloads the Hardware view links to are missing");
});

test("cleanup", () => rmSync(outDir, { recursive: true, force: true }));
