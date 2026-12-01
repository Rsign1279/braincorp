import QRCode from "qrcode";
import { bootEngine, resetDemo, store, subscribe } from "./store.js";
import { checksFromState, renderLamps } from "./checks.js";
import { mountTwin } from "./twin.js";
import { mountShelf, stopCamera } from "./vision.js";
import { mountLab } from "./lab.js";
import { mountStory, resetStory, storyKey } from "./story.js";
import { mountInspect } from "./inspect.js";
import { mountRestock } from "./restock.js";
import { mountFool } from "./fool.js";

const VIEWS = ["story", "fool", "shelf", "twin", "lab", "inspect", "restock"];

bootEngine();
const twin = mountTwin(document.getElementById("twin-canvas"), document.getElementById("twin-fallback"));
mountShelf();
mountLab();
mountStory(twin);
mountInspect();
mountRestock();
mountFool();
document.getElementById("tour-btn").addEventListener("click", () => {
  twin.follow();
  const play = document.getElementById("story-play");
  if (play.textContent !== "Pause") play.click();
});

const main = document.getElementById("main");

function viewFromHash() {
  const name = (location.hash || "#story").slice(1);
  return VIEWS.includes(name) ? name : "story";
}

function show(view) {
  for (const id of VIEWS) {
    document.getElementById(id).hidden = id !== view;
  }
  main.className = `view-${view}`;
  document.querySelectorAll("nav a").forEach((link) => {
    const on = link.dataset.view === view;
    link.classList.toggle("active", on);
    if (on) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  if (view === "story" || view === "twin") {
    twin.wake();
    requestAnimationFrame(() => twin.resize());
  }
  if (view !== "shelf") stopCamera();
}

window.addEventListener("hashchange", () => show(viewFromHash()));
show(viewFromHash());

subscribe((state) => {
  const checks = checksFromState(state);
  renderLamps(document.getElementById("story-lamps"), checks);
  renderLamps(document.getElementById("twin-lamps"), checks);
  twin.setChecks(checks);
});

document.getElementById("reset-btn").addEventListener("click", () => {
  resetDemo();
  resetStory(twin);
  twin.setPhase("idle");
  twin.follow();
  toast("Seeded aisle restored. Simulated.");
});

document.getElementById("present-btn").addEventListener("click", () => {
  const on = document.body.classList.toggle("presenter");
  document.getElementById("present-btn").setAttribute("aria-pressed", String(on));
});

document.getElementById("legend-btn").addEventListener("click", () => {
  const legend = document.getElementById("legend");
  legend.hidden = !legend.hidden;
  document.getElementById("legend-btn").setAttribute("aria-expanded", String(!legend.hidden));
});

document.getElementById("qr-btn").addEventListener("click", () => openQr());
document.addEventListener("keydown", (event) => {
  const tag = event.target?.tagName;
  const typing = tag === "INPUT" || tag === "TEXTAREA" || event.target?.isContentEditable;
  if (event.key === "Escape") {
    document.getElementById("qr-dialog").close();
    return;
  }
  if (typing) return;
  const key = event.key.toLowerCase();
  if (key >= "1" && key <= "7") {
    location.hash = VIEWS[Number(key) - 1];
    event.preventDefault();
    return;
  }
  if (key === "p") document.getElementById("present-btn").click();
  if (key === "r") document.getElementById("reset-btn").click();
  if (key === "q") openQr();
  if (key === "h") document.getElementById("legend-btn").click();
  if (storyKey(twin, key)) event.preventDefault();
});

async function openQr() {
  const url = `${location.origin}/`;
  const svg = await QRCode.toString(url, {
    type: "svg",
    margin: 1,
    color: { dark: "#e7f6f1", light: "#00000000" },
  });
  document.getElementById("qr-svg").innerHTML = svg;
  document.getElementById("qr-url").textContent = url;
  document.getElementById("qr-dialog").showModal();
}

function toast(text) {
  const el = document.getElementById("toast");
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, 2400);
}

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").then(() => {
    document.getElementById("shell-status").textContent = "App shell can load again from this browser's cache. Detector weights cache only after a successful load.";
    document.getElementById("offline").textContent = navigator.onLine ? "Shell cached for the next visit." : "Offline. Shell is being served from cache.";
  }).catch(() => {
    document.getElementById("shell-status").textContent = "This visit did not install a cache. The page still works online.";
  });
  window.addEventListener("offline", () => {
    document.getElementById("offline").textContent = "Offline. Cached pages can open. A detector that has not loaded yet cannot.";
  });
  window.addEventListener("online", () => {
    document.getElementById("offline").textContent = "Back online.";
  });
}
