// One-command demo launcher. Serves app/ on localhost; no network access beyond loopback.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { createSession, handleApi } from "../app/lib/http-api.mjs";
const root = new URL("../", import.meta.url).pathname;
const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".png": "image/png", ".webp": "image/webp", ".mp3": "audio/mpeg", ".csv": "text/csv", ".mjs": "text/javascript" };
const port = Number(process.env.PORT || 8080);
const session = createSession();
createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^(\.\.[/\\])+/, "");
  if (path === "/api" || path.startsWith("/api/")) {
    await handleApi(req, res, session);
    return;
  }
  const file = join(root, path === "/" ? "app/index.html" : path);
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  let body;
  try { body = await readFile(file); } catch { res.writeHead(404).end("not found"); return; }
  res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream" }).end(body);
}).listen(port, "127.0.0.1", () => console.log(`StockTrace demo: http://localhost:${port}`));
