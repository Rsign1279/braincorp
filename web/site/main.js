// Entry for the public site. Three routes: the hero (home), Store operations (#store) and Hardware (#hardware).
// The two views load on first visit and keep their state while you move between routes.
import "./hero-stage.js";
import "./story.js";
import { magnetic } from "./kit.js";

const routes = {
  store: { title: "Store operations", load: () => import("../store/view.js").then(x => x.buildStore) },
  hardware: { title: "Hardware", load: () => import("../hardware/view.js").then(x => x.buildHardwareView) },
};

const body = document.body;
const home = document.getElementById("home");
const view = document.getElementById("view");
const links = [...document.querySelectorAll("#site-nav a")];
const loaded = new Map();
let current = "home";
let focusNext = false;
let navigation = 0;
let transition;

document.querySelectorAll("[data-magnetic]").forEach(el => magnetic(el));
document.querySelectorAll("[data-magnetic-target] .route-go").forEach(el => magnetic(el, { range: 140, intensity: 0.4 }));

addEventListener("click", event => {
  const link = event.target.closest?.("a[href^='#']");
  if (link && event.detail === 0 && link.hash !== location.hash) focusNext = true;
});

async function mount(name, focusHeading, revision) {
  let entry = loaded.get(name);
  if (!entry) {
    entry = { content: null, pending: routes[name].load().then(build => { entry.content = build(); return entry.content; }) };
    loaded.set(name, entry);
  }
  view.replaceChildren(Object.assign(document.createElement("p"), { className: "view-status", role: "status", textContent: "Loading " + routes[name].title.toLowerCase() + "…" }));
  try {
    const content = entry.content ?? await entry.pending;
    if (navigation !== revision) return;
    view.replaceChildren(content);
    content.resumeRendering?.();
    if (focusHeading) {
      const heading = content.querySelector("h2");
      heading?.setAttribute("tabindex", "-1");
      heading?.focus({ preventScroll: true });
    }
  } catch (error) {
    loaded.delete(name);
    if (navigation !== revision) return;
    console.warn(routes[name].title + " failed to load:", error.message);
    view.replaceChildren(Object.assign(document.createElement("p"), { className: "view-status", role: "alert", textContent: routes[name].title + " could not load. Reload the page to try again." }));
  }
}

function swap(next, focusHeading, revision) {
  loaded.get(current)?.content?.pauseRendering?.();
  current = next;
  body.dataset.route = next;
  body.dataset.ready = "true";
  home.hidden = next !== "home";
  for (const section of document.querySelectorAll(".plane-bone")) section.hidden = next !== "home";
  view.hidden = next === "home";
  for (const link of links) {
    if (link.dataset.route === next) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  document.title = next === "home" ? "StockTrace" : routes[next].title + " - StockTrace";
  scrollTo({ top: 0, behavior: "instant" });
  if (next === "home") {
    view.replaceChildren();
    if (focusHeading) {
      const title = home.querySelector("h1");
      title.setAttribute("tabindex", "-1");
      title.focus({ preventScroll: true });
    }
  } else {
    mount(next, focusHeading, revision);
  }
  dispatchEvent(new Event("routechange"));
}

function route() {
  const hash = location.hash.slice(1);
  const next = hash === "home" ? "home" : Object.hasOwn(routes, hash) ? hash : "store";
  const focusHeading = focusNext;
  focusNext = false;
  if (next === current && body.dataset.ready && !transition) return;
  const revision = ++navigation;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const update = () => { if (navigation === revision) swap(next, focusHeading, revision); };
  transition?.skipTransition();
  if (body.dataset.ready && document.startViewTransition && !calm) {
    const active = transition = document.startViewTransition(update);
    void active.finished.finally(() => { if (transition === active) transition = null; }).catch(() => {});
  } else update();
}

addEventListener("hashchange", route);
route();

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
