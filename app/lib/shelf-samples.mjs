import { deflateSync, inflateSync } from "node:zlib";
import { crc32 } from "node:zlib";
import { evidenceFromDetections } from "./shelf-vision.mjs";

export const SAMPLE_SEED = 20261204;
export const VAL_SEED = 20261211;
export const TEST_SEED = 20261218;
export const SAMPLE_W = 512;
export const SAMPLE_H = 384;

const CEREAL_FRONTS = [
  [206, 112, 46],
  [188, 64, 52],
  [204, 156, 58],
];
const BAYS = ["A1", "A2", "A3", "B1", "B2", "B3"];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampByte(n) {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function scaleColor(color, k) {
  return [clampByte(color[0] * k), clampByte(color[1] * k), clampByte(color[2] * k)];
}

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

function blendPx(rgb, w, h, x, y, color, alpha) {
  if (x < 0 || y < 0 || x >= w || y >= h) return;
  const i = (y * w + x) * 3;
  const a = Math.max(0, Math.min(1, alpha));
  rgb[i] = clampByte(rgb[i] * (1 - a) + color[0] * a);
  rgb[i + 1] = clampByte(rgb[i + 1] * (1 - a) + color[1] * a);
  rgb[i + 2] = clampByte(rgb[i + 2] * (1 - a) + color[2] * a);
}

function paintCarton(rgb, w, h, kind, x, y, bw, bh, hue) {
  const front = kind === "cereal"
    ? CEREAL_FRONTS[hue % CEREAL_FRONTS.length]
    : kind === "lookalike" ? COLORS.lookalike : COLORS.oats;
  const side = scaleColor(front, 0.62);
  const top = scaleColor(front, 1.18);
  const depth = Math.max(8, Math.round(bw * 0.14));
  for (let i = 0; i < 10; i++) {
    blendPx(rgb, w, h, x + 6 + i, y + bh + 2, [20, 16, 12], 0.18);
  }
  fillRect(rgb, w, h, x + 8, y + bh - 2, bw - 10, 8, [36, 28, 22]);
  for (let i = 0; i < depth; i++) {
    fillRect(rgb, w, h, x + bw + i, y - Math.round(i * 0.65), 1, bh, side);
    fillRect(rgb, w, h, x + i, y - depth + i, bw, 1, top);
  }
  for (let row = 0; row < bh; row += 2) {
    const k = 0.78 + 0.22 * (1 - row / bh);
    fillRect(rgb, w, h, x, y + row, bw, 2, scaleColor(front, k));
  }
  fillRect(rgb, w, h, x, y, Math.max(3, Math.round(bw * 0.08)), bh, scaleColor(front, 1.15));
  if (kind === "cereal") {
    fillCircle(rgb, w, h, x + Math.round(bw * 0.5), y + Math.round(bh * 0.38), Math.round(bw * 0.22), COLORS.cream);
    fillCircle(rgb, w, h, x + Math.round(bw * 0.5), y + Math.round(bh * 0.4), Math.round(bw * 0.12), [232, 186, 96]);
    fillRect(rgb, w, h, x + Math.round(bw * 0.18), y + Math.round(bh * 0.68), Math.round(bw * 0.64), 4, COLORS.grain);
    fillRect(rgb, w, h, x + Math.round(bw * 0.26), y + Math.round(bh * 0.76), Math.round(bw * 0.48), 4, COLORS.grain);
  } else if (kind === "lookalike") {
    const s = Math.round(bw * 0.36);
    fillRect(rgb, w, h, x + Math.round(bw * 0.32), y + Math.round(bh * 0.28), s, s, COLORS.lookMark);
  } else {
    fillRect(rgb, w, h, x + Math.round(bw * 0.44), y + Math.round(bh * 0.22), Math.round(bw * 0.12), Math.round(bh * 0.36), COLORS.oatsMark);
    fillRect(rgb, w, h, x + Math.round(bw * 0.24), y + Math.round(bh * 0.34), Math.round(bw * 0.52), Math.round(bh * 0.08), COLORS.oatsMark);
  }
  return {
    xmin: x,
    ymin: y - depth,
    xmax: x + bw + depth - 1,
    ymax: y + bh - 1,
    kind,
  };
}

function paintJar(rgb, w, h, x, y) {
  fillRect(rgb, w, h, x + 6, y + 36, 28, 6, [40, 40, 40]);
  fillRect(rgb, w, h, x + 8, y + 8, 24, 32, [120, 164, 150]);
  fillRect(rgb, w, h, x + 12, y, 16, 10, [90, 96, 98]);
}

function soften(rgb, w, h) {
  const copy = Buffer.from(rgb);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) sum += copy[((y + dy) * w + (x + dx)) * 3 + c];
        }
        rgb[(y * w + x) * 3 + c] = clampByte(sum / 9);
      }
    }
  }
}

function grain(rgb, w, h, amount) {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const n = ((x * 13 + y * 7) % 11) - 5;
      const i = (y * w + x) * 3;
      rgb[i] = clampByte(rgb[i] + n * amount);
      rgb[i + 1] = clampByte(rgb[i + 1] + n * amount);
      rgb[i + 2] = clampByte(rgb[i + 2] + (n * amount) / 2);
    }
  }
}

export function planImages(seed, count, { story = false } = {}) {
  const rand = mulberry32(seed);
  const half = Math.floor(count / 2);
  const specs = [];
  for (let i = 0; i < count; i++) {
    const positive = i < half;
    const difficulty = i % 3;
    const cereal = positive ? (difficulty === 0 ? 2 : 1) : 0;
    const lookalike = !positive && i % 2 === 0 ? 2 : (positive && difficulty === 2 ? 1 : 0);
    const oats = !positive && lookalike === 0 ? 1 : 0;
    specs.push({
      id: `img-${seed}-${String(i).padStart(2, "0")}`,
      bayId: BAYS[i % BAYS.length],
      cereal,
      lookalike,
      oats,
      clutter: difficulty > 0,
      occlude: Boolean(positive && difficulty === 2),
      blur: difficulty === 2 ? 1 : 0,
      shift: Math.floor(rand() * 28),
      hue: Math.floor(rand() * CEREAL_FRONTS.length),
      difficulty,
      stripe: false,
    });
  }
  if (story && specs.length) {
    specs[0] = {
      id: "b3-two",
      bayId: "B3",
      cereal: 2,
      lookalike: 0,
      oats: 0,
      clutter: false,
      occlude: false,
      blur: 0,
      shift: 6,
      hue: 0,
      difficulty: 0,
      stripe: false,
    };
  }
  return specs;
}

export function samplePlan() {
  return planImages(TEST_SEED, 24, { story: true });
}

export function drawSample(spec, width = SAMPLE_W, height = SAMPLE_H) {
  const rgb = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    const shade = 168 - Math.round((y / height) * 28);
    fillRect(rgb, width, height, 0, y, width, 1, [shade + 18, shade + 10, shade]);
  }
  fillRect(rgb, width, height, 18, 16, width - 36, height - 90, [154, 146, 134]);
  const shelfY = Math.round(height * 0.72);
  fillRect(rgb, width, height, 0, shelfY - 14, width, 14, [168, 130, 86]);
  fillRect(rgb, width, height, 0, shelfY, width, 22, COLORS.board);
  fillRect(rgb, width, height, 0, shelfY + 22, width, 8, COLORS.lip);
  label(rgb, width, height, spec.bayId || "B3", 16, shelfY + 40, 3, COLORS.ink);

  const boxes = [];
  const scale = spec.difficulty === 2 ? 0.72 : spec.difficulty === 1 ? 0.86 : 1;
  const bw = Math.round(92 * scale);
  const bh = Math.round(150 * scale);
  const gap = Math.round(bw * 1.15);
  const place = (kind, index, occluder = false) => {
    const x = 28 + ((spec.shift + index * gap) % Math.max(gap, width - bw - 40));
    const y = shelfY - bh + (occluder ? 18 : 0);
    boxes.push(paintCarton(rgb, width, height, kind, x, y, bw, bh, spec.hue || 0));
  };
  let index = 0;
  for (let i = 0; i < spec.cereal; i++) place("cereal", index++);
  for (let i = 0; i < spec.lookalike; i++) place("lookalike", index++);
  for (let i = 0; i < spec.oats; i++) place("oats", index++);
  if (spec.clutter) {
    paintJar(rgb, width, height, width - 70, shelfY - 46);
    fillRect(rgb, width, height, 8, shelfY - 28, 26, 22, [92, 110, 86]);
  }
  if (spec.occlude && boxes.length) {
    const host = boxes.find((box) => box.kind === "cereal") || boxes[0];
    paintCarton(rgb, width, height, "lookalike", host.xmin - Math.round(bw * 0.45), host.ymin + 24, Math.round(bw * 0.7), Math.round(bh * 0.72), 1);
  }
  if (spec.blur) soften(rgb, width, height);
  grain(rgb, width, height, spec.difficulty === 2 ? 0.7 : 0.35);
  const cx = width / 2;
  const cy = height / 2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (x - cx) / cx;
      const dy = (y - cy) / cy;
      const k = 1 - Math.min(0.38, (dx * dx + dy * dy) * 0.28);
      const i = (y * width + x) * 3;
      rgb[i] = clampByte(rgb[i] * k);
      rgb[i + 1] = clampByte(rgb[i + 1] * k);
      rgb[i + 2] = clampByte(rgb[i + 2] * k);
    }
  }
  return { png: encodePNG(width, height, rgb), rgb, width, height, boxes };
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

function knownBoxes(drawn, query) {
  const kind = query === "cereal box" ? "cereal" : query === "lookalike box" ? "lookalike" : query === "oats box" ? "oats" : null;
  if (!kind) return [];
  return drawn.boxes
    .filter((box) => box.kind === kind)
    .map(({ xmin, ymin, xmax, ymax }) => ({ xmin, ymin, xmax, ymax }));
}

export function buildPack(seed, count, options) {
  const images = planImages(seed, count, options).map((spec) => {
    const drawn = drawSample(spec);
    const recorded = {
      "cereal box": knownBoxes(drawn, "cereal box"),
      "lookalike box": knownBoxes(drawn, "lookalike box"),
      "oats box": knownBoxes(drawn, "oats box"),
    };
    return {
      id: spec.id,
      file: `${spec.id}.png`,
      bayId: spec.bayId,
      cereal: spec.cereal,
      lookalike: spec.lookalike,
      oats: spec.oats,
      difficulty: spec.difficulty,
      stripe: false,
      width: drawn.width,
      height: drawn.height,
      boxes: recorded["cereal box"],
      recorded,
      png: drawn.png,
    };
  });
  const withProduct = images.filter((img) => img.cereal > 0).length;
  const evaluation = {
    kind: "SIMULATED",
    detector: "generator-ground-truth",
    seed,
    sampleSize: images.length,
    query: "cereal box",
    imagesWithProduct: withProduct,
    found: withProduct,
    falsePositives: 0,
    imagesWithoutProduct: images.length - withProduct,
    note: "These rectangles are the boxes the generator placed. They are not a detector score and not the model's accuracy.",
    images: images.map(({ png, ...rest }) => rest),
  };
  return { images, evaluation };
}

export function buildShelfPack() {
  return buildPack(TEST_SEED, 24, { story: true });
}

export function recordedEvidence(image, query, taskSku) {
  const spec = samplePlan().find((s) => s.id === image.id);
  if (!spec) throw new Error(`unknown sample ${image.id}`);
  const drawn = drawSample(spec);
  const boxes = knownBoxes(drawn, query);
  return evidenceFromDetections({
    detections: boxes.map((box) => ({ box, score: null, label: "recorded" })),
    query,
    bayId: image.bayId,
    taskSku,
    source: "recorded-fallback",
  });
}
