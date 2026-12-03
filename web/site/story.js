// The home route is one pinned stage: the hero, three checks, then the result. One scroll value drives the copy,
// the rail, the counters and the point cloud. Adapted from Aceternity's Sticky Scroll Reveal and Magic UI's Number Ticker.
// Under prefers-reduced-motion the steps switch without sliding and the cloud jumps between its states.
import { POINTS, setStory } from "./hero-stage.js";
import { reduce, scramble, spring } from "./kit.js";

const root = document.querySelector(".story");
const slot = root.querySelector(".case-slot");
const steps = [...root.querySelectorAll(".step")];
const rail = root.querySelector(".rail");
const railButtons = [...rail.querySelectorAll("button")];
const result = root.querySelector(".stage-result");
const readout = root.querySelector(".readout");
const countBad = root.querySelector('[data-count="bad"]');
const countGood = root.querySelector('[data-count="good"]');
const heroCtas = root.querySelector(".stage-hero .cta-row");
const resultCtas = result.querySelector(".cta-row");
const numerals = [...root.querySelectorAll("[data-scramble]")];

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const KEYS = [[0, 1196], [0.14, 1196], [0.31, 740], [0.47, 340], [0.62, 110], [0.74, 12], [1, 12]];
const CENTERS = [0.235, 0.395, 0.555];
const REDUCED = [1196, 740, 340, 110];
const fmt = (n) => Math.round(n).toLocaleString("en-US");

function countAt(p) {
  for (let i = 1; i < KEYS.length; i++) {
    if (p <= KEYS[i][0]) {
      const [p0, c0] = KEYS[i - 1], [p1, c1] = KEYS[i];
      return c0 + (c1 - c0) * smooth(p0, p1, p);
    }
  }
  return KEYS[KEYS.length - 1][1];
}

let top = 0, range = 1, p = 0, active = -1, scrambled = false, visible = true, frameId = 0, last = performance.now();
const count = spring(1196, { stiffness: 90, damping: 20 });
const ver = spring(0, { stiffness: 70, damping: 16 });
count.x = count.target = 1196;

function measure() {
  top = root.getBoundingClientRect().top + scrollY;
  range = Math.max(1, root.offsetHeight - innerHeight);
}

function targets() {
  const stepIndex = CENTERS.findIndex((c) => Math.abs(p - c) < 0.08);
  if (reduce) {
    const k = p < 0.14 ? 0 : p < 0.31 ? 1 : p < 0.47 ? 2 : p < 0.62 ? 3 : 4;
    count.target = k === 4 ? 12 : REDUCED[k];
  } else count.target = countAt(p);
  ver.target = smooth(0.5, 0.76, p);
  return stepIndex;
}

function apply() {
  const heroOut = smooth(0.07, 0.15, p);
  root.style.setProperty("--hero-out", reduce ? (heroOut > 0.5 ? 1 : 0) : heroOut.toFixed(3));
  steps.forEach((el, i) => {
    const c = CENTERS[i];
    const on = reduce ? (Math.abs(p - c) < 0.08 ? 1 : 0) : smooth(c - 0.1, c - 0.055, p) * (1 - smooth(c + 0.055, c + 0.1, p));
    el.style.setProperty("--on", on.toFixed(3));
    el.dataset.on = String(on > 0.5);
  });
  const railOn = smooth(0.11, 0.16, p) * (1 - smooth(0.745, 0.785, p));
  rail.style.setProperty("--rail", railOn.toFixed(3));
  rail.dataset.on = String(railOn > 0.5);
  rail.inert = railOn <= 0.5;
  heroCtas.inert = heroOut > 0.5;
  rail.style.setProperty("--rail-fill", clamp((p - 0.15) / 0.59).toFixed(3));
  const now = CENTERS.findIndex((c) => Math.abs(p - c) < 0.08);
  if (now !== active) {
    active = now;
    railButtons.forEach((b, i) => { if (i === now) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current"); });
  }
  const resultOn = reduce ? (p > 0.78 ? 1 : 0) : smooth(0.77, 0.83, p);
  result.style.setProperty("--on", resultOn.toFixed(3));
  result.dataset.on = String(resultOn > 0.5);
  resultCtas.inert = resultOn <= 0.5;
  if (resultOn > 0.4 && !scrambled) {
    scrambled = true;
    numerals.forEach((el) => scramble(el.firstChild, el.dataset.scramble, { glyphs: "0123456789", duration: 900 }));
  }
}

function render(now) {
  frameId = 0;
  const dt = Math.min(0.05, (now - last) / 1000) || 0.016;
  last = now;
  const y = scrollY - top;
  p = clamp(y / range);
  const near = y > -innerHeight && y < range + innerHeight;
  const wasVisible = visible;
  visible = near && document.body.dataset.route === "home";
  document.body.dataset.head = root.getBoundingClientRect().bottom > 70 ? "ink" : "bone";
  targets();
  apply();
  const c = reduce ? count.target : count.step(dt);
  const v = reduce ? ver.target : ver.step(dt);
  const r = slot.getBoundingClientRect();
  setStory({ count: c, ver: v, progress: p, visible, slot: { x: r.left, y: r.top, w: r.width, h: r.height } });
  const mid = p > 0.15 && p < 0.78;
  readout.dataset.mid = String(mid);
  const shown = Math.round(c);
  countBad.textContent = mid ? "—" : fmt(shown);
  countGood.textContent = mid ? "—" : fmt(POINTS - shown);
  const settling = !reduce && (count.v || count.x !== count.target || ver.x !== ver.target);
  if (settling && visible) schedule();
  else if (wasVisible !== visible) setStory({ visible });
}

function schedule() { if (!frameId) frameId = requestAnimationFrame(render); }

railButtons.forEach((b, i) => b.addEventListener("click", () => {
  scrollTo({ top: top + range * CENTERS[i], behavior: reduce ? "auto" : "smooth" });
}));
addEventListener("scroll", schedule, { passive: true });
addEventListener("resize", () => { measure(); schedule(); });
addEventListener("routechange", () => { measure(); last = performance.now(); schedule(); });
document.fonts?.ready.then(() => { measure(); schedule(); });
new ResizeObserver(() => { measure(); schedule(); }).observe(root);
measure();
schedule();
