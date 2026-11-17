import { test } from "node:test";
import { readdir, readFile } from "node:fs/promises";
test("every seed file is valid JSON", async () => {
  const dir = new URL("../data/seed/", import.meta.url);
  for (const f of (await readdir(dir)).filter((n) => n.endsWith(".json"))) {
    JSON.parse(await readFile(new URL(f, dir), "utf8"));
  }
});
