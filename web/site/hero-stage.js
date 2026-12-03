// Hero point cloud. The case from the original landing, now carrying the argument:
// 4,000 points, one per simulated restock. Orange points are restocks that closed falsely.
// Scroll (see story.js) returns them to the case; the pointer holds an inspection lens that pulls nearby ones home.
// Decorative: pointer-events none, no app state. Pauses off screen. Holds still for prefers-reduced-motion.
import { cerealBox } from "../../app/fx/shapes.js";
import { reduce, spring } from "./kit.js";

export const POINTS = 4000;
const canvas = document.getElementById("fx-stage");
const gl = canvas?.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: true });
const lensEl = document.querySelector(".lens");

const VS = [
  "attribute vec3 aPos; attribute vec4 aRnd;",
  "uniform vec2 uRes, uCenter, uLens;",
  "uniform float uUnit, uRotY, uRotX, uTime, uDpr, uCount, uBand, uVer, uSize, uLensR, uSX, uSY, uMotion;",
  "varying vec3 vCol; varying float vA;",
  "vec3 rot(vec3 p){",
  "  float cy = cos(uRotY), sy = sin(uRotY);",
  "  p = vec3(cy*p.x + sy*p.z, p.y, -sy*p.x + cy*p.z);",
  "  float cx = cos(uRotX), sx = sin(uRotX);",
  "  return vec3(p.x, cx*p.y - sx*p.z, sx*p.y + cx*p.z);",
  "}",
  "vec2 px(vec3 p){ float k = 4.2/(4.2 - p.z); return vec2(uCenter.x + p.x*uUnit*k, uCenter.y - p.y*uUnit*k); }",
  "void main(){",
  "  float h = fract(aRnd.z*7.31 + aRnd.w*3.17);",
  "  vec3 bone = vec3(.914,.902,.863), grn = vec3(.42,.86,.62), org = vec3(1.,.54,.36);",
  "  float w = clamp((uCount - aRnd.x - .5)/uBand + .5, 0., 1.);",
  "  vec3 d = aRnd.yzw*2.0 - 1.0;",
  "  float g = fract(sin(aRnd.y*91.7 + aRnd.z*47.3)*43758.5);",
  "  vec3 dir = normalize(aPos*vec3(1.5, 1.0, 2.6) + d*.55 + vec3(.0001));",
  "  float far = .08 + .4*g*g*g + .16*g;",
  "  vec3 off = dir*far*vec3(uSX, uSY, .35);",
  "  off += vec3(sin(uTime*.5 + aRnd.y*40.), cos(uTime*.45 + aRnd.z*40.), sin(uTime*.4 + aRnd.w*40.))*.035*uMotion;",
  "  vec3 right = rot(aPos);",
  "  vec3 wrong = rot(aPos + off);",
  "  float lens = uLensR > 0. ? 1.0 - smoothstep(uLensR*.4, uLensR, distance(px(wrong), uLens)) : 0.;",
  "  float wv = w*(1.0 - lens);",
  "  vec3 pos = mix(right, wrong, wv);",
  "  vec2 p2 = px(pos);",
  "  gl_Position = vec4(p2.x/uRes.x*2.0 - 1.0, 1.0 - p2.y/uRes.y*2.0, 0.0, 1.0);",
  "  float k = 4.2/(4.2 - pos.z);",
  "  float foc = 1.0 - smoothstep(12., 90., uCount);",
  "  gl_PointSize = uSize*(.85 + .5*h)*(1.0 + .4*wv + 2.2*foc*wv)*uDpr*k;",
  "  vCol = mix(mix(bone, grn, uVer), org, wv);",
  "  vA = mix(.5, 1.0, clamp((pos.z + .4)/.8, 0., 1.));",
  "}",
].join("\n");
const FS = [
  "precision mediump float; varying vec3 vCol; varying float vA;",
  "void main(){ float a = 1.0 - smoothstep(.38, .5, length(gl_PointCoord - .5)); gl_FragColor = vec4(vCol*a*vA, a*vA); }",
].join("\n");

const state = { count: 1196, ver: 0, progress: 0, visible: true, slot: null };
export function setStory(next) { Object.assign(state, next); schedule(); }

function start() {
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    gl.attachShader(prog, sh);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const U = {};
  for (let i = 0, n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); i < n; i++) { const name = gl.getActiveUniform(prog, i).name; U[name] = gl.getUniformLocation(prog, name); }
  const aPos = gl.getAttribLocation(prog, "aPos"), aRnd = gl.getAttribLocation(prog, "aRnd");

  let seed = 7;
  const rand = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const perm = Array.from({ length: POINTS }, (_, i) => i);
  for (let i = POINTS - 1; i > 0; i--) { const j = (rand() * (i + 1)) | 0; [perm[i], perm[j]] = [perm[j], perm[i]]; }
  const rnd = new Float32Array(POINTS * 4);
  for (let i = 0; i < POINTS; i++) { rnd[i * 4] = perm[i]; rnd[i * 4 + 1] = rand(); rnd[i * 4 + 2] = rand(); rnd[i * 4 + 3] = rand(); }
  const mk = (data) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
  const bCase = mk(cerealBox(POINTS)), bRnd = mk(rnd);
  gl.disable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  let mx = 0, my = 0, smx = 0, smy = 0, last = performance.now(), clock = 0, running = false;
  const lens = { x: -999, y: -999, tx: -999, ty: -999, on: false, r: 0 };
  const band = spring(1, { stiffness: 60, damping: 14 });
  let prevCount = state.count, shownBand = 1;

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  function draw(dt) {
    const W = innerWidth, H = innerHeight, dpr = canvas.width / W;
    const slot = state.slot || { x: W * 0.6, y: H * 0.15, w: W * 0.36, h: H * 0.6 };
    const unit = Math.min((slot.h * 0.74) / 1.15, (slot.w * 0.8) / 0.86);
    const sx = Math.min(0.85, Math.max(0.6, (slot.w * 0.5) / unit * 0.8));
    const sy = Math.min(0.8, Math.max(0.6, (slot.h * 0.5) / unit * 0.75));

    const rate = dt > 0 ? Math.abs(state.count - prevCount) / dt : 0;
    prevCount = state.count;
    band.target = reduce ? 1 : 1 + Math.min(70, rate * 0.05);
    shownBand = band.step(dt || 0.016);

    smx += (mx - smx) * Math.min(1, dt * 2.5); smy += (my - smy) * Math.min(1, dt * 2.5);
    lens.x += (lens.tx - lens.x) * Math.min(1, dt * 14); lens.y += (lens.ty - lens.y) * Math.min(1, dt * 14);
    const lensR = lens.on && !reduce ? lens.r : 0;
    if (lensEl) {
      lensEl.style.transform = "translate(" + lens.x.toFixed(1) + "px," + lens.y.toFixed(1) + "px)";
      lensEl.dataset.on = String(lens.on && !reduce && state.visible);
    }

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(U.uRes, W, H);
    gl.uniform2f(U.uCenter, slot.x + slot.w / 2, slot.y + slot.h / 2);
    gl.uniform2f(U.uLens, lens.x, lens.y);
    gl.uniform1f(U.uUnit, unit);
    gl.uniform1f(U.uRotY, -0.55 + clock * 0.16 + state.progress * 1.15 + smx * 0.35);
    gl.uniform1f(U.uRotX, 0.2 + smy * 0.12);
    gl.uniform1f(U.uTime, clock);
    gl.uniform1f(U.uDpr, dpr);
    gl.uniform1f(U.uCount, state.count);
    gl.uniform1f(U.uBand, shownBand);
    gl.uniform1f(U.uVer, state.ver);
    gl.uniform1f(U.uLensR, lensR);
    gl.uniform1f(U.uSX, sx);
    gl.uniform1f(U.uSY, sy);
    gl.uniform1f(U.uMotion, reduce ? 0 : 1);

    const bind = (pos, rr) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, pos); gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, rr); gl.enableVertexAttribArray(aRnd); gl.vertexAttribPointer(aRnd, 4, gl.FLOAT, false, 0, 0);
    };
    gl.uniform1f(U.uSize, W < 760 ? 3.1 : 3.6);
    bind(bCase, bRnd);
    gl.drawArrays(gl.POINTS, 0, POINTS);
  }

  function frame(now) {
    running = false;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!reduce) clock += dt;
    draw(dt);
    if (!reduce && state.visible) schedule();
  }
  scheduleImpl = () => {
    if (running || document.hidden || document.body.dataset.route !== "home") return;
    if (!state.visible && !reduce) return;
    running = true;
    requestAnimationFrame(frame);
  };

  addEventListener("resize", () => { resize(); schedule(); });
  addEventListener("routechange", () => { last = performance.now(); schedule(); });
  document.addEventListener("visibilitychange", () => { last = performance.now(); schedule(); });
  addEventListener("pointermove", (ev) => {
    mx = ev.clientX / innerWidth - 0.5; my = ev.clientY / innerHeight - 0.5;
    const mouse = ev.pointerType !== "touch";
    lens.tx = ev.clientX; lens.ty = ev.clientY; lens.on = mouse;
    lens.r = Math.max(70, Math.min(120, innerWidth * 0.09));
    lensEl?.style.setProperty("--lens-r", lens.r + "px");
    if (!lens.x || lens.x < -900) { lens.x = lens.tx; lens.y = lens.ty; }
    schedule();
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => { lens.on = false; schedule(); });
  resize();
  schedule();
}

let scheduleImpl = () => {};
function schedule() { scheduleImpl(); }

try {
  if (gl) start();
  else document.documentElement.classList.add("no-webgl");
} catch (err) {
  console.warn("hero stage off:", err.message);
  document.documentElement.classList.add("no-webgl");
}
