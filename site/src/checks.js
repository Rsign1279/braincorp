const RANK = { OPEN: 0, CLAIMED: 1, LOADED: 2, AT_BAY: 3, PLACED: 4, PARTIAL: 4, VERIFIED: 5 };

export function checksFromState(state) {
  const status = state?.restockTask?.status ?? "OPEN";
  const rank = RANK[status] ?? 0;
  return {
    qr: rank >= 2,
    weight: rank >= 4,
    shelf: status === "VERIFIED",
    partial: status === "PARTIAL",
    status,
  };
}

export function renderLamps(el, checks) {
  if (!el) return;
  const items = [
    ["qr", "Code", "The product code matched the task."],
    ["weight", "Weight", "The scale saw a full lift."],
    ["shelf", "Shelf", "A fresh look agreed with the bay and the product."],
  ];
  el.replaceChildren(...items.map(([key, label, tip]) => {
    const span = document.createElement("span");
    span.dataset.lamp = key;
    span.textContent = label;
    span.title = tip;
    if (checks[key]) span.classList.add("on");
    if (key === "shelf" && checks.partial) span.classList.add("partial");
    return span;
  }));
}
