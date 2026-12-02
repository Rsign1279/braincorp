import jsQR from "jsqr";
import qrcode from "qrcode-generator";

export const TILE = 132;
export const SKU = "DEMO-CEREAL";
const codes = new Map();

export function matrixFor(payload) {
  if (!codes.has(payload)) {
    const code = qrcode(0, "M");
    code.addData(payload);
    code.make();
    codes.set(payload, code);
  }
  return codes.get(payload);
}

export function capture(labels, { occluded = false } = {}) {
  const width = TILE * labels.length;
  const data = new Uint8ClampedArray(width * TILE * 4).fill(242);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  for (const [index, payload] of labels.entries()) {
    if (!payload || (occluded && index === 0)) continue;
    const code = matrixFor(payload);
    const size = code.getModuleCount();
    const scale = Math.floor((TILE - 36) / size);
    const start = Math.floor((TILE - size * scale) / 2);
    for (let y = start; y < start + size * scale; y++) {
      for (let x = start; x < start + size * scale; x++) {
        if (!code.isDark(Math.floor((y - start) / scale), Math.floor((x - start) / scale))) continue;
        const pixel = (y * width + index * TILE + x) * 4;
        data[pixel] = data[pixel + 1] = data[pixel + 2] = 17;
      }
    }
  }
  const detections = [];
  const crop = new Uint8ClampedArray(TILE * TILE * 4);
  for (let index = 0; index < labels.length; index++) {
    for (let row = 0; row < TILE; row++) {
      const start = (row * width + index * TILE) * 4;
      crop.set(data.subarray(start, start + TILE * 4), row * TILE * 4);
    }
    const hit = jsQR(crop, TILE, TILE, { inversionAttempts: "dontInvert" });
    if (hit) {
      const { topLeftCorner: tl, topRightCorner: tr, bottomRightCorner: br, bottomLeftCorner: bl } = hit.location;
      const outline = [tl, tr, br, bl].map(({ x, y }) => [x + index * TILE, y]);
      detections.push({ value: hit.data, index, outline });
    }
  }
  return { data, width, height: TILE, detections };
}

export function shelfEvidence(frame, capturedAt) {
  const bay = frame.detections.find(hit => hit.index === 0 && hit.value.startsWith("ST:BAY:"))?.value;
  const cases = frame.detections.filter(hit => hit.index > 0 && hit.value.startsWith("ST:SKU:"));
  const sku = cases[0]?.value.slice(7);
  return {
    bayId: bay?.slice(7), sku, bayDecoded: Boolean(bay), skuDecoded: Boolean(sku),
    visibleQty: cases.filter(hit => hit.value === cases[0].value).length, capturedAt, source: "virtual camera",
  };
}
