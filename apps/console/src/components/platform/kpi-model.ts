/*
 * Kpi's pure rules (R1-40): which phase a tile draws, and the one sentence a screen reader
 * hears. No React here, so `kpi-model.test.ts` runs under node:test.
 */

/** Every data state a KPI tile can be in (ui.md, the nine data states that apply to a figure). */
export type KpiState = "ready" | "loading" | "empty" | "failed" | "no-access" | "stale" | "offline";

/** Loading shows nothing for this long, then a skeleton (ui.md: no flash on a fast load). */
export const KPI_SKELETON_DELAY_MS = 300;

export type KpiPhase =
  | "blank"
  | "skeleton"
  | "value"
  | "empty"
  | "failed"
  | "no-access"
  | "stale"
  | "offline";

/** `ready` with no value is "empty"; `loading` stays blank until the delay has passed. */
export function kpiPhase(input: {
  state?: KpiState;
  hasValue: boolean;
  delayElapsed: boolean;
}): KpiPhase {
  const state = input.state ?? "ready";
  if (state === "loading") return input.delayElapsed ? "skeleton" : "blank";
  if (state === "failed" || state === "no-access" || state === "empty") return state;
  if (!input.hasValue) return "empty";
  if (state === "stale" || state === "offline") return state;
  return "value";
}

/** Only a tile that shows a real figure can be pressed (filter or drill-down). */
export function kpiIsInteractive(
  phase: KpiPhase,
  target: { href?: string; onPress?: () => void },
): boolean {
  if (phase !== "value" && phase !== "stale" && phase !== "offline") return false;
  return Boolean(target.href || target.onPress);
}

/** "Attendance: 87%, up 3 pts vs previous 30 days" — parts that are empty are dropped. */
export function kpiSummary(parts: readonly (string | null | undefined | false)[]): string {
  return parts.filter(Boolean).join(", ");
}
