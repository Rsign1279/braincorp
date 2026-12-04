import { PILOT_OPERATIONS } from "./pilot-actions.js";
import { getWorldProduct } from "./world-catalog.js";

export const STORE_DEMO_PROMPT = "Go check the shelf and backroom for granulated sugar.";

const featured = [
  ["Check sugar and the back room", STORE_DEMO_PROMPT],
  ["Find chocolate ice cream", "Check for chocolate ice cream. If the freezer is empty, check the back room."],
  ["Search for floor items", "Search the whole store for items on the floor."],
  ["Patrol the pathways", "Run the pathway patrol."],
  ["Check for building toys", "Check for building toys."],
  ["Sweep the whole store", "Run the full store sweep."],
  ["Recover floor items", "Search the whole store for items on the floor and return them to their original shelves."],
  ["Check whole milk shelves", "Check the shelf for whole milk."],
];

const products = [
  "large-eggs", "rolled-oats", "all-purpose-flour", "frozen-peas", "black-beans", "ground-coffee",
  "sourdough-bread", "gala-apples", "atlantic-salmon-fillets", "sunflower-bouquet", "baby-wipes", "paper-towels",
  "usb-c-cable", "tape-measure", "soccer-ball", "basil-plant", "dry-cat-food", "puzzle",
].map(id => getWorldProduct(id).label).map(label => [`Check ${label}`, `Check for ${label}.`]);

const routes = [
  ["Visit Electronics", "Go to Electronics."],
  ["Visit Garden Center", "Go to Garden Center."],
  ["Visit the service dock", "Go to the service dock."],
  ["Visit Produce", "Go to Produce."],
  ["Inspect checkout lane 7", "Inspect checkout lane 7."],
  ["Inspect the stockroom entrance", "Inspect the stockroom entrance."],
  ["Scan Aisle 8", "Scan every product in Aisle 8."],
  ["Scan the reserve bins", "Scan back room inventory."],
];

const workflows = [
  ["cycle-count", "Cycle count oats"],
  ["audit-planogram", "Audit the Aisle 8 layout"],
  ["find-misplaced", "Find wrong-slot merchandise"],
  ["plan-restock-routes", "Plan replenishment routes"],
  ["verify-restock", "Verify the oats restock"],
  ["restock-endcap", "Replenish the puzzle endcap"],
  ["receiving-audit", "Audit a receiving shipment"],
  ["waiting-stock", "Check stock waiting at receiving"],
  ["locate-container", "Find tote TOTE-101"],
  ["staging-audit", "Check dock staging"],
  ["pick-order", "Pick order ORDER-101"],
  ["suggest-substitution", "Find an approved substitute"],
  ["customer-guide", "Guide a customer to milk"],
  ["associate-request", "Request help at Electronics"],
  ["checkout-assist", "Find an open checkout lane"],
  ["inspect-conditions", "Inspect store conditions"],
  ["check-expiry", "Check expiration dates"],
  ["check-cold-chain", "Check cooler temperatures"],
  ["verify-hold", "Verify recall hold custody"],
  ["track-go-backs", "Check the go-back cart"],
  ["check-opening", "Run opening checks"],
  ["replay-exception", "Replay a wrong-bay exception"],
].map(([id, label]) => [label, PILOT_OPERATIONS[id].examples[0]]);

export const STORE_QUICK_TASKS = [...featured, ...workflows.slice(0, 5), ...products, ...routes, ...workflows.slice(5)]
  .map(([label, prompt]) => ({ label, prompt }));
