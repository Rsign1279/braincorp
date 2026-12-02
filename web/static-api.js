// Serves Rahul's /api/* routes from the in-browser engine, so app/ui.js runs unchanged on static hosting.
// It reuses app/lib/http-api.mjs (handleApi) and app/lib/engine.mjs as they are. No server code is copied.
import seed from "../data/seed/seed.json";
import rules from "../config/rules.json";
import { createEngine } from "../app/lib/engine.mjs";
import { SwitchableCradle } from "../app/lib/hardware.mjs";
import { createScanInput } from "../app/lib/scan-input.mjs";
import { handleApi } from "../app/lib/http-api.mjs";

export function createStaticSession() {
  let scanInput;
  const engine = createEngine({
    seed,
    rules,
    hardware: new SwitchableCradle(),
    onTaskStateChange: () => scanInput?.reset(),
  });
  scanInput = createScanInput({
    now: () => engine.now(),
    scan: (payload, meta) => engine.scan(payload, meta),
    recordUnknown: (payload, meta) => engine.recordRejectedInput(payload, meta),
    getState: () => engine.getState(),
  });
  return { engine, scanInput };
}

export const session = createStaticSession();

// http-api.mjs reads its request body with Node's Buffer. This is the two calls it uses.
if (typeof globalThis.Buffer === "undefined") {
  globalThis.Buffer = {
    concat(chunks) {
      const size = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
      const merged = new Uint8Array(size);
      let at = 0;
      for (const chunk of chunks) {
        merged.set(chunk, at);
        at += chunk.length;
      }
      return { toString: () => new TextDecoder().decode(merged) };
    },
  };
}

function nodeLikeRequest(url, init) {
  const body = typeof init?.body === "string" ? new TextEncoder().encode(init.body) : new Uint8Array(0);
  return {
    url,
    method: (init?.method || "GET").toUpperCase(),
    async *[Symbol.asyncIterator]() {
      if (body.length) yield body;
    },
  };
}

export function callApi(path, init) {
  return new Promise((resolve) => {
    let status = 200;
    let headers = {};
    const res = {
      writeHead(code, head) {
        status = code;
        headers = head || {};
      },
      end(data) {
        resolve(new Response(data, { status, headers }));
      },
    };
    handleApi(nodeLikeRequest(path, init), res, session);
  });
}

export function installStaticApi() {
  const realFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (input, init) => {
    const raw = typeof input === "string" ? input : input?.url;
    const url = new URL(raw, location.href);
    if (url.origin === location.origin && url.pathname.startsWith("/api/") && url.pathname !== "/api/store-agent") {
      return callApi(url.pathname + url.search, init);
    }
    return realFetch(input, init);
  };

  // The CSV buttons in the Scenario runner are plain links to /api/*.csv. Serve them as downloads.
  document.addEventListener("click", async (ev) => {
    const link = ev.target.closest?.('a[href^="/api/"]');
    if (!link) return;
    ev.preventDefault();
    const res = await callApi(link.getAttribute("href"), { method: "GET" });
    const blob = new Blob([await res.text()], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = link.getAttribute("href").split("/").pop();
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, true);
}
