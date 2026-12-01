/** Map open-vocabulary boxes onto the shelf-check fields the rules engine already accepts. */

export const CONFIDENCE_MIN = 0.1;

export const PRODUCT_QUERIES = Object.freeze([
  { query: "cereal box", sku: "DEMO-CEREAL" },
  { query: "lookalike box", sku: "DEMO-LOOKALIKE" },
  { query: "oats box", sku: "DEMO-OATS" },
]);

export function skuForQuery(query) {
  const q = String(query ?? "").trim().toLowerCase();
  return PRODUCT_QUERIES.find((p) => p.query === q)?.sku ?? null;
}

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function normalizeDetection(raw) {
  const box = raw?.box ?? raw ?? {};
  const xmin = num(box.xmin ?? box.x);
  const ymin = num(box.ymin ?? box.y);
  const xmax = num(box.xmax ?? xmin + num(box.width));
  const ymax = num(box.ymax ?? ymin + num(box.height));
  const rawScore = raw?.score ?? raw?.confidence;
  return {
    score: rawScore == null || rawScore === "" ? null : num(rawScore),
    label: String(raw?.label ?? raw?.query ?? ""),
    xmin,
    ymin,
    xmax,
    ymax,
  };
}

/**
 * Low confidence and a miss set skuDecoded false, so evaluateShelfCheck leaves the task open.
 * A different catalog product stays decoded and is rejected later as the wrong SKU.
 * Recorded fallback boxes are already accepted matches. Their score is not a model confidence.
 */
export function evidenceFromDetections({
  detections = [],
  query,
  bayId,
  taskSku,
  threshold = CONFIDENCE_MIN,
  capturedAt,
  source = "live-detector",
}) {
  const recorded = source === "recorded-fallback";
  const boxes = (Array.isArray(detections) ? detections : [])
    .map(normalizeDetection)
    .filter((d) => recorded || d.score >= threshold)
    .sort((a, b) => b.score - a.score);
  const qty = boxes.length;
  const sku = skuForQuery(query);
  const found = qty > 0;
  let checkSku = sku;
  let skuDecoded = false;
  if (found && sku) {
    skuDecoded = true;
    checkSku = sku;
  } else if (found) {
    skuDecoded = true;
    checkSku = "OTHER";
  }
  const best = boxes[0]?.score ?? 0;
  return {
    bayId,
    sku: checkSku,
    visibleQty: found ? qty : 0,
    skuDecoded,
    bayDecoded: Boolean(bayId),
    capturedAt,
    source,
    confidence: recorded ? null : best,
    threshold,
    query: String(query ?? ""),
    boxes,
    found,
    taskSku: taskSku ?? null,
    matchesTask: Boolean(found && sku && sku === taskSku),
  };
}
