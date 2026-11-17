/**
 * StockTrace QR payloads, matching Signal's label sheet
 * (labels/stocktrace_labels.pdf, make_labels.py).
 *   ST:TOTE:T01  ST:TOTE:T02
 *   ST:SKU:DEMO-CEREAL  ST:SKU:DEMO-LOOKALIKE  ST:SKU:DEMO-OATS
 *   ST:BAY:A1 .. ST:BAY:B3
 *   ST:LOC:BACKROOM-01  ST:LOC:ENDCAP-01
 * Anything without the ST: prefix is ignored as "Not a StockTrace code".
 * ST:LOC signs are informational only and never satisfy R4.
 */

export const MESSAGES = {
  foreign: "Not a StockTrace code",
  wrongTote: "Wrong tote",
  wrongCase: "Wrong case",
  wrongBay: "Wrong bay",
  wrongSlot: "Wrong slot",
  oldImage: "Old image",
  unreadable: "Unreadable, retake",
  recalibrate: "Recalibrate",
  notPlaced: "not placed",
};

export function parseQr(payload) {
  const raw = String(payload ?? "").trim();
  if (!raw.startsWith("ST:")) {
    return { kind: "foreign", raw, message: MESSAGES.foreign };
  }
  const rest = raw.slice(3);
  const colon = rest.indexOf(":");
  if (colon <= 0 || colon === rest.length - 1) {
    return { kind: "foreign", raw, message: MESSAGES.foreign };
  }
  const type = rest.slice(0, colon);
  const id = rest.slice(colon + 1);
  if (type === "TOTE") return { kind: "tote", toteId: id, raw };
  if (type === "SKU") return { kind: "sku", sku: id, raw };
  if (type === "BAY") return { kind: "bay", bayId: id, raw };
  if (type === "LOC") return { kind: "loc", locId: id, raw };
  return { kind: "foreign", raw, message: MESSAGES.foreign };
}

export function totePayload(toteId) {
  return `ST:TOTE:${toteId}`;
}

export function skuPayload(sku) {
  return `ST:SKU:${sku}`;
}

export function bayPayload(bayId) {
  return `ST:BAY:${bayId}`;
}
