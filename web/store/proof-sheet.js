import { buildAutonomy } from "../autonomy/view.js";

// The restock proof opens from Store operations when someone asks the assistant to run the pitch restock.
// It is a sheet over the store viewport, not a page: closing it returns to the store with the run intact.
export function createProofSheet(host, onClose) {
  const sheet = document.createElement("section");
  sheet.className = "proof-sheet";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-label", "Restock proof");

  function close() {
    sheet.remove();
    onClose?.();
  }

  const content = buildAutonomy(close);
  sheet.append(content);
  sheet.addEventListener("keydown", event => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    close();
  });

  return {
    open() {
      if (!sheet.isConnected) host.append(sheet);
      content.resumeRendering();
      const heading = content.querySelector("h2");
      heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });
    },
  };
}
