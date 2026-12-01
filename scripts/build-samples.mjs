import { mkdir, writeFile } from "node:fs/promises";
import { buildShelfPack } from "../app/lib/shelf-samples.mjs";

const { images, evaluation } = buildShelfPack();
const dir = new URL("../site/public/samples/", import.meta.url);
await mkdir(dir, { recursive: true });
for (const img of images) {
  await writeFile(new URL(img.file, dir), img.png);
}
await writeFile(
  new URL("../site/public/shelf-eval.json", import.meta.url),
  `${JSON.stringify(evaluation, null, 2)}\n`,
);
console.log(`shelf samples: ${images.length}, found ${evaluation.found}/${evaluation.imagesWithProduct}, false positives ${evaluation.falsePositives}`);
