// Point-cloud shapes for the landing animation. Pure geometry, no app logic.
// Every shape returns a Float32Array of n*3 positions centred near the origin (Y up).

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(r) {
  return (r() + r() + r() - 1.5) * 0.8;
}

// Area-weighted samples on a list of rectangles {o:[x,y,z], u:[..], v:[..]}.
function sampleRects(n, rects, r, jitter = 0.006) {
  const areas = rects.map((q) => Math.hypot(...q.u) * Math.hypot(...q.v));
  const total = areas.reduce((a, b) => a + b, 0);
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    let pick = r() * total;
    let k = 0;
    while (k < rects.length - 1 && pick > areas[k]) { pick -= areas[k]; k++; }
    const q = rects[k];
    const a = r(), b = r();
    for (let d = 0; d < 3; d++) out[i * 3 + d] = q.o[d] + q.u[d] * a + q.v[d] * b + gauss(r) * jitter;
  }
  return out;
}

function boxRects(w, h, d, { top = true } = {}) {
  const x = -w / 2, y = -h / 2, z = -d / 2;
  const rects = [
    { o: [x, y, -z], u: [w, 0, 0], v: [0, h, 0] }, // front
    { o: [x, y, z], u: [w, 0, 0], v: [0, h, 0] }, // back
    { o: [x, y, z], u: [0, 0, d], v: [0, h, 0] }, // left
    { o: [-x, y, z], u: [0, 0, d], v: [0, h, 0] }, // right
    { o: [x, y, z], u: [w, 0, 0], v: [0, 0, d] }, // bottom
  ];
  if (top) rects.push({ o: [x, -y, z], u: [w, 0, 0], v: [0, 0, d] });
  return rects;
}

// Mix of surface points and denser edge points so the silhouette reads clearly.
function withEdges(n, rects, edges, r, edgeShare = 0.32) {
  const ne = Math.floor(n * edgeShare);
  const surf = sampleRects(n - ne, rects, r);
  const lens = edges.map(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
  const total = lens.reduce((s, l) => s + l, 0);
  const out = new Float32Array(n * 3);
  out.set(surf, 0);
  for (let i = 0; i < ne; i++) {
    let pick = r() * total;
    let k = 0;
    while (k < edges.length - 1 && pick > lens[k]) { pick -= lens[k]; k++; }
    const [a, b] = edges[k];
    const t = r();
    const j = (n - ne + i) * 3;
    for (let d = 0; d < 3; d++) out[j + d] = a[d] + (b[d] - a[d]) * t + gauss(r) * 0.01;
  }
  return out;
}

function boxEdges(w, h, d, { top = true } = {}) {
  const X = w / 2, Y = h / 2, Z = d / 2;
  const c = (sx, sy, sz) => [sx * X, sy * Y, sz * Z];
  const e = [];
  for (const sy of top ? [-1, 1] : [-1]) {
    e.push([c(-1, sy, -1), c(1, sy, -1)], [c(1, sy, -1), c(1, sy, 1)], [c(1, sy, 1), c(-1, sy, 1)], [c(-1, sy, 1), c(-1, sy, -1)]);
  }
  if (!top) e.push([c(-1, 1, -1), c(1, 1, -1)], [c(1, 1, -1), c(1, 1, 1)], [c(1, 1, 1), c(-1, 1, 1)], [c(-1, 1, 1), c(-1, 1, -1)]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) e.push([c(sx, -1, sz), c(sx, 1, sz)]);
  return e;
}

// A cereal case (the demo SKU, DEMO-CEREAL): tall thin box with a top flap line.
export function cerealBox(n, seed = 11) {
  const r = rng(seed);
  const w = 0.78, h = 1.15, d = 0.3;
  const edges = boxEdges(w, h, d);
  edges.push([[-w / 2, h / 2 - 0.12, d / 2], [w / 2, h / 2 - 0.12, d / 2]]);
  edges.push([[-w / 2 + 0.1, -0.05, d / 2], [w / 2 - 0.1, -0.05, d / 2]]);
  return withEdges(n, boxRects(w, h, d), edges, r, 0.34);
}

// An open restock tote (T01) with a rim and handle slots.
export function tote(n, seed = 23) {
  const r = rng(seed);
  const w = 1.5, h = 0.72, d = 1.0;
  const edges = boxEdges(w, h, d, { top: false });
  const Y = h / 2;
  for (const sx of [-1, 1]) {
    edges.push([[sx * w / 2, Y - 0.12, -0.16], [sx * w / 2, Y - 0.12, 0.16]]);
    edges.push([[sx * w / 2, Y - 0.2, -0.16], [sx * w / 2, Y - 0.2, 0.16]]);
  }
  for (let k = 1; k < 6; k++) {
    const x = -w / 2 + (w * k) / 6;
    edges.push([[x, -Y, d / 2], [x, Y - 0.06, d / 2]]);
  }
  const pts = withEdges(Math.floor(n * 0.82), boxRects(w, h, d, { top: false }), edges, r, 0.4);
  // A case sitting inside the tote.
  const inner = withEdges(n - Math.floor(n * 0.82), boxRects(0.42, 0.62, 0.18), boxEdges(0.42, 0.62, 0.18), r, 0.4);
  for (let i = 0; i < inner.length; i += 3) { inner[i] -= 0.25; inner[i + 1] += 0.02; }
  const out = new Float32Array(n * 3);
  out.set(pts, 0);
  out.set(inner, pts.length);
  return out;
}

// Sweeping ribbons: the path from backroom to cart to bay. Animated by time.
export function ribbons(n, seed = 37) {
  const r = rng(seed);
  const lane = new Uint8Array(n), u0 = new Float32Array(n), off = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    lane[i] = i % 5;
    u0[i] = r();
    off[i * 3] = gauss(r) * 0.018; off[i * 3 + 1] = gauss(r) * 0.018; off[i * 3 + 2] = gauss(r) * 0.018;
  }
  const out = new Float32Array(n * 3);
  return (time) => {
    for (let i = 0; i < n; i++) {
      const c = lane[i];
      const u = (u0[i] + time * (0.025 + c * 0.004)) % 1;
      const a = u * Math.PI * 2;
      const loop = Math.exp(-Math.pow((u - (0.3 + c * 0.1)) * 9, 2));
      out[i * 3] = (u * 2 - 1) * (2.8 - c * 0.2) + loop * 0.35 * Math.cos(a * 6);
      out[i * 3 + 1] = 0.42 * Math.sin(a * (1 + c * 0.25) + c * 1.3) + (c - 2) * 0.16 + loop * 0.35 * Math.sin(a * 6);
      out[i * 3 + 2] = 0.7 * Math.cos(a + c) ;
      out[i * 3] += off[i * 3]; out[i * 3 + 1] += off[i * 3 + 1]; out[i * 3 + 2] += off[i * 3 + 2];
    }
    return out;
  };
}

// A rolling particle sheet, like fabric in a breeze. Animated by time.
export function wave(n, seed = 53) {
  const r = rng(seed);
  const gx = new Float32Array(n), gz = new Float32Array(n);
  for (let i = 0; i < n; i++) { gx[i] = r() * 2 - 1; gz[i] = r() * 2 - 1; }
  const out = new Float32Array(n * 3);
  return (time) => {
    for (let i = 0; i < n; i++) {
      const x = gx[i] * 3.0, z = gz[i] * 1.6;
      out[i * 3] = x;
      out[i * 3 + 1] = 0.32 * Math.sin(x * 1.1 + time * 0.6) + 0.18 * Math.cos(z * 1.7 - time * 0.45) + 0.35 * x * 0.2;
      out[i * 3 + 2] = z;
    }
    return out;
  };
}

// The StockTrace rig from Scout's CAD export (unit sphere, +Y up). CAD concept only.
export async function rig(n, url, seed = 71) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`rig points ${res.status}`);
  const src = new Float32Array(await res.arrayBuffer());
  const count = Math.floor(src.length / 3);
  const r = rng(seed);
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const k = i < count ? Math.floor((i / n) * count + r() * (count / n)) % count : Math.floor(r() * count);
    out[i * 3] = src[k * 3] + gauss(r) * 0.004;
    out[i * 3 + 1] = src[k * 3 + 1] + gauss(r) * 0.004;
    out[i * 3 + 2] = src[k * 3 + 2] + gauss(r) * 0.004;
  }
  return out;
}

// Background dust spread through a wide volume.
export function dust(n, seed = 97) {
  const r = rng(seed);
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    out[i * 3] = (r() * 2 - 1) * 5;
    out[i * 3 + 1] = (r() * 2 - 1) * 3.2;
    out[i * 3 + 2] = -r() * 4 + 0.8;
  }
  return out;
}

// Thin wireframe cylinder behind the object (the "holo cage" from the reference).
export function cage(radius = 1.35, height = 2.4, cols = 28, rows = 12) {
  const v = [];
  const y0 = -height / 2;
  for (let c = 0; c < cols; c++) {
    const a = (c / cols) * Math.PI * 2;
    v.push(Math.cos(a) * radius, y0, Math.sin(a) * radius, Math.cos(a) * radius, -y0, Math.sin(a) * radius);
  }
  for (let rr = 0; rr <= rows; rr++) {
    const y = y0 + (height * rr) / rows;
    for (let c = 0; c < cols; c++) {
      const a = (c / cols) * Math.PI * 2, b = ((c + 1) / cols) * Math.PI * 2;
      v.push(Math.cos(a) * radius, y, Math.sin(a) * radius, Math.cos(b) * radius, y, Math.sin(b) * radius);
    }
  }
  return new Float32Array(v);
}
