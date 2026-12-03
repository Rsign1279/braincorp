const SESSION_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function createManagedAdmission({ concurrency = 8, queueSize = 16, queueWaitMs = 2000, sessionLimit = 2 } = {}) {
  const waiting = [];
  const sessions = new Map();
  let active = 0;

  function removeSession(session) {
    if (!session) return;
    const remaining = sessions.get(session) - 1;
    if (remaining) sessions.set(session, remaining);
    else sessions.delete(session);
  }

  function begin(session) {
    active++;
    let released = false;
    return { release() {
      if (released) return;
      released = true;
      active--;
      removeSession(session);
      waiting.shift()?.start();
    } };
  }

  return function admit(signal, sessionHint) {
    if (signal.aborted) return { reason: "aborted" };
    // A tab's random ID is a cooperative fairness hint. It grants no access or quota exemption.
    const session = typeof sessionHint === "string" && SESSION_ID.test(sessionHint) ? sessionHint.toLowerCase() : null;
    const sessionCount = sessions.get(session) ?? 0;
    if (sessionCount >= sessionLimit) return { reason: "session_busy" };
    if (active >= concurrency && waiting.length >= queueSize) return { reason: "server_busy" };
    if (session) sessions.set(session, sessionCount + 1);
    if (active < concurrency) return begin(session);

    return new Promise(resolve => {
      const entry = { start() { settle(begin(session)); } };
      function settle(result) {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        resolve(result);
      }
      function remove(reason) {
        const index = waiting.indexOf(entry);
        if (index === -1) return;
        waiting.splice(index, 1);
        removeSession(session);
        settle({ reason });
      }
      function onAbort() { remove("aborted"); }
      const timer = setTimeout(() => remove("server_busy"), queueWaitMs);
      signal.addEventListener("abort", onAbort, { once: true });
      waiting.push(entry);
    });
  };
}
