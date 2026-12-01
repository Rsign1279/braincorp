import { test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { inflateSync } from "node:zlib";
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
const SKIP_PREFIX = ["firmware/", "cad/", "node_modules/", "dist/", ".git/"];

function trackedFiles() {
  return execSync("git ls-files -co --exclude-standard", { cwd: root, encoding: "utf8" })
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((file) => file !== "banned-words.txt")
    .filter((file) => !SKIP_PREFIX.some((prefix) => file.startsWith(prefix)));
}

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

test("banned names are absent from tracked text, images, PDFs, and dist", () => {
  const words = bannedWords();
  assert.ok(words.length >= 10);
  assert.ok(words.length >= 10);
  const failures = [];
  for (const rel of trackedFiles()) {
    const abs = join(root, rel);
    if (!existsSync(abs)) continue;
    const found = scanFile(abs, words);
    if (found.length) failures.push(`${rel}: ${found.join(", ")}`);
  }
  const dist = join(root, "dist");
  for (const abs of walk(dist)) {
    const found = scanFile(abs, words);
    if (found.length) failures.push(`${abs.slice(root.length)}: ${found.join(", ")}`);
  }
  assert.deepEqual(failures, [], failures.slice(0, 40).join("\n"));
});
