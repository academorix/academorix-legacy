import type {
  FairMinutesRowView,
  MatchEvent,
  MatchEventInput,
  MatchLiveView,
} from "@academorix/api";

/*
 * Match centre panels, as pure rules (plan ai-full-scope §16). The server shapes every answer
 * for the caller's role; these helpers only decide what the panels show of it and build the
 * ids-only input of one tap. No React here.
 */

/** A family view never shows injury flags or the coach's note, even if one reached the browser. */
export function isStaffView(role: MatchLiveView["role"]): boolean {
  return role === "staff" || role === "medical";
}

/** The log as shown: newest first, voided taps left out, staff-only kinds dropped for families. */
export function visibleEvents(
  events: readonly MatchEvent[],
  role: MatchLiveView["role"],
): MatchEvent[] {
  const staff = isStaffView(role);
  return events
    .filter((e) => !e.voidedAt)
    .filter((e) => staff || (e.kind !== "injury_flag" && e.kind !== "note"))
    .toSorted((a, b) => b.period - a.period || b.minute - a.minute);
}

/** Injury flags the page may show: the server's list, and only to staff. */
export function visibleInjuries(m: Pick<MatchLiveView, "injuries" | "role">) {
  return isStaffView(m.role) ? m.injuries : [];
}

export interface TeamSheetRow {
  athleteId: string;
  name: string | null;
  onPitch: boolean;
  minutes: number;
  goals: number;
}

/** The team sheet: the fair-minutes rows (staff) with each player's goals from the goal list. */
export function teamSheet(m: Pick<MatchLiveView, "fairMinutes" | "goals">): TeamSheetRow[] {
  const rows: readonly FairMinutesRowView[] = m.fairMinutes?.rows ?? [];
  const goals = new Map<string, number>();
  for (const g of m.goals) {
    if (g.side === "ours" && g.athleteId) goals.set(g.athleteId, (goals.get(g.athleteId) ?? 0) + 1);
  }
  return rows
    .map((r) => ({
      athleteId: r.athleteId,
      name: r.name,
      onPitch: r.onPitch,
      minutes: r.minutes,
      goals: goals.get(r.athleteId) ?? 0,
    }))
    .toSorted((a, b) => Number(b.onPitch) - Number(a.onPitch));
}

export type QuickAction = "goal_ours" | "goal_theirs" | "kickoff" | "period_end";

/** Which quick actions make sense in the current phase. */
export function quickActions(phase: string): QuickAction[] {
  if (phase === "not_started") return ["kickoff"];
  if (phase === "live") return ["goal_ours", "goal_theirs", "period_end"];
  if (phase === "break") return ["kickoff"];
  return [];
}

export interface TapContext {
  clientEventId: string;
  minute: number;
  period: number;
  onPitch: readonly string[];
}

/** One tap as the ids-only input; a next period starts after a break. */
export function buildTap(
  action: QuickAction | "injury_flag" | "goal_player",
  ctx: TapContext,
  athleteId?: string,
): MatchEventInput {
  const base = {
    clientEventId: ctx.clientEventId,
    minute: ctx.minute,
    period: ctx.period,
    onPitch: ctx.onPitch,
  };
  switch (action) {
    case "goal_ours":
      return { ...base, kind: "goal", side: "ours" };
    case "goal_theirs":
      return { ...base, kind: "goal", side: "theirs" };
    case "goal_player":
      return { ...base, kind: "goal", side: "ours", athleteId: athleteId ?? null };
    case "injury_flag":
      return { ...base, kind: "injury_flag", side: "ours", athleteId: athleteId ?? null };
    case "kickoff":
      return { ...base, kind: "kickoff" };
    case "period_end":
      return { ...base, kind: "period_end" };
  }
}

/** The period a kick-off belongs to: the one after a break, else the current one (at least 1). */
export function kickoffPeriod(phase: string, period: number): number {
  return Math.max(1, phase === "break" ? period + 1 : period);
}
