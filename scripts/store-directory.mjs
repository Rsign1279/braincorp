import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildStoreDirectory } from "../web/store/world-directory.js";

const cell = value => String(value ?? "").replaceAll("|", "\\|");
const order = (a, b) => a.label.localeCompare(b.label);

export async function writeStoreDirectory(outDir) {
  const { products, objects, zones, stockLocations, workflows, sceneContext, ...map } = buildStoreDirectory();
  const slots = stockLocations.reduce((sum, location) => sum + location.slots.length, 0);
  const productRows = [...products].sort(order).map(product => [
    product.label, product.id, product.locations.filter(shelf => shelf.kind === "shelf").map(shelf => shelf.name).join(", ") || "Unmapped",
    product.locations.filter(shelf => shelf.kind === "reserve").map(shelf => shelf.name).join(", ") || "Unmapped",
  ]);
  const objectRows = [...objects].sort(order).map(object => [object.label, object.objectId, object.kind, object.zoneId]);
  const workflowRows = workflows.map(work => [work.label, work.id, work.detail ?? work.examples?.[0]]);
  const table = (headers, rows) => [
    `| ${headers.join(" | ")} |`, `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map(row => `| ${row.map(cell).join(" | ")} |`),
  ].join("\n");
  const markdown = [
    "# StockTrace store directory",
    `The rendered simulation includes **${products.length} products**, **${stockLocations.length} shelf and reserve locations**, **${slots} individual display slots**, and **${objects.length} map objects** across **${zones.length} zones**.`,
    "A mapped address identifies a fixture. Ask StockTrace to scan it for current simulated stock. The [complete JSON index](./store-directory.json) includes aisle and wall geometry, object coordinates, and every product slot.",
    "## Product catalog", table(["Product", "Product ID", "Sales floor", "Back room"], productRows),
    "## Floor plan and fixtures", table(["Name", "Address ID", "Kind", "Zone ID"], objectRows),
    "## Agent functions", table(["Function", "ID", "Behavior or example"], workflowRows),
    "## Rendered and animated scene elements",
    "The index lists each addressable product slot and fixture individually. These groups describe the other rendered elements and animations. The cart checks operating locations and works with tracked stock, approved routes, and simulated associates.",
    sceneContext.map(({ group, detail }) => `- **${group}**. ${detail}`).join("\n"),
  ].join("\n\n");
  await mkdir(outDir, { recursive: true });
  await Promise.all([
    writeFile(join(outDir, "store-directory.md"), `${markdown}\n`),
    writeFile(join(outDir, "store-directory.json"), JSON.stringify({ ...map, zones, objects, products, stockLocations, workflows, sceneContext })),
  ]);
}
