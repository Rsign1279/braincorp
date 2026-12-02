// Landing-page particle stage. Purely decorative: pointer-events none, no app state.
// Offline, zero-dependency WebGL. Pauses when the tab is hidden or the console is on screen,
// and holds still for prefers-reduced-motion.
import { cerealBox, tote, ribbons, wave, rig, dust, cage } from "./shapes.js";

const canvas = document.getElementById("fx-stage");
const gl = canvas?.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: true });
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

const VS = `
attribute vec3 aPos; attribute float aSeed;
uniform float uRotY, uRotX, uAspect, uSize, uDpr, uTime, uScale, uTw;
uniform vec3 uOffset;
varying float vA; varying float vT;
void main(){
  vec3 p = aPos * uScale;
  float cy = cos(uRotY), sy = sin(uRotY);
  p = vec3(cy*p.x + sy*p.z, p.y, -sy*p.x + cy*p.z);
  float cx = cos(uRotX), sx = sin(uRotX);
  p = vec3(p.x, cx*p.y - sx*p.z, sx*p.y + cx*p.z);
  p += uOffset;
  float d = 4.2 - p.z;
  float f = 1.9;
  gl_Position = vec4(p.x*f/uAspect, p.y*f, 0.0, d);
  float big = step(0.975, fract(aSeed*13.7)) * 2.4;
  gl_PointSize = d > 0.2 ? uSize * uDpr * (0.55 + 1.1*fract(aSeed*7.31) + big) * (4.2 / d) : 0.0;
  vA = mix(1.0, 0.55 + 0.45*sin(uTime*2.3 + aSeed*61.0), uTw) * (1.0 + big*0.6);
  vT = fract(aSeed*3.17);
}`;
const FS = `
precision mediump float;
uniform float uAlpha;
varying float vA; varying float vT;
void main(){
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d); a *= a;
  vec3 c = vT > 0.55 ? vec3(0.90,0.72,1.0) : (vT > 0.35 ? vec3(0.98,0.80,0.98) : vec3(1.0,0.97,1.0));
  float k = a * vA * uAlpha;
  gl_FragColor = vec4(c*k, k);
}`;
const LVS = `
attribute vec3 aPos;
uniform float uRotY, uRotX, uAspect, uScale; uniform vec3 uOffset;
varying float vY;
void main(){
  vec3 p = aPos * uScale;
  float cy = cos(uRotY), sy = sin(uRotY);
  p = vec3(cy*p.x + sy*p.z, p.y, -sy*p.x + cy*p.z);
  float cx = cos(uRotX), sx = sin(uRotX);
  p = vec3(p.x, cx*p.y - sx*p.z, sx*p.y + cx*p.z);
  p += uOffset; vY = aPos.y;
  gl_Position = vec4(p.x*1.9/uAspect, p.y*1.9, 0.0, 4.2 - p.z);
}`;
const LFS = `
precision mediump float; uniform float uAlpha; varying float vY;
void main(){ float k = uAlpha * (0.55 + 0.45*smoothstep(-1.2, 1.2, vY)); gl_FragColor = vec4(vec3(0.80,0.78,0.95)*k, k); }`;

function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  const nu = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < nu; i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
  return { p, u, aPos: gl.getAttribLocation(p, "aPos"), aSeed: gl.getAttribLocation(p, "aSeed") };
}

const smooth = (x) => x * x * (3 - 2 * x);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;

function start() {
  const small = innerWidth < 760;
  const N = small ? 5200 : 9000;
  const ND = small ? 260 : 520;

  const box = cerealBox(N);
  const shapes = [
    // offset, scale, base rotation, spin, tilt, cage alpha, twinkle
    { get: () => box, off: [0, 0.02, 0], scale: small ? 0.8 : 1.2, rot: -0.5, spin: 0.22, tilt: 0.22, cage: 0.055, bob: 1 },
    { get: ribbons(N), off: [0, 0.05, 0], scale: 1.0, rot: 0.15, spin: 0.0, tilt: 0.12, cage: 0.02, bob: 0 },
    { get: (() => { const t = tote(N); return () => t; })(), off: [0, -0.05, 0], scale: small ? 0.8 : 1.1, rot: -0.65, spin: 0.16, tilt: 0.3, cage: 0.05, bob: 1 },
    { get: wave(N), off: [-0.2, -0.35, -0.4], scale: 1.0, rot: -0.35, spin: 0.0, tilt: 0.42, cage: 0.0, bob: 0 },
    { get: () => box, off: [0, -0.05, 0], scale: small ? 0.95 : 1.6, rot: 0.55, spin: 0.14, tilt: 0.38, cage: 0.06, bob: 0, rig: true },
  ];
  const loadRig = (tries) => rig(N, "/cad/web/concept_rig_points.bin").then((pts) => {
    shapes[4].get = () => pts;
    dirty = true; schedule();
  }).catch((err) => {
    if (tries > 0) setTimeout(() => loadRig(tries - 1), 700);
    else console.warn("rig points unavailable:", err.message);
  });
  setTimeout(() => loadRig(4), 300);

  const seeds = new Float32Array(N), dirs = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    seeds[i] = Math.random();
    const th = Math.random() * Math.PI * 2, ph = Math.acos(Math.random() * 2 - 1);
    dirs[i * 3] = Math.sin(ph) * Math.cos(th); dirs[i * 3 + 1] = Math.sin(ph) * Math.sin(th) * 0.6; dirs[i * 3 + 2] = Math.cos(ph);
  }
  const pos = new Float32Array(N * 3);
  const dseeds = new Float32Array(ND).map(() => Math.random());

  const P = program(VS, FS), L = program(LVS, LFS);
  const mk = (data, usage = gl.STATIC_DRAW) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, usage); return b; };
  const bPos = mk(pos, gl.DYNAMIC_DRAW), bSeed = mk(seeds);
  const bDust = mk(dust(ND)), bDseed = mk(dseeds);
  const cageVerts = cage(); const bCage = mk(cageVerts);

  gl.disable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const sections = [...document.querySelectorAll("[data-shape]")];
  const consoleEl = document.getElementById("console");
  let t = 0, ts = 0, mx = 0, my = 0, smx = 0, smy = 0, last = performance.now(), clock = 0, running = false, dirty = true;

  function scrollT() {
    const mid = innerHeight / 2;
    const c = sections.map((s) => { const r = s.getBoundingClientRect(); return r.top + r.height / 2 - mid; });
    if (!c.length || c[0] >= 0) return 0;
    for (let k = 0; k < c.length - 1; k++) if (c[k] <= 0 && c[k + 1] > 0) return k + -c[k] / (c[k + 1] - c[k]);
    return c.length - 1;
  }

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, small ? 2 : 1.5);
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    dirty = true;
  }

  function frame(now) {
    running = false;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!reduce) clock += dt;
    t = scrollT();
    ts = reduce ? t : ts + (t - ts) * Math.min(1, dt * 3.2);
    smx += (mx - smx) * Math.min(1, dt * 2.5); smy += (my - smy) * Math.min(1, dt * 2.5);

    const k = clamp(Math.floor(ts), 0, shapes.length - 1);
    const k2 = Math.min(k + 1, shapes.length - 1);
    const fr = clamp(ts - k, 0, 1);
    const A = shapes[k], B = shapes[k2];
    const pa = A.get(clock), pb = k2 === k ? pa : B.get(clock);
    const amp = reduce ? 0 : 0.9;
    for (let i = 0; i < N; i++) {
      const s = seeds[i];
      const e = smooth(clamp((fr * 1.6 - s * 0.6), 0, 1));
      const burst = Math.sin(Math.PI * e) * amp * (0.5 + s);
      const j = i * 3;
      const sw = e * Math.PI * 0.8;
      const bx = mix(pa[j], pb[j], e), bz = mix(pa[j + 2], pb[j + 2], e);
      pos[j] = bx + dirs[j] * burst + Math.sin(clock * 0.9 + s * 30) * 0.006 + Math.sin(sw) * burst * 0.4;
      pos[j + 1] = mix(pa[j + 1], pb[j + 1], e) + dirs[j + 1] * burst + Math.cos(clock * 0.8 + s * 40) * 0.006;
      pos[j + 2] = bz + dirs[j + 2] * burst;
    }
    const e = smooth(fr);
    const L2 = (key) => mix(A[key], B[key], e);
    const off = [0, 1, 2].map((d) => mix(A.off[d], B.off[d], e));
    off[1] += mix(A.bob, B.bob, e) * Math.sin(clock * 0.9) * 0.05;
    const rotY = L2("rot") + clock * L2("spin") + smx * 0.35;
    const rotX = L2("tilt") + smy * 0.15;
    const scale = L2("scale");
    const aspect = canvas.width / canvas.height;
    const dpr = canvas.width / innerWidth;

    // Fade the stage as the operator console scrolls in.
    const ct = consoleEl ? consoleEl.getBoundingClientRect().top : innerHeight;
    const vis = clamp(ct / innerHeight, 0, 1);
    canvas.style.opacity = String(0.18 + 0.82 * vis);

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    // Cage
    const cageA = L2("cage") * (shapes[k].rig || shapes[k2].rig ? 1 : 1);
    if (cageA > 0.003) {
      gl.useProgram(L.p);
      gl.bindBuffer(gl.ARRAY_BUFFER, bCage);
      gl.enableVertexAttribArray(L.aPos); gl.vertexAttribPointer(L.aPos, 3, gl.FLOAT, false, 0, 0);
      gl.uniform1f(L.u.uRotY, clock * 0.05 + smx * 0.2); gl.uniform1f(L.u.uRotX, 0.08 + smy * 0.05);
      gl.uniform1f(L.u.uAspect, aspect); gl.uniform1f(L.u.uScale, small ? 0.62 : 0.82);
      gl.uniform3f(L.u.uOffset, off[0], off[1], off[2] - 0.2); gl.uniform1f(L.u.uAlpha, cageA);
      gl.drawArrays(gl.LINES, 0, cageVerts.length / 3);
    }

    gl.useProgram(P.p);
    gl.uniform1f(P.u.uAspect, aspect); gl.uniform1f(P.u.uDpr, dpr); gl.uniform1f(P.u.uTime, clock);
    // Dust
    gl.bindBuffer(gl.ARRAY_BUFFER, bDust);
    gl.enableVertexAttribArray(P.aPos); gl.vertexAttribPointer(P.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, bDseed);
    gl.enableVertexAttribArray(P.aSeed); gl.vertexAttribPointer(P.aSeed, 1, gl.FLOAT, false, 0, 0);
    gl.uniform1f(P.u.uRotY, clock * 0.01 + smx * 0.08); gl.uniform1f(P.u.uRotX, smy * 0.04);
    gl.uniform1f(P.u.uScale, 1); gl.uniform3f(P.u.uOffset, 0, 0, 0);
    gl.uniform1f(P.u.uSize, 1.6); gl.uniform1f(P.u.uAlpha, 0.55); gl.uniform1f(P.u.uTw, 1);
    gl.drawArrays(gl.POINTS, 0, ND);
    // Object
    gl.bindBuffer(gl.ARRAY_BUFFER, bPos);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos);
    gl.vertexAttribPointer(P.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, bSeed);
    gl.vertexAttribPointer(P.aSeed, 1, gl.FLOAT, false, 0, 0);
    gl.uniform1f(P.u.uRotY, rotY); gl.uniform1f(P.u.uRotX, rotX);
    gl.uniform1f(P.u.uScale, scale); gl.uniform3f(P.u.uOffset, off[0], off[1], off[2]);
    gl.uniform1f(P.u.uSize, small ? 2.6 : 3.0); gl.uniform1f(P.u.uAlpha, 0.95); gl.uniform1f(P.u.uTw, reduce ? 0 : 1);
    gl.drawArrays(gl.POINTS, 0, N);

    document.documentElement.style.setProperty("--fx-t", ts.toFixed(3));
    dirty = false;
    schedule();
  }

  const immersive = new Set(["#autonomy", "#store", "#hardware"]);
  function schedule() {
    if (running || document.hidden || immersive.has(location.hash)) return;
    const ct = consoleEl ? consoleEl.getBoundingClientRect().top : innerHeight;
    // Hold the last frame while the console fills the screen (saves the Pi 5's CPU).
    if ((ct < -40 || reduce) && !dirty) return;
    running = true;
    requestAnimationFrame(frame);
  }

  addEventListener("resize", () => { resize(); schedule(); });
  addEventListener("hashchange", schedule);
  addEventListener("scroll", () => { dirty = true; schedule(); }, { passive: true });
  addEventListener("pointermove", (ev) => { mx = ev.clientX / innerWidth - 0.5; my = ev.clientY / innerHeight - 0.5; if (!reduce) schedule(); }, { passive: true });
  document.addEventListener("visibilitychange", () => { last = performance.now(); schedule(); });
  resize();
  schedule();
}

try {
  if (gl) start();
  else document.documentElement.classList.add("no-webgl");
} catch (err) {
  console.warn("fx stage off:", err.message);
  document.documentElement.classList.add("no-webgl");
}
