import { deflateSync, inflateSync } from "node:zlib";
import { crc32 } from "node:zlib";
import { evidenceFromDetections } from "./shelf-vision.mjs";

export const SAMPLE_SEED = 20261204;
export const SAMPLE_W = 640;
export const SAMPLE_H = 480;

const COLORS = {
  wall: [214, 206, 190],
  board: [122, 86, 52],
  lip: [90, 62, 38],
  cereal: [226, 139, 42],
  cream: [255, 236, 210],
  grain: [120, 72, 32],
  lookalike: [58, 102, 168],
  lookMark: [232, 240, 248],
  oats: [214, 196, 106],
  oatsMark: [120, 96, 40],
  ink: [32, 36, 34],
};

const FONT = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
  "3": ["11111", "00001", "00001", "01110", "00001", "00001", "11111"],
};

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([len, body, crc]);
}

export function encodePNG(width, height, rgb) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    rgb.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

export function decodePNG(buf) {
  const data = Buffer.from(buf);
  if (data[0] !== 137 || data.toString("ascii", 1, 4) !== "PNG") {
    throw new Error("not a png");
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  const idat = [];
  while (offset < data.length) {
    const len = data.readUInt32BE(offset);
    const type = data.toString("ascii", offset + 4, offset + 8);
    const body = data.subarray(offset + 8, offset + 8 + len);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
    } else if (type === "IDAT") {
      idat.push(body);
    } else if (type === "IEND") {
      break;
    }
    offset += 12 + len;
  }
  const inflated = inflateSync(Buffer.concat(idat));
  const rgb = Buffer.alloc(width * height * 3);
  const stride = width * 3 + 1;
  for (let y = 0; y < height; y++) {
    const filter = inflated[y * stride];
    if (filter !== 0) throw new Error(`unsupported png filter ${filter}`);
    inflated.copy(rgb, y * width * 3, y * stride + 1, y * stride + 1 + width * 3);
  }
  return { width, height, rgb };
}

function setPx(rgb, w, h, x, y, color) {
  if (x < 0 || y < 0 || x >= w || y >= h) return;
  const i = (y * w + x) * 3;
  rgb[i] = color[0];
  rgb[i + 1] = color[1];
  rgb[i + 2] = color[2];
}

function fillRect(rgb, w, h, x, y, rw, rh, color) {
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  const x1 = Math.min(w, x + rw);
  const y1 = Math.min(h, y + rh);
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) setPx(rgb, w, h, xx, yy, color);
  }
}

function fillCircle(rgb, w, h, cx, cy, r, color) {
  const r2 = r * r;
  for (let y = cy - r; y <= cy + r; y++) {
    for (let x = cx - r; x <= cx + r; x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= r2) setPx(rgb, w, h, x, y, color);
    }
  }
}

function glyph(rgb, w, h, ch, x, y, scale, color) {
  const rows = FONT[ch];
  if (!rows) return;
  rows.forEach((row, gy) => {
    for (let gx = 0; gx < row.length; gx++) {
      if (row[gx] === "1") fillRect(rgb, w, h, x + gx * scale, y + gy * scale, scale, scale, color);
    }
  });
}

function label(rgb, w, h, text, x, y, scale, color) {
  let cursor = x;
  for (const ch of text) {
    glyph(rgb, w, h, ch, cursor, y, scale, color);
    cursor += 6 * scale;
  }
}

function drawCarton(rgb, w, h, kind, x, y) {
  const bw = 118;
  const bh = 188;
  const depth = 16;
  const front = kind === "cereal" ? COLORS.cereal : kind === "lookalike" ? COLORS.lookalike : COLORS.oats;
  const side = kind === "cereal" ? [146, 74, 22] : kind === "lookalike" ? [28, 52, 98] : [148, 128, 58];
  const top = kind === "cereal" ? [236, 168, 90] : kind === "lookalike" ? [116, 150, 204] : [226, 208, 132];
  fillRect(rgb, w, h, x + 12, y + bh - 4, bw - 8, 14, [48, 40, 32]);
  for (let i = 0; i < depth; i++) {
    fillRect(rgb, w, h, x + bw + i, y - i, 1, bh, side);
    fillRect(rgb, w, h, x + i, y - depth + i, bw, 1, top);
  }
  fillRect(rgb, w, h, x, y, bw, bh, front);
  if (kind === "cereal") {
    for (let yy = y; yy < y + bh; yy++) {
      for (let xx = x; xx < x + bw; xx++) {
        const n = ((xx * 13 + yy * 7) % 11) - 5;
        setPx(rgb, w, h, xx, yy, [front[0] + n, front[1] + n, front[2] + (n >> 1)]);
      }
    }
  }
  if (kind === "cereal") {
    fillCircle(rgb, w, h, x + 58, y + 78, 28, COLORS.cream);
    fillCircle(rgb, w, h, x + 58, y + 82, 16, [236, 196, 120]);
    fillRect(rgb, w, h, x + 22, y + 128, 74, 6, COLORS.grain);
    fillRect(rgb, w, h, x + 30, y + 140, 58, 6, COLORS.grain);
    fillRect(rgb, w, h, x + 38, y + 152, 42, 6, COLORS.grain);
  } else if (kind === "lookalike") {
    fillRect(rgb, w, h, x + 34, y + 48, 50, 50, COLORS.lookMark);
    fillRect(rgb, w, h, x + 22, y + 130, 74, 8, [20, 40, 78]);
  } else if (kind === "oats") {
    fillRect(rgb, w, h, x + 52, y + 40, 14, 70, COLORS.oatsMark);
    fillRect(rgb, w, h, x + 28, y + 66, 62, 14, COLORS.oatsMark);
  }
  return { xmin: x, ymin: y - depth, xmax: x + bw + depth - 1, ymax: y + bh - 1, kind };
}

export function samplePlan() {
  return [
    { id: "b3-two", bayId: "B3", cereal: 2, lookalike: 0, oats: 0, stripe: false, shift: 0 },
    { id: "b3-two-shift", bayId: "B3", cereal: 2, lookalike: 0, oats: 0, stripe: false, shift: 16 },
    { id: "b3-one", bayId: "B3", cereal: 1, lookalike: 0, oats: 0, stripe: false, shift: 0 },
    { id: "b3-empty", bayId: "B3", cereal: 0, lookalike: 0, oats: 0, stripe: false, shift: 0 },
    { id: "b3-lookalike", bayId: "B3", cereal: 0, lookalike: 2, oats: 0, stripe: false, shift: 0 },
    { id: "b3-stripe", bayId: "B3", cereal: 0, lookalike: 0, oats: 1, stripe: true, shift: 0 },
    { id: "a2-two", bayId: "A2", cereal: 2, lookalike: 0, oats: 0, stripe: false, shift: 0 },
    { id: "b3-mixed", bayId: "B3", cereal: 1, lookalike: 0, oats: 1, stripe: false, shift: 0 },
  ];
}

export function drawSample(spec, width = SAMPLE_W, height = SAMPLE_H) {
  const rgb = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    const shade = 210 - Math.round((y / height) * 18);
    fillRect(rgb, width, height, 0, y, width, 1, [shade, shade - 6, shade - 18]);
  }
  fillRect(rgb, width, height, 24, 28, width - 48, 300, [186, 176, 160]);
  fillRect(rgb, width, height, 0, 328, width, 26, COLORS.board);
  fillRect(rgb, width, height, 0, 354, width, 10, COLORS.lip);
  label(rgb, width, height, spec.bayId, 24, 390, 4, COLORS.ink);
  if (spec.stripe) fillRect(rgb, width, height, 80, 360, 220, 2, COLORS.cereal);

  const kinds = [
    ...Array.from({ length: spec.cereal }, () => "cereal"),
    ...Array.from({ length: spec.lookalike }, () => "lookalike"),
    ...Array.from({ length: spec.oats }, () => "oats"),
  ];
  const boxes = [];
  kinds.forEach((kind, i) => {
    const x = 48 + ((spec.shift + i * 168) % 460);
    const y = 140;
    boxes.push(drawCarton(rgb, width, height, kind, x, y));
  });
  return {
    png: encodePNG(width, height, rgb),
    rgb,
    width,
    height,
    boxes,
  };
}

function near(rgb, i, target, tol) {
  const dr = rgb[i] - target[0];
  const dg = rgb[i + 1] - target[1];
  const db = rgb[i + 2] - target[2];
  return dr * dr + dg * dg + db * db <= tol * tol;
}

export function detectColor(rgb, width, height, target, { tol = 18, minArea = 700 } = {}) {
  const seen = new Uint8Array(width * height);
  const boxes = [];
  const match = (p) => near(rgb, p * 3, target, tol);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const start = y * width + x;
      if (seen[start] || !match(start)) continue;
      const stack = [start];
      seen[start] = 1;
      let minx = x;
      let maxx = x;
      let miny = y;
      let maxy = y;
      let area = 0;
      while (stack.length) {
        const p = stack.pop();
        const cx = p % width;
        const cy = (p / width) | 0;
        area += 1;
        if (cx < minx) minx = cx;
        if (cx > maxx) maxx = cx;
        if (cy < miny) miny = cy;
        if (cy > maxy) maxy = cy;
        const neighbors = [];
        if (cx > 0) neighbors.push(p - 1);
        if (cx + 1 < width) neighbors.push(p + 1);
        if (cy > 0) neighbors.push(p - width);
        if (cy + 1 < height) neighbors.push(p + width);
        for (const n of neighbors) {
          if (!seen[n] && match(n)) {
            seen[n] = 1;
            stack.push(n);
          }
        }
      }
      if (area >= minArea) {
        boxes.push({ xmin: minx, ymin: miny, xmax: maxx, ymax: maxy, score: null, label: "recorded", area });
      }
    }
  }
  return boxes;
}

const QUERY_COLOR = {
  "cereal box": COLORS.cereal,
  "lookalike box": COLORS.lookalike,
  "oats box": COLORS.oats,
};

export function detectRecorded(rgb, width, height, query) {
  const color = QUERY_COLOR[String(query ?? "").trim().toLowerCase()];
  if (!color) return [];
  return detectColor(rgb, width, height, color);
}

export function buildShelfPack() {
  const images = samplePlan().map((spec) => {
    const drawn = drawSample(spec);
    const decoded = decodePNG(drawn.png);
    const recorded = {};
    for (const query of ["cereal box", "lookalike box", "oats box"]) {
      recorded[query] = detectRecorded(decoded.rgb, decoded.width, decoded.height, query)
        .map(({ xmin, ymin, xmax, ymax }) => ({ xmin, ymin, xmax, ymax }));
    }
    return {
      id: spec.id,
      file: `${spec.id}.png`,
      bayId: spec.bayId,
      cereal: spec.cereal,
      lookalike: spec.lookalike,
      oats: spec.oats,
      stripe: spec.stripe,
      width: decoded.width,
      height: decoded.height,
      boxes: recorded["cereal box"],
      recorded,
      png: drawn.png,
    };
  });
  const query = "cereal box";
  let imagesWithProduct = 0;
  let found = 0;
  let falsePositives = 0;
  let imagesWithoutProduct = 0;
  for (const img of images) {
    const hit = img.boxes.length > 0;
    if (img.cereal > 0) {
      imagesWithProduct += 1;
      if (hit) found += 1;
    } else {
      imagesWithoutProduct += 1;
      if (hit) falsePositives += 1;
    }
  }
  const evaluation = {
    kind: "SIMULATED",
    detector: "geometric-color-blocks",
    seed: SAMPLE_SEED,
    sampleSize: images.length,
    query,
    imagesWithProduct,
    found,
    falsePositives,
    imagesWithoutProduct,
    note: "This score reruns a color-block detector on images this script drew. It is not the open-vocabulary model, and a high score only means the color rule matches the drawing.",
    images: images.map(({ png, ...rest }) => rest),
  };
  return { images, evaluation };
}

export function recordedEvidence(image, query, taskSku) {
  const spec = samplePlan().find((s) => s.id === image.id);
  if (!spec) throw new Error(`unknown sample ${image.id}`);
  const drawn = drawSample(spec);
  const boxes = detectRecorded(drawn.rgb, drawn.width, drawn.height, query);
  return evidenceFromDetections({
    detections: boxes,
    query,
    bayId: image.bayId,
    taskSku,
    source: "recorded-fallback",
  });
}
