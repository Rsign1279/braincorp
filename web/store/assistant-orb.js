// Canvas 2D projection keeps the voice avatar independent of the store's WebGL context.
const TAU = 2 * Math.PI;
const FRAME_MS = 1000 / 32;
const states = {
  idle: { primary: [72, 211, 251], secondary: [143, 102, 247], glow: .29, drive: .10, speed: .40 },
  listening: { primary: [99, 243, 251], secondary: [125, 137, 255], glow: .41, drive: .23, speed: .56 },
  hearing: { primary: [110, 255, 243], secondary: [171, 139, 255], glow: .54, drive: .35, speed: .74 },
  thinking: { primary: [119, 180, 255], secondary: [186, 123, 255], glow: .47, drive: .27, speed: .67 },
  speaking: { primary: [106, 244, 252], secondary: [203, 134, 255], glow: .54, drive: .35, speed: .76 },
  muted: { primary: [102, 141, 151], secondary: [128, 123, 156], glow: .19, drive: .03, speed: .18 },
};

function sphere(count) {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const points = Array.from({ length: count }, (_, i) => {
    const y = 1 - 2 * (i + .5) / count;
    const r = Math.sqrt(1 - y * y);
    return [Math.cos(i * golden) * r, y, Math.sin(i * golden) * r];
  });
  const links = [];
  const threshold = 15.6 / count;
  for (let i = 0; i < count; i++) {
    const a = points[i];
    for (let j = i + 1; j < count; j++) {
      const b = points[j];
      const d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
      if (d < threshold) links.push([i, j]);
    }
  }
  return { points, links };
}

const compact = sphere(67);
const full = sphere(148);
const ringPlanes = [
  { radius: 1.33, tilt: .46, roll: -.39, color: 0, opacity: .55, phase: .4 },
  { radius: 1.40, tilt: .67, roll: .68, color: 1, opacity: .42, phase: 2.1 },
  { radius: 1.19, tilt: .74, roll: 1.49, color: 0, opacity: .24, phase: 4.0 },
];

const clamp = value => Math.max(0, Math.min(1, value));
const mix = (from, to, amount) => from + (to - from) * amount;
const rgb = ([r, g, b]) => `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`;
const rgba = ([r, g, b], alpha) => `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${alpha})`;

function makeHalo(ctx, x, y, radius, colors, glow) {
  const light = ctx.createRadialGradient(x - radius * .18, y - radius * .16, radius * .18, x, y, radius * 1.65);
  light.addColorStop(0, rgba(colors[0], glow * .22));
  light.addColorStop(.49, rgba(colors[1], glow * .30));
  light.addColorStop(.70, rgba(colors[1], glow * .12));
  light.addColorStop(1, rgba(colors[1], 0));
  ctx.fillStyle = light;
  ctx.beginPath();
  ctx.arc(x, y, radius * 1.65, 0, TAU);
  ctx.fill();
}

function drawNucleus(ctx, x, y, radius, colors, glow) {
  const core = ctx.createRadialGradient(x - radius * .32, y - radius * .35, radius * .08, x, y, radius * 1.08);
  core.addColorStop(0, rgba(colors[0], glow * .35));
  core.addColorStop(.48, "rgba(24, 41, 82, .52)");
  core.addColorStop(.78, rgba(colors[1], glow * .46));
  core.addColorStop(.94, "rgba(14, 21, 45, .18)");
  core.addColorStop(1, "rgba(12, 17, 35, 0)");
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.ellipse(x, y, radius * 1.03, radius * 1.03, 0, 0, TAU);
  ctx.fill();
}

function drawRings(ctx, centerX, centerY, radius, time, colors, front, glow, energy) {
  for (const ring of ringPlanes) {
    const roll = ring.roll + Math.sin(time * .38 + ring.phase) * .111;
    const tilt = ring.tilt + Math.sin(time * .45 + ring.phase) * (.042 + energy * .025);
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    const orbit = ring.radius * radius * (1 + energy * .035);
    const trace = theta => {
      const u = orbit * Math.cos(theta);
      const v = orbit * Math.sin(theta) * tilt;
      return [centerX + u * cr - v * sr, centerY + u * sr + v * cr];
    };
    const start = front ? 0 : Math.PI;
    ctx.strokeStyle = colors[ring.color];
    ctx.lineWidth = Math.max(.42, radius * (front ? .015 : .010));
    ctx.globalAlpha = ring.opacity * (front ? .54 + glow * .56 : .30);
    ctx.beginPath();
    for (let i = 0; i <= 36; i++) {
      const [x, y] = trace(start + Math.PI * i / 36);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    if (!front) continue;

    const angle = (time * (1.20 + ring.tilt * .56) + ring.phase) % TAU;
    if (angle >= Math.PI) continue;
    const [x, y] = trace(angle);
    ctx.fillStyle = colors[ring.color];
    ctx.globalAlpha = ring.opacity * (.70 + energy * .23);
    ctx.beginPath();
    ctx.arc(x, y, Math.max(.55, radius * .033), 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawNetwork(ctx, net, projected, centerX, centerY, radius, phase, colors, glow, energy) {
  const yaw = phase * 1.14 + .62;
  const pitch = .19 + Math.sin(phase * .61) * .20;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const ripple = .037 + energy * .095;
  for (let i = 0; i < net.points.length; i++) {
    const [x, y, z] = net.points[i];
    const breath = 1 + ripple * (
      .57 * Math.sin(phase * 2.05 + 4.2 * x - 4.8 * y + 2.7 * z)
      + .43 * Math.cos(phase * 1.47 + 7.1 * y + 2.9 * z)
    );
    const u = x * cy + z * sy;
    const d = z * cy - x * sy;
    const v = y * cp - d * sp;
    const depth = (d * cp + y * sp) * breath;
    const scale = radius * breath * 3.9 / (3.9 - depth);
    const point = projected[i];
    point.x = centerX + u * scale;
    point.y = centerY + v * scale;
    point.z = (depth + 1.15) / 2.30;
    point.tint = u - v * .58 > .08 ? 1 : 0;
  }
  ctx.globalCompositeOperation = "lighter";
  ctx.lineWidth = Math.max(.32, radius * .010);
  for (const [a, b] of net.links) {
    const p = projected[a];
    const q = projected[b];
    const depth = Math.min(p.z, q.z);
    ctx.strokeStyle = colors[p.tint];
    ctx.globalAlpha = (.016 + depth * depth * .18) * (.73 + glow * .45);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
    ctx.stroke();
  }
  for (let i = 0; i < net.points.length; i++) {
    const p = projected[i];
    const flicker = .76 + .24 * Math.sin(i * 2.18 + phase * 1.9);
    const pointRadius = Math.max(.37, radius * (.009 + .020 * p.z ** 1.6));
    const opacity = (.09 + .62 * p.z ** 1.4) * flicker;
    ctx.fillStyle = colors[p.tint];
    if (i % 7 === 0 && p.z > .58 && radius > 15) {
      ctx.globalAlpha = opacity * (.12 + .15 * glow);
      ctx.beginPath();
      ctx.arc(p.x, p.y, pointRadius * 2.55, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = opacity;
    ctx.beginPath();
    ctx.arc(p.x, p.y, pointRadius, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
}

export function createAssistantOrb(canvas, { state = "idle", activity = 0 } = {}) {
  const ctx = canvas.getContext("2d", { alpha: true });
  const noop = () => {};
  if (!ctx) return { update: noop, setState: noop, setActivity: noop, pause: noop, resume: noop, destroy: noop };
  const doc = canvas.ownerDocument;
  const win = doc.defaultView;
  const motion = win.matchMedia?.("(prefers-reduced-motion: reduce)");
  const colors = [[...states.idle.primary], [...states.idle.secondary]];
  const projected = Array.from({ length: full.points.length }, () => ({ x: 0, y: 0, z: 0, tint: 0 }));
  let mode = Object.hasOwn(states, state) ? state : "idle";
  let input = Number.isFinite(activity) ? clamp(activity) : 0;
  let glow = states.idle.glow;
  let energy = 0;
  let speed = states.idle.speed;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let phase = 0;
  let frame = null;
  let last = null;
  let visible = true;
  let paused = false;
  let disposed = false;

  function size() {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(0, rect.width);
    height = Math.max(0, rect.height);
    dpr = Math.min(2, win.devicePixelRatio || 1);
    if (!width || !height) return;
    const pixelsWide = Math.ceil(width * dpr);
    const pixelsHigh = Math.ceil(height * dpr);
    if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
    if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
  }

  function paint(dt, snap = false) {
    if (!width || !height) return;
    const target = states[mode];
    const ease = snap ? 1 : 1 - Math.exp(-dt * 7.5);
    for (let i = 0; i < 3; i++) {
      colors[0][i] = mix(colors[0][i], target.primary[i], ease);
      colors[1][i] = mix(colors[1][i], target.secondary[i], ease);
    }
    glow = mix(glow, target.glow, ease);
    energy = mix(energy, clamp(target.drive + (mode === "muted" ? 0 : input * .82)), ease);
    speed = mix(speed, target.speed, ease);
    phase += dt * speed * (1 + energy * .48);
    const side = Math.min(width, height);
    const x = width / 2;
    const y = height / 2;
    const radius = side * .318 * (1 + .052 * energy + .012 * Math.sin(phase * 2.06));
    const shades = colors.map(rgb);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    makeHalo(ctx, x, y, radius, colors, glow);
    drawRings(ctx, x, y, radius, phase, shades, false, glow, energy);
    drawNucleus(ctx, x, y, radius, colors, glow);
    drawNetwork(ctx, side < 78 ? compact : full, projected, x, y, radius, phase, shades, glow, energy);
    drawRings(ctx, x, y, radius, phase, shades, true, glow, energy);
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
    if (last === null || now - last >= FRAME_MS - 1) {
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

  const observer = typeof win.ResizeObserver === "function" ? new win.ResizeObserver(resize) : null;
  const intersection = typeof win.IntersectionObserver === "function"
    ? new win.IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting);
      refresh();
    }) : null;
  observer?.observe(canvas);
  intersection?.observe(canvas);
  win.addEventListener("resize", resize);
  doc.addEventListener("visibilitychange", refresh);
  motion?.addEventListener?.("change", preference);
  size();
  paint(0, true);
  refresh();

  function update({ state: next, activity: value } = {}) {
    if (disposed) return;
    const changed = Object.hasOwn(states, next) && next !== mode;
    if (changed) mode = next;
    if (Number.isFinite(value)) input = clamp(value);
    if (changed && !runs() && visible && !doc.hidden && canvas.isConnected) paint(0, true);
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
      intersection?.disconnect();
      win.removeEventListener("resize", resize);
      doc.removeEventListener("visibilitychange", refresh);
      motion?.removeEventListener?.("change", preference);
      ctx.clearRect(0, 0, width, height);
    },
  };
}
