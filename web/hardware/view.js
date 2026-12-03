import { HARDWARE_ASSET, HARDWARE_GROUPS, HARDWARE_PARTS } from "./parts.js";
import { createHardwareScene } from "./scene.js";

const statuses = {
  printable: "Print-ready STL",
  documented: "Documented hardware",
  bench: "Bench or setup item",
  proposed: "Proposed module",
};
const tal220Prints = [
  ["Tub", "mini_tub.stl"],
  ["Deck", "mini_deck.stl"],
  ["Weigh platform", "mini_platform.stl"],
  ["Free-end spacer", "mini_platform_spacer.stl"],
];
const groupById = new Map(HARDWARE_GROUPS.map(group => [group.id, group]));
const partById = new Map(HARDWARE_PARTS.map(part => [part.id, part]));

const node = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
};

function download(label, path) {
  const link = node("a", label, "parts-button");
  link.href = path;
  link.download = "";
  return link;
}

export function buildHardwareView() {
  const root = document.createElement("section");
  root.className = "parts-inspector";
  root.setAttribute("aria-labelledby", "parts-title");
  root.innerHTML = `
    <header class="parts-intro">
      <div>
        <p class="parts-eyebrow">The cart</p>
        <h2 id="parts-title">Exploded <em>assembly</em></h2>
        <p>Inspect the mini cart, follow each part’s mounting point, and see where proposed modules fit into the system.</p>
      </div>
      <a class="parts-button parts-store" href="#store">Open store simulation <span class="parts-link-icon" aria-hidden="true"></span></a>
    </header>
    <div class="parts-grid">
      <section class="parts-panel parts-model" aria-labelledby="parts-model-title">
        <div class="parts-panel-head">
          <h3 id="parts-model-title">StockTrace mini cart</h3>
          <div class="parts-segmented" role="group" aria-label="Model set">
            <button type="button" data-set="cart" aria-pressed="true">Cart</button>
            <button type="button" data-set="kit" aria-pressed="false">Full kit</button>
          </div>
        </div>
        <div class="parts-scene" aria-busy="true">
          <canvas aria-label="Interactive model of the StockTrace cart" tabindex="0"></canvas>
          <p class="parts-scene-note" role="status">Loading the assembly model…</p>
          <p class="parts-pointer" aria-hidden="true" hidden><span></span></p>
          <div class="parts-scene-help">
            <span>Drag to orbit · Scroll to zoom</span>
            <span>CAD scale</span>
          </div>
        </div>
        <div class="parts-controls">
          <div class="parts-explode">
            <label for="parts-spread">Assembly spread</label>
            <output for="parts-spread">58%</output>
            <input id="parts-spread" type="range" min="0" max="100" step="1" value="58" />
            <div class="parts-spread-labels" aria-hidden="true"><span>Assembled</span><span>Exploded</span></div>
          </div>
          <div class="parts-actions" aria-label="Model controls" role="group">
            <button class="parts-button" type="button" data-command="focus">Focus part</button>
            <button class="parts-button" type="button" data-command="fit">Fit view</button>
            <button class="parts-button" type="button" data-command="isolate" aria-pressed="false">Isolate part</button>
          </div>
        </div>
      </section>
      <section class="parts-panel parts-catalog" aria-labelledby="parts-catalog-title">
        <div class="parts-panel-head">
          <h3 id="parts-catalog-title">Parts list</h3>
          <span class="parts-count" role="status"></span>
        </div>
        <div class="parts-filters">
          <label>Search parts <input type="search" autocomplete="off" placeholder="Search by name or part number" /></label>
          <label>Subassembly <select><option value="">All subassemblies</option></select></label>
        </div>
        <ul class="parts-list"></ul>
        <p class="parts-empty" hidden>No parts match the current filters.</p>
      </section>
      <section class="parts-panel parts-details" aria-labelledby="parts-selected-name">
        <div class="parts-panel-head parts-details-head">
          <div><p class="parts-detail-group"></p><h3 id="parts-selected-name"></h3></div>
          <span class="parts-status"></span>
        </div>
        <div class="parts-detail-body">
          <div><p class="parts-detail-description"></p><p class="parts-detail-source"></p></div>
          <div><h4>Fit and connections</h4><p class="parts-detail-alignment"></p></div>
        </div>
        <div class="parts-downloads"></div>
      </section>
      <aside class="parts-panel parts-flow" aria-labelledby="parts-flow-title">
        <div class="parts-panel-head"><h3 id="parts-flow-title">Signal path</h3></div>
        <ol>
          <li><strong>Load cells</strong><span>Measure the two tote positions</span></li>
          <li><strong>HX711 amplifiers</strong><span>Convert each scale signal to readings</span></li>
          <li><strong>ESP32</strong><span>Streams readings over USB serial</span></li>
          <li><strong>Raspberry Pi</strong><span>Runs the interface and verifies restocks</span></li>
        </ol>
        <p>Printed pieces follow the mini-cart CAD. Electronics, cables, and fasteners are fit illustrations. Proposed modules are staged beside the cart.</p>
      </aside>
    </div>`;

  const find = selector => root.querySelector(selector);
  const canvas = find("canvas");
  const sceneBox = find(".parts-scene");
  const sceneNote = find(".parts-scene-note");
  const pointer = find(".parts-pointer");
  const spread = find("#parts-spread");
  const spreadOutput = find("output");
  const filters = find(".parts-filters");
  const groupFilter = filters.querySelector("select");
  const searchFilter = filters.querySelector("input");
  const list = find(".parts-list");
  const setButtons = [...root.querySelectorAll("[data-set]")];
  const commandButtons = [...root.querySelectorAll("[data-command]")];
  const focusButton = find('[data-command="focus"]');
  const isolateButton = find('[data-command="isolate"]');
  const count = find(".parts-count");
  const empty = find(".parts-empty");
  const detailName = find("#parts-selected-name");
  const detailGroup = find(".parts-detail-group");
  const detailStatus = find(".parts-status");
  const detailDescription = find(".parts-detail-description");
  const detailSource = find(".parts-detail-source");
  const detailAlignment = find(".parts-detail-alignment");
  const detailDownloads = find(".parts-downloads");

  let selected = HARDWARE_PARTS.find(part => part.stage === "cart" && part.meshNames.length) ?? HARDWARE_PARTS[0];
  let space = "cart";
  let isolated = false;
  let scene;
  let loading;
  let mounted = false;

  function sceneState() {
    return { id: selected.id, space, isolated, spread: Number(spread.value) / 100 };
  }

  function updateModel() {
    scene?.update(sceneState());
  }

  function updateControls() {
    const modelAvailable = Boolean(scene);
    const partAvailable = modelAvailable && scene.hasPart(selected.id);
    const canIsolate = modelAvailable && (partAvailable || isolated);
    setButtons.forEach(button => {
      button.disabled = !modelAvailable;
      button.setAttribute("aria-pressed", String(button.dataset.set === space));
    });
    commandButtons.forEach(button => { button.disabled = !modelAvailable; });
    spread.disabled = !modelAvailable;
    focusButton.disabled = !partAvailable;
    isolateButton.disabled = !canIsolate;
    isolateButton.setAttribute("aria-pressed", String(isolated));
  }

  function selectedDetails() {
    const group = groupById.get(selected.group);
    detailName.textContent = selected.name;
    detailGroup.textContent = group?.label ?? "";
    detailStatus.textContent = statuses[selected.status] ?? selected.status;
    detailStatus.dataset.status = selected.status;
    detailDescription.textContent = selected.detail;
    detailAlignment.textContent = selected.alignment;
    detailSource.textContent = selected.source ? `Source · ${selected.source}` : "";
    detailSource.hidden = !selected.source;
    detailDownloads.replaceChildren();
    if (/^cad\/stl\/mini\/[-\w/.]+\.stl$/i.test(selected.source ?? "")) {
      detailDownloads.append(download("Download STL", `/${selected.source}`));
    }
    if (selected.id === "tal220-alternative") {
      for (const [label, file] of tal220Prints) {
        detailDownloads.append(download(`TAL220 ${label.toLowerCase()} STL`, `/cad/stl/mini/TAL220/${file}`));
      }
    }
    detailDownloads.append(download("Download assembly GLB", HARDWARE_ASSET));
    for (const button of list.querySelectorAll("[data-part]")) {
      button.setAttribute("aria-pressed", String(button.dataset.part === selected.id));
    }
    updateControls();
  }

  function selectPart(id, fromModel = false) {
    const part = partById.get(id);
    if (!part) return;
    if (fromModel) {
      const visible = [...list.querySelectorAll("[data-part]")].some(button => button.dataset.part === id);
      if (!visible) {
        groupFilter.value = "";
        searchFilter.value = "";
        renderList();
      }
    }
    const needsFullKit = part.stage !== "cart" && space === "cart";
    if (needsFullKit) space = "kit";
    selected = part;
    if (!selected.meshNames.length) isolated = false;
    selectedDetails();
    updateModel();
    if (needsFullKit) scene?.fit();
    if (fromModel) list.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
  }

  function renderList() {
    const group = groupFilter.value;
    const query = searchFilter.value.toLowerCase().trim();
    const filtered = HARDWARE_PARTS.filter(part =>
      (!group || part.group === group) &&
      (!query || `${part.name} ${part.id} ${part.source ?? ""} ${part.detail}`.toLowerCase().includes(query))
    );
    count.textContent = `${filtered.length} of ${HARDWARE_PARTS.length} parts`;
    empty.hidden = Boolean(filtered.length);
    list.hidden = !filtered.length;
    const entries = filtered.map(part => {
      const item = node("li");
      const button = node("button");
      button.type = "button";
      button.dataset.part = part.id;
      button.setAttribute("aria-pressed", String(part.id === selected.id));
      const groupInfo = groupById.get(part.group);
      const swatch = node("i");
      swatch.style.backgroundColor = groupInfo?.color ?? "#8b8e86";
      swatch.setAttribute("aria-hidden", "true");
      const text = node("span", "", "parts-row-copy");
      text.append(node("strong", part.name), node("small", statuses[part.status] ?? part.status));
      const qty = typeof part.quantity === "number" ? `×${part.quantity}` : String(part.quantity ?? "");
      button.append(swatch, text, node("span", qty, "parts-qty"));
      item.append(button);
      return item;
    });
    list.replaceChildren(...entries);
  }

  for (const group of HARDWARE_GROUPS) {
    const choice = node("option", group.label);
    choice.value = group.id;
    groupFilter.append(choice);
  }
  spread.addEventListener("input", () => {
    spreadOutput.value = `${spread.value}%`;
    updateModel();
  });
  groupFilter.addEventListener("change", renderList);
  searchFilter.addEventListener("input", renderList);
  list.addEventListener("click", event => {
    const button = event.target.closest("[data-part]");
    if (button) selectPart(button.dataset.part);
  });
  setButtons.forEach(button => button.addEventListener("click", () => {
    space = button.dataset.set;
    if (space === "cart" && selected.stage !== "cart") {
      selected = HARDWARE_PARTS.find(part => part.stage === "cart" && part.meshNames.length);
      selectedDetails();
    }
    isolated = false;
    updateControls();
    updateModel();
    scene?.fit();
  }));
  focusButton.addEventListener("click", () => scene?.focus());
  find('[data-command="fit"]').addEventListener("click", () => scene?.fit());
  isolateButton.addEventListener("click", () => {
    isolated = !isolated;
    updateControls();
    updateModel();
  });

  root.resumeRendering = () => {
    mounted = true;
    if (scene) {
      scene.resume();
      return;
    }
    loading ??= createHardwareScene(canvas, pointer, HARDWARE_ASSET, HARDWARE_PARTS, id => selectPart(id, true))
      .then(next => {
        scene = next;
        sceneBox.setAttribute("aria-busy", "false");
        sceneNote.hidden = true;
        updateControls();
        updateModel();
        scene.fit();
        if (mounted) scene.resume();
      })
      .catch(() => {
        sceneBox.setAttribute("aria-busy", "false");
        canvas.hidden = true;
        sceneNote.textContent = "The 3D model is unavailable in this browser. Part alignment notes and model downloads are available below.";
        updateControls();
      });
  };
  root.pauseRendering = () => {
    mounted = false;
    scene?.pause();
  };

  renderList();
  selectedDetails();
  return root;
}
