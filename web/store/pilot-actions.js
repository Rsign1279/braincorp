import { inventoryOperations, runPilotInventory } from "./pilot-inventory.js";
import { opsOperations, runPilotOps } from "./pilot-ops.js";
import { exceptionOperations, runPilotExceptions } from "./pilot-exceptions.js";
import { managerOperations, runPilotManager } from "./pilot-manager.js";

const groups = [
  [inventoryOperations, runPilotInventory],
  [opsOperations, runPilotOps],
  [exceptionOperations, runPilotExceptions],
  [managerOperations, runPilotManager],
];

export const PILOT_OPERATIONS = Object.freeze(Object.assign({}, ...groups.map(([operations]) => operations)));

export function validatePilotTask(input, { zones, items }) {
  const { operation, itemId = null, zoneId = null, ref = null, qty = null } = input;
  if (!Object.hasOwn(PILOT_OPERATIONS, operation)) return null;
  const policy = PILOT_OPERATIONS[operation];
  const fields = { item: itemId, zone: zoneId, ref, qty };
  if (Object.entries(fields).some(([field, value]) => (policy[field] === "required" && value === null)
      || (!policy[field] && value !== null))) return null;
  if (itemId !== null && !items.has(itemId)) return null;
  if (zoneId !== null && !zones.has(zoneId)) return null;
  if (ref !== null && (typeof ref !== "string" || !/^[A-Z][A-Z0-9]{0,15}(?:-[A-Z0-9]{1,16}){1,3}$/.test(ref))) return null;
  if (qty !== null && (!Number.isInteger(qty) || qty < 1 || qty > 200)) return null;
  return { operation, itemId, zoneId, ref, qty };
}

export function executePilotTask(task, context) {
  const runner = groups.find(([operations]) => Object.hasOwn(operations, task.operation))?.[1];
  if (!runner) return context.finish("That operation isn’t available in this simulator.", "needs-review");
  return runner(task.operation, task, context);
}
