/**
 * Trial-log CSV columns must match qa/trial_sheet.csv exactly.
 * Do not edit qa/; this list is a copy of that header.
 */
export const TRIAL_COLUMNS = [
  "run_set",
  "run_no",
  "date",
  "mode",
  "card_id",
  "commit",
  "picker",
  "stocker",
  "observer",
  "props_checklist_ok",
  "props_reset",
  "endcap_at_B3",
  "t01_weight_g",
  "t02_weight_g",
  "map_rev",
  "tare_before_g",
  "tare_after_g",
  "tare_ok",
  "start_time",
  "end_time",
  "picker_s",
  "stocker_s",
  "expected_state",
  "actual_state",
  "expected_result",
  "actual_result",
  "visible_qty",
  "observer_sku",
  "observer_qty",
  "observer_match",
  "false_close",
  "repeat_trip",
  "pick_rescued",
  "pass_fail",
  "defects",
  "notes",
];

function csvEscape(value) {
  if (value == null) return "";
  const s = String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replaceAll("\"", "\"\"")}"`;
  return s;
}

export function emptyTrialRow(overrides = {}) {
  const row = Object.fromEntries(TRIAL_COLUMNS.map((c) => [c, ""]));
  return { ...row, ...overrides };
}

export function formatTrialCsv(rows) {
  const lines = [TRIAL_COLUMNS.join(",")];
  for (const row of rows) {
    lines.push(TRIAL_COLUMNS.map((c) => csvEscape(row[c])).join(","));
  }
  return lines.join("\n") + "\n";
}

export function formatEventCsv(events) {
  const cols = ["at", "type", "taskId", "state", "rule", "accepted", "message", "payload", "source"];
  const lines = [cols.join(",")];
  for (const e of events) {
    lines.push(cols.map((c) => csvEscape(e[c])).join(","));
  }
  return lines.join("\n") + "\n";
}
