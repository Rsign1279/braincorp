// Lists all-caps words of 3+ letters that would be visible text: HTML text nodes, plus string/template literals
// in app/ui.js and the bundled web/*.js (code identifiers excluded by only scanning quoted strings that contain a space or are
// short labels). Allowed: acronyms and codes listed below.
import { readFileSync, readdirSync } from "node:fs";
const ALLOW = new Set(["QR", "LED", "SKU", "ESP", "HX", "USB", "CDN", "API", "CAD", "CSV", "SPEC", "TARE", "JSON", "PNG", "WASM", "GPU", "CPU", "OPEN", "CLAIMED", "LOADED", "AT_BAY", "PLACED", "PARTIAL", "VERIFIED", "DEMO", "LOC", "ST", "TOTE", "BAY", "CT", "MVP", "LEDS", "SKUS", "FW", "USB"]);
const txt = (f) => readFileSync(f, "utf8");
const files = [];
const html = txt("dist/index.html").replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "");
const htmlText = [...html.matchAll(/>([^<>]+)</g)].map((m) => m[1]).join("\n");
const sources = { "index.html (text)": htmlText, "app/ui.js": txt("dist/app/ui.js") };
for (const f of readdirSync("dist/web")) if (f === "extras.js") sources["web/extras.js (bundle)"] = txt("dist/web/" + f);
for (const f of readdirSync("dist/web/chunks")) sources["web/chunks/" + f] = txt("dist/web/chunks/" + f);
const hits = {};
for (const [name, body] of Object.entries(sources)) {
  let scope = body;
  if (name !== "index.html (text)") {
    // only quoted text: "...", '...', `...`, and drop ${...} expressions and tag markup
    scope = [...body.matchAll(/(["'`])((?:\\.|(?!\1)[^\\\n]){3,400})\1/g)].map((m) => m[2]).filter((s) => /[A-Za-z]{3}/.test(s)).join("\n");
    scope = scope.replace(/\$\{[^}]*\}/g, " ").replace(/<[^>]+>/g, " ");
  }
  for (const m of scope.matchAll(/\b[A-Z][A-Z_]{2,}\b/g)) {
    const w = m[0];
    if (ALLOW.has(w) || /^R\d$/.test(w)) continue;
    (hits[name] ??= {})[w] = (hits[name][w] ?? 0) + 1;
  }
}
for (const [name, words] of Object.entries(hits)) console.log(name + ": " + Object.entries(words).map(([w, n]) => `${w}×${n}`).join(" "));
