// Stand-ins for the three node: modules that app/lib/engine.mjs imports at the top.
// The browser build always passes seed and rules into createEngine, so none of this reads a file.
export function readFileSync() {
  throw new Error("This page does not read files. Pass seed and rules into createEngine.");
}
export function dirname(path) {
  return String(path).replace(/[/\\][^/\\]*$/, "") || "/";
}
export function join(...parts) {
  return parts.join("/");
}
export function fileURLToPath(url) {
  return String(url);
}
export default { readFileSync, dirname, join, fileURLToPath };
