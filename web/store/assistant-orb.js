// One composite canvas keeps the audio visualization independent of the store renderer.
const TAU = 2 * Math.PI;
const FRAME_MS = 1000 / 60;
const QUIET_FRAME_MS = 1000 / 28;
const states = {
  idle: { cyan: [62, 185, 252], violet: [144, 107, 246], drive: .13, glow: .26, speed: .46, shear: .26, height: 1.04, twist: .18 },
  listening: { cyan: [89, 235, 254], violet: [111, 151, 255], drive: .30, glow: .41, speed: .60, shear: .41, height: .86, twist: -.34 },
  hearing: { cyan: [105, 255, 235], violet: [136, 147, 255], drive: .40, glow: .64, speed: .88, shear: .93, height: .77, twist: -.86 },
  thinking: { cyan: [114, 178, 255], violet: [190, 110, 253], drive: .32, glow: .56, speed: .93, shear: .44, height: .69, twist: 1.05 },
  speaking: { cyan: [82, 237, 255], violet: [213, 137, 254], drive: .42, glow: .62, speed: .79, shear: .84, height: 1.10, twist: .76 },
  muted: { cyan: [100, 137, 157], violet: [128, 108, 153], drive: 0, glow: .15, speed: .19, shear: .10, height: .94, twist: .16 },
};
const clamp = value => Math.max(0, Math.min(1, value));
const mix = (from, to, amount) => from + (to - from) * amount;
const rgba = ([r, g, b], alpha = 1) => `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${alpha})`;

function swarm(count) {
  const points = Array.from({ length: count }, (_, i) => {
    const y = 1 - 2 * (i + .5) / count;
    const azimuth = i * Math.PI * (3 - Math.sqrt(5));
    const r = Math.sqrt(1 - y * y);
    return { x: Math.cos(azimuth) * r, y, z: Math.sin(azimuth) * r };
  });
  const links = [];
  for (let i = 0; i < count; i++) {
    const a = points[i];
    for (let j = i + 1; j < count; j++) {
      const b = points[j];
      if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2 < 14.9 / count) links.push([i, j]);
    }
  }
  const pixels = points.map(() => ({ x: 0, y: 0, z: 0, tint: 0 }));
  return { points, links, pixels };
}
const compact = swarm(118);
const full = swarm(232);
const ringSpecs = [
  [.35, -.49, 1.43, 0], [.57, .65, 1.38, 1], [.72, 1.74, 1.30, 0], [.27, -.99, 1.13, 1],
];

function drawHalo(ctx, x, y, radius, colors, glow) {
  const rim = ctx.createRadialGradient(x, y, radius * .12, x, y, radius * 1.66);
  rim.addColorStop(0, rgba(colors[0], .18 * glow));
  rim.addColorStop(.38, "rgba(17,26,81,.48)");
  rim.addColorStop(.61, rgba(colors[1], .22 * glow));
  rim.addColorStop(.83, rgba(colors[0], .08 * glow));
  rim.addColorStop(1, rgba(colors[0], 0));
  ctx.fillStyle = rim;
  ctx.fillRect(x - radius * 1.68, y - radius * 1.68, radius * 3.36, radius * 3.36);
}

function drawRings(ctx, x, y, radius, t, colors, front, fluid) {
  for (let i = 0; i < ringSpecs.length; i++) {
    const [tilt, rotation, scale, tint] = ringSpecs[i];
    const roll = rotation + Math.sin(t * .49 + i) * (.07 + fluid.shear * .15);
    const c = Math.cos(roll), s = Math.sin(roll);
    const start = front ? 0 : Math.PI;
    const r = radius * scale * (1 + fluid.energy * .075);
    const flatten = tilt * (1 + fluid.twist * .25);
    const trace = a => {
      const sway = 1 + Math.sin(a * 4 - t * 3 + i) * fluid.shear * .045;
      const u = Math.cos(a) * r * sway;
      const v = Math.sin(a) * r * flatten * sway;
      return [x + u * c - v * s, y + u * s + v * c];
    };
    ctx.lineWidth = Math.max(.43, radius * (front ? .019 : .010));
    ctx.strokeStyle = colors[tint];
    ctx.globalAlpha = front ? .17 + fluid.glow * .45 : .07 + fluid.glow * .16;
    ctx.beginPath();
    for (let j = 0; j <= 30; j++) {
      const [sx, sy] = trace(start + Math.PI * j / 30);
      if (j === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    if (!front) continue;
    ctx.fillStyle = colors[tint];
    for (let j = 0; j < 6; j++) {
      const a = ((t * (.45 + i * .12) + i + j * 1.05) % TAU + TAU) % TAU;
      if (a > Math.PI) continue;
      const [sx, sy] = trace(a);
      const node = Math.max(.65, radius * (.023 + .15 * fluid.glow * (j % 3 === 0)));
      ctx.globalAlpha = .44 + fluid.glow * .45;
      ctx.beginPath();
      ctx.arc(sx, sy, node, 0, TAU);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

function drawFlow(ctx, x, y, radius, t, colors, fluid) {
  const streams = fluid.energy > .35 ? 6 : 4;
  for (let i = 0; i < streams; i++) {
    const angle = i * (TAU / streams) + Math.sin(t * .34 + i) * .4;
    const c = Math.cos(angle), s = Math.sin(angle);
    ctx.lineWidth = Math.max(.36, radius * (.011 + .01 * fluid.shear));
    ctx.strokeStyle = colors[i % 2];
    ctx.globalAlpha = .07 + .20 * fluid.glow;
    ctx.beginPath();
    for (let j = 0; j <= 30; j++) {
      const u = j / 15 - 1;
      const v = Math.sin(u * 4.3 - t * 2.8 + i) * (.14 + fluid.shear * .23) * (1 - u * u);
      const sx = x + (u * c - v * s) * radius * 1.22;
      const sy = y + (u * s + v * c) * radius * fluid.height;
      if (j === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawSwarm(ctx, net, x, y, radius, t, colors, fluid) {
  const { points, links, pixels } = net;
  const yaw = t * .87 + .61;
  const pitch = .20 + Math.sin(t * .62) * .36;
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  for (let i = 0; i < points.length; i++) {
    const seed = points[i];
    const turn = fluid.twist * seed.y;
    const tx = seed.x * Math.cos(turn) - seed.z * Math.sin(turn);
    const tz = seed.x * Math.sin(turn) + seed.z * Math.cos(turn);
    const ripple = Math.sin(6.3 * seed.y + 3.4 * seed.x - t * 4.2);
    const swell = 1 + ripple * (.035 + fluid.energy * .21) + Math.cos(6 * seed.z + t * 2.4) * fluid.shear * .14;
    const u = tx * cy + tz * sy + ripple * (1 - seed.y ** 2) * fluid.shear * .28;
    const d = tz * cy - tx * sy;
    const yy = seed.y * fluid.height;
    const v = yy * cp - d * sp;
    const depth = (d * cp + yy * sp) * swell;
    const perspective = radius * swell * 4.5 / (4.5 - depth);
    const target = pixels[i];
    target.x = x + u * perspective;
    target.y = y + v * perspective;
    target.z = clamp((depth + 1.28) / 2.56);
    target.tint = u - v * .45 + ripple * .20 > 0 ? 1 : 0;
  }
  ctx.globalCompositeOperation = "lighter";
  ctx.lineWidth = Math.max(.30, radius * .012);
  // Batch the mesh and sparks by depth and colour so a denser orb stays inexpensive.
  for (let tint = 0; tint < 2; tint++) {
    ctx.strokeStyle = ctx.fillStyle = colors[tint];
    for (let band = 0; band < 3; band++) {
      ctx.globalAlpha = (.035 + band * .053) * (.75 + fluid.glow * .56);
      ctx.beginPath();
      for (const [a, b] of links) {
        const p = pixels[a], q = pixels[b];
        if (p.tint !== tint || Math.min(2, Math.floor(Math.min(p.z, q.z) * 3)) !== band) continue;
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
      }
      ctx.stroke();
      ctx.globalAlpha = .15 + band * .24;
      ctx.beginPath();
      for (let i = 0; i < pixels.length; i++) {
        const p = pixels[i];
        if (p.tint !== tint || Math.min(2, Math.floor(p.z * 3)) !== band) continue;
        const spark = Math.max(.36, radius * (.011 + p.z * .019 + (i % 11 === 0 ? .015 : 0)));
        ctx.moveTo(p.x + spark, p.y);
        ctx.arc(p.x, p.y, spark, 0, TAU);
      }
      ctx.fill();
    }
  }
  const core = ctx.createRadialGradient(x, y, 0, x, y, radius * .25);
  core.addColorStop(0, rgba([209, 245, 255], .67 + fluid.glow * .29));
  core.addColorStop(.18, rgba([118, 201, 255], .44 + fluid.energy * .24));
  core.addColorStop(1, rgba([147, 97, 255], 0));
  ctx.globalAlpha = 1;
  ctx.fillStyle = core;
  ctx.fillRect(x - radius * .25, y - radius * .25, radius * .50, radius * .50);
  ctx.globalCompositeOperation = "source-over";
}

export function createAssistantOrb(canvas, { state = "idle", activity = 0 } = {}) {
  const ctx = canvas.getContext("2d", { alpha: true });
  const noop = () => {};
  if (!ctx) return { update: noop, setState: noop, setActivity: noop, pause: noop, resume: noop, destroy: noop };
  const doc = canvas.ownerDocument;
  const win = doc.defaultView;
  const motion = win.matchMedia?.("(prefers-reduced-motion: reduce)");
  const palette = [[...states.idle.cyan], [...states.idle.violet]];
  const fluid = { energy: 0, glow: states.idle.glow, speed: states.idle.speed, height: 1, shear: .25, twist: .15 };
  let mode = Object.hasOwn(states, state) ? state : "idle";
  let input = Number.isFinite(activity) ? clamp(activity) : 0;
  let width = 0, height = 0, dpr = 1;
  let phase = 0, frame = null, last = null;
  let visible = true, paused = false, disposed = false;

  function size() {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(0, rect.width);
    height = Math.max(0, rect.height);
    dpr = Math.min(1.75, win.devicePixelRatio || 1);
    if (!width || !height) return;
    const pixelsWide = Math.ceil(width * dpr);
    const pixelsHigh = Math.ceil(height * dpr);
    if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
    if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
  }

  function paint(dt, snap = false) {
    if (!width || !height) return;
    const target = states[mode];
    const ease = snap ? 1 : 1 - Math.exp(-dt * 11);
    for (let i = 0; i < 3; i++) {
      palette[0][i] = mix(palette[0][i], target.cyan[i], ease);
      palette[1][i] = mix(palette[1][i], target.violet[i], ease);
    }
    for (const key of ["glow", "speed", "height", "shear", "twist"]) fluid[key] = mix(fluid[key], target[key], ease);
    fluid.energy = mix(fluid.energy, clamp(target.drive + (mode === "muted" ? 0 : input * .69)), ease);
    phase += dt * fluid.speed * (1 + fluid.energy * .61);
    const side = Math.min(width, height), x = width / 2, y = height / 2;
    const radius = side * .292 * (1 + fluid.energy * .054 + .013 * Math.sin(phase * 4));
    const colors = palette.map(color => rgba(color));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    drawHalo(ctx, x, y, radius, palette, fluid.glow);
    drawRings(ctx, x, y, radius, phase, colors, false, fluid);
    drawFlow(ctx, x, y, radius, phase, colors, fluid);
    drawSwarm(ctx, side < 108 ? compact : full, x, y, radius, phase, colors, fluid);
    drawRings(ctx, x, y, radius, phase, colors, true, fluid);
  }

  function runs() {
    return !disposed && !paused && visible && !doc.hidden && canvas.isConnected && width > 0 && height > 0 && !motion?.matches;
  }

  function refresh() {
    if (!runs()) {
      if (frame !== null) win.cancelAnimationFrame(frame);
      frame = last = null;
      return;
    }
    if (frame === null) frame = win.requestAnimationFrame(tick);
  }

  function tick(now) {
    frame = null;
    if (!runs()) return;
    const interval = mode === "idle" || mode === "muted" ? QUIET_FRAME_MS : FRAME_MS;
    if (last === null || now - last >= interval - 3) {
      const dt = last === null ? 0 : Math.min(.065, (now - last) / 1000);
      last = now;
      paint(dt);
    }
    refresh();
  }

  function resize() {
    if (disposed) return;
    size();
    paint(0, !runs());
    refresh();
  }

  function preference() {
    paint(0, true);
    refresh();
  }

  function visibilityChanged() {
    if (!disposed && !paused && visible && !doc.hidden && motion?.matches) paint(0, true);
    refresh();
  }

  const observer = typeof win.ResizeObserver === "function" ? new win.ResizeObserver(resize) : null;
  const visibility = typeof win.IntersectionObserver === "function" ? new win.IntersectionObserver(([entry]) => {
    visible = Boolean(entry?.isIntersecting);
    visibilityChanged();
  }) : null;
  observer?.observe(canvas);
  visibility?.observe(canvas);
  win.addEventListener("resize", resize);
  doc.addEventListener("visibilitychange", visibilityChanged);
  motion?.addEventListener?.("change", preference);
  size();
  paint(0, true);
  refresh();

  function update({ state: next, activity: value } = {}) {
    if (disposed) return;
    const changed = Object.hasOwn(states, next) && next !== mode;
    if (changed) mode = next;
    if (Number.isFinite(value)) input = clamp(value);
    if (changed && visible && !doc.hidden && canvas.isConnected) paint(.032, !runs());
    refresh();
  }

  return {
    update,
    setState: next => update({ state: next }),
    setActivity: value => update({ activity: value }),
    pause() {
      paused = true;
      refresh();
    },
    resume() {
      if (disposed) return;
      paused = false;
      resize();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      refresh();
      observer?.disconnect();
      visibility?.disconnect();
      win.removeEventListener("resize", resize);
      doc.removeEventListener("visibilitychange", visibilityChanged);
      motion?.removeEventListener?.("change", preference);
      ctx.clearRect(0, 0, width, height);
    },
  };
}
