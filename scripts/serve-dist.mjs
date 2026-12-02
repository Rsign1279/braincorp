// Static preview of dist/ on 127.0.0.1:4173 (what Vercel serves). Not part of the product.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { handleNodeRequest } from "../api/store-agent.mjs";
const root = new URL("../dist/", import.meta.url).pathname;
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css", ".png": "image/png", ".glb": "model/gltf-binary", ".stl": "model/stl", ".bin": "application/octet-stream", ".csv": "text/csv" };
const port = Number(process.env.PORT || 4173);
const host = process.env.STOCKTRACE_HOST || "127.0.0.1";
createServer(async (req, res) => {
  const pathname = new URL(req.url, "http://x").pathname;
  if (pathname === "/api/store-agent") return handleNodeRequest(req, res);
  const path = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, "");
  const file = join(root, path === "/" ? "index.html" : path);
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream", "x-content-type-options": "nosniff" }).end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
}).listen(port, host, () => console.log(`dist preview: http://${host}:${port}`));
