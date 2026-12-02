// Landing interactions: reveal-on-scroll, menu toggle, and buttons that open a demo view.
// Never touches app state; views change only through the existing #hash routing in ui.js.
const views = ["picker", "stocker", "twin", "runner"];
const consoleEl = document.getElementById("console");
const immersive = new Set(["#autonomy", "#store", "#hardware"]);
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

function toConsole() {
  consoleEl?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

document.addEventListener("click", (ev) => {
  const go = ev.target.closest("[data-go]");
  if (go) {
    const v = go.dataset.go;
    if (views.includes(v) && location.hash !== `#${v}`) location.hash = v;
    toConsole();
    closeMenu();
    return;
  }
  const link = ev.target.closest('#tabs a, a[href="#autonomy"], a[href="#store"], a[href="#hardware"]');
  if (link) {
    closeMenu();
    if (immersive.has(link.hash)) requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "instant" }));
    else setTimeout(toConsole, 0);
  }
});

const menuBtn = document.getElementById("menu-btn");
function closeMenu() {
  document.body.classList.remove("menu-open");
  menuBtn?.setAttribute("aria-expanded", "false");
}
menuBtn?.addEventListener("click", () => {
  const open = document.body.classList.toggle("menu-open");
  menuBtn.setAttribute("aria-expanded", String(open));
});

const io = "IntersectionObserver" in window
  ? new IntersectionObserver((entries) => {
      for (const e of entries) e.target.classList.toggle("in", e.isIntersecting);
    }, { threshold: 0.05 })
  : null;
document.querySelectorAll(".reveal").forEach((el, i) => {
  el.style.setProperty("--d", `${(i % 4) * 90}ms`);
  if (io) io.observe(el); else el.classList.add("in");
});

const header = document.querySelector("header.top");
const onScroll = () => header?.classList.toggle("scrolled", scrollY > 24);
addEventListener("scroll", onScroll, { passive: true });
onScroll();
