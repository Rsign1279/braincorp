// Small vanilla ports used by the site. Sources are credited in docs/ART-DIRECTION.md.
//   spring: the damping model behind Motion Primitives' Magnetic and Magic UI's Number Ticker.
//   scramble: Motion Primitives' Text Scramble, with the left-to-right lock-in used by React Bits' Scrambled Text.
//   magnetic: Motion Primitives' Magnetic (range and intensity), measured from the element's edge.
// Everything here is off under prefers-reduced-motion, and magnetic needs a fine pointer.
export const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;

export function spring(value, { stiffness = 120, damping = 22 } = {}) {
  const s = { x: value, v: 0, target: value };
  s.step = (dt) => {
    const h = Math.min(dt, 1 / 30);
    s.v += (-stiffness * (s.x - s.target) - damping * s.v) * h;
    s.x += s.v * h;
    if (Math.abs(s.x - s.target) < 1e-4 && Math.abs(s.v) < 1e-4) { s.x = s.target; s.v = 0; }
    return s.x;
  };
  return s;
}

export function scramble(node, final, { duration = 700, glyphs = "01<>/+=#:" } = {}) {
  if (reduce || !node) { if (node) node.nodeValue = final; return; }
  const id = (node._scramble = (node._scramble || 0) + 1);
  const start = performance.now();
  let last = 0;
  const chars = [...final];
  const run = (now) => {
    if (node._scramble !== id) return;
    if (now - last < 38) { requestAnimationFrame(run); return; }
    last = now;
    const t = Math.min(1, (now - start) / duration);
    let out = "";
    for (let i = 0; i < chars.length; i++) {
      const c = chars[i];
      out += c === " " || c === "." || c === "," || c === "%" || t * chars.length > i + 0.4 ? c : glyphs[(Math.random() * glyphs.length) | 0];
    }
    node.nodeValue = t < 1 ? out : final;
    if (t < 1) requestAnimationFrame(run);
  };
  requestAnimationFrame(run);
}

export function magnetic(el, { range = 96, intensity = 0.32 } = {}) {
  if (reduce || !fine) return;
  const s = { x: spring(0, { stiffness: 190, damping: 18 }), y: spring(0, { stiffness: 190, damping: 18 }) };
  let raf = 0, prev = 0;
  const frame = (now) => {
    const dt = Math.min(0.05, (now - prev) / 1000 || 0.016);
    prev = now;
    const x = s.x.step(dt), y = s.y.step(dt);
    el.style.transform = "translate(" + x.toFixed(2) + "px," + y.toFixed(2) + "px)";
    if (s.x.v || s.y.v || s.x.x !== s.x.target || s.y.x !== s.y.target) raf = requestAnimationFrame(frame);
    else { raf = 0; if (!x && !y) el.style.transform = ""; }
  };
  const kick = () => { if (!raf) { prev = performance.now(); raf = requestAnimationFrame(frame); } };
  addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    const r = el.getBoundingClientRect();
    const ox = s.x.x, oy = s.y.x;
    const left = r.left - ox, top = r.top - oy;
    const cx = left + r.width / 2, cy = top + r.height / 2;
    const dx = Math.max(left - e.clientX, 0, e.clientX - (left + r.width));
    const dy = Math.max(top - e.clientY, 0, e.clientY - (top + r.height));
    const edge = Math.hypot(dx, dy);
    if (edge > range) { s.x.target = 0; s.y.target = 0; } else {
      const k = (1 - edge / range) * intensity;
      s.x.target = (e.clientX - cx) * k;
      s.y.target = (e.clientY - cy) * k;
    }
    kick();
  }, { passive: true });
}
