export const managerOperations = {
  "task-board": { label: "Show task ownership and verification", examples: ["Show the manager task board"] },
  "shelf-outages": { label: "Measure verified shelf outages", item: "optional", zone: "optional", examples: ["Show shelf outage duration for oats"] },
  "recurring-exceptions": { label: "Find recurring verification exceptions", zone: "optional", examples: ["Show repeat stock discrepancies and missed handoffs"] },
  "replenishment-metrics": { label: "Measure the replenishment loop", item: "optional", zone: "optional", examples: ["Show gap-to-shelf verification time for oats"] },
  "compare-replenishment": { label: "Compare observed replenishment conditions", item: "optional", zone: "optional", examples: ["Compare replenishment by layout and staffing"] },
  "replay-exception": { label: "Replay a simulated exception", ref: "required", examples: ["Replay exception REPLAY-WRONG-BAY", "Replay exception REPLAY-UNREADABLE", "Replay exception REPLAY-SHORT-PICK"] },
};

export function pilotTimeline(inventory) {
  const pilot = inventory.pilot ??= {};
  return pilot.manager ??= { clockMs: 0, tasks: [], gaps: [], scans: [], nextTask: 1 };
}

function append(rows, entry, limit) {
  rows.push(entry);
  if (rows.length > limit) rows.shift();
}

export function noteShelfObservation(timeline, row) {
  append(timeline.scans, row, 400);
  if (!row.verified) return;
  const pending = timeline.gaps.find(gap => gap.itemId === row.itemId && gap.locationId === row.locationId && gap.closedAt === null);
  if (pending && row.qty > 0) {
    pending.closedAt = row.at;
    pending.after = row.qty;
    pending.closedBy = row.taskId;
    pending.durationMs = row.at - pending.openedAt;
  } else if (!pending && row.qty === 0 && row.reserveUnits > 0) {
    const gap = { itemId: row.itemId, zoneId: row.zoneId, locationId: row.locationId, openedAt: row.at, openedBy: row.taskId, reserveAtDetection: row.reserveUnits, before: 0, closedAt: null };
    append(timeline.gaps, gap, 200);
  }
}

export function notePilotOutcome(timeline, state, taskId, start, result, reason) {
  timeline.clockMs = start + Math.round(state.elapsed);
  const operation = state.task?.operation ?? state.task?.type ?? state.scenario;
  if (Object.hasOwn(managerOperations, operation)) return;
  const frame = state.evidence.findLast(row => row.identified);
  append(timeline.tasks, {
    id: taskId, operation, itemId: state.task?.itemId ?? null, zoneId: state.task?.zoneId ?? state.focus?.id,
    owner: state.cargo?.status === "carrying" ? "StockTrace cart" : state.dialogue.find(row => row.to === "StockTrace")?.from ?? "StockTrace simulator",
    result, reason, startedAt: start, endedAt: timeline.clockMs, lastVerifiedAt: frame ? start + Math.round(frame.capturedAt ?? frame.observedAt ?? frame.at ?? state.elapsed) : null,
    verifiedLocations: [...state.visited], checks: { ...state.checks }, replans: state.counters.replans, handoffs: state.counters.handoffs,
    routeRevision: state.mapRevision,
  }, 200);
}

export function runPilotManager(operation, { itemId, zoneId, ref }, { state, storeInventory, finish, replayException }) {
  const timeline = pilotTimeline(storeInventory);
  const matches = row => (!itemId || row.itemId === itemId) && (!zoneId || row.zoneId === zoneId);
  const { tasks, scans } = timeline;
  const gaps = timeline.gaps.filter(matches).map(row => ({ ...row, durationMs: row.durationMs ?? timeline.clockMs - row.openedAt }));
  const complete = (summary, data, disposition = "complete") => finish(summary, disposition, {
    kind: operation, mode: "simulation", source: "This session’s verified observations and task log", sessionTimeMs: timeline.clockMs, ...data,
  });
  if (operation === "replay-exception") {
    const replay = replayException(ref);
    return replay ? complete(replay.passed ? `Replay ${ref} passed. The test cart held the exception for review.` : `Replay ${ref} diverged from its expected result.`, { replay }, replay.passed ? "complete" : "needs-review")
      : complete("Choose REPLAY-WRONG-BAY, REPLAY-UNREADABLE or REPLAY-SHORT-PICK.", { reference: ref }, "needs-review");
  }
  if (operation === "task-board") {
    const requests = (storeInventory.pilot.ops?.requests ?? []).filter(row => row.status !== "closed");
    const recent = tasks.slice(-16);
    return complete(`There are ${requests.length} open associate requests and ${recent.length} recent task outcomes. ${state.cargo?.status === "carrying" ? "StockTrace still holds a load." : "The cart is free of tracked cargo."}`, {
      outstanding: requests, recent, cargo: storeInventory.carrying, lastVerifiedAt: tasks.findLast(row => row.lastVerifiedAt !== null)?.lastVerifiedAt ?? null,
    });
  }
  if (operation === "shelf-outages") {
    const open = gaps.filter(gap => gap.closedAt === null).length;
    return complete(gaps.length ? `${open} of ${gaps.length} observed shelf gaps with reserve available are still open.` : "This session has no verified empty-shelf observations with reserve stock for that scope.", { gaps });
  }
  if (operation === "recurring-exceptions") {
    const groups = new Map();
    for (const task of tasks.filter(row => matches(row) && row.result !== "complete")) {
      const key = `${task.operation}|${task.zoneId}|${task.reason}`;
      const group = groups.get(key) ?? { operation: task.operation, zoneId: task.zoneId, reason: task.reason, taskIds: [] };
      group.taskIds.push(task.id);
      groups.set(key, group);
    }
    const failedScans = scans.filter(row => matches(row) && !row.verified);
    const exceptions = [...groups.values()].sort((a, b) => b.taskIds.length - a.taskIds.length);
    const repeated = exceptions.filter(row => row.taskIds.length > 1);
    return complete(`I found ${repeated.length} recurring exception patterns and ${failedScans.length} inconclusive shelf reads in this scope.`, { exceptions, failedScans });
  }
  const closed = gaps.filter(row => row.closedAt !== null);
  const avg = rows => rows.length ? Math.round(rows.reduce((sum, row) => sum + row.durationMs, 0) / rows.length) : null;
  const results = closed.map(row => ({ ...row, task: tasks.find(task => task.id === row.closedBy) ?? null }));
  if (operation === "compare-replenishment") {
    const segments = new Map();
    for (const row of results) {
      if (!row.task) continue;
      const { routeRevision, replans, handoffs, operation: workflow } = row.task;
      const key = `${row.zoneId}|${routeRevision}|${replans > 0}|${handoffs > 0}|${workflow}`;
      const segment = segments.get(key) ?? { zoneId: row.zoneId, routeRevision, encounteredReplan: replans > 0, involvedAssociate: handoffs > 0, workflow, rows: [] };
      segment.rows.push(row);
      segments.set(key, segment);
    }
    const cohorts = [...segments.values()].map(({ rows, ...segment }) => ({ ...segment, observations: rows.length, averageMs: avg(rows) }));
    return complete(cohorts.length > 1 ? `I measured ${cohorts.length} observed groups. Each group reports its sample size and elapsed time.` : "There aren’t enough observed groups for a comparison yet.", { cohorts, attribution: "Observed groups only. Staffing levels and causal effects are unmeasured." }, cohorts.length > 1 ? "complete" : "needs-review");
  }
  const averageMs = avg(closed);
  return complete(closed.length ? `${closed.length} observed gaps ended with a fresh shelf scan. Mean elapsed time was ${Math.round(averageMs / 1000)} simulated seconds.` : "No observed gaps have been closed by a fresh shelf scan in this scope.", {
    closed: results, open: gaps.filter(row => row.closedAt === null), averageMs, interventions: tasks.filter(matches).reduce((sum, row) => sum + row.handoffs, 0),
  });
}
