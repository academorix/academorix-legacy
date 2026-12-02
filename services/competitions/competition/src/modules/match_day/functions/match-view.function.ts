import {
  fairMinutes,
  matchState,
  minutesFromLog,
  type MatchLogEvent,
  type MatchLogKind,
} from "@academorix/domain";

import type { MatchEventRec } from "../../../database/entities/entities";
import type {
  FairMinutesWire,
  MatchEventWire,
  MatchLiveChildWire,
  MatchLiveGoalWire,
  MatchLiveWire,
  MatchStateWire,
} from "../../competition/functions/wire.function";

/*
 * Match Day views (plan ai-full-scope §16), pure so the privacy rules are tested without a
 * database. One log, three shapes:
 *
 *   staff    the whole log with names (notes for staff only), score, minutes and fair minutes
 *   family   score, phase and minute; goals by side and minute, a name only on the viewer's
 *            own child; the opponent is never named; no injury, card, substitution or note
 *   medical  score and the injury flags (who, when) only, for the follow-up list
 */

export type MatchViewer =
  | { role: "staff"; notes: boolean }
  | { role: "family"; children: ReadonlySet<string> }
  | { role: "medical" };

export const toLogEvent = (r: MatchEventRec): MatchLogEvent => ({
  id: r.id,
  clientEventId: r.clientEventId,
  kind: r.kind as MatchLogKind,
  minute: r.minute,
  period: r.period,
  side: (r.side ?? null) as MatchLogEvent["side"],
  athleteId: r.athleteId ?? null,
  assistAthleteId: r.assistAthleteId ?? null,
  inAthleteId: r.inAthleteId ?? null,
  outAthleteId: r.outAthleteId ?? null,
  card: (r.card ?? null) as MatchLogEvent["card"],
  onPitch: [...r.onPitch],
  noteText: r.noteText ?? null,
  recordedAt: r.recordedAt.toISOString(),
  voidedAt: r.voidedAt?.toISOString() ?? null,
});

const nameOr = (names: ReadonlyMap<string, string>, id: string | null) =>
  id ? (names.get(id) ?? null) : null;

/** The staff log entry (names joined; the note's text only for staff who may read it). */
export function staffEventWire(
  e: MatchLogEvent,
  names: ReadonlyMap<string, string>,
  notes: boolean,
): MatchEventWire {
  return {
    id: e.id,
    clientEventId: e.clientEventId,
    kind: e.kind,
    minute: e.minute,
    period: e.period,
    side: e.side,
    athleteId: e.athleteId,
    athleteName: nameOr(names, e.athleteId),
    assistAthleteId: e.assistAthleteId,
    assistName: nameOr(names, e.assistAthleteId),
    inAthleteId: e.inAthleteId,
    inName: nameOr(names, e.inAthleteId),
    outAthleteId: e.outAthleteId,
    outName: nameOr(names, e.outAthleteId),
    card: e.card,
    onPitch: [...e.onPitch],
    noteText: notes ? (e.noteText ?? null) : null,
    recordedAt: e.recordedAt,
    voidedAt: e.voidedAt,
  };
}

export function stateWire(events: readonly MatchLogEvent[]): MatchStateWire {
  const s = matchState(events);
  return { ours: s.ours, theirs: s.theirs, phase: s.phase, period: s.period, minute: s.minute };
}

export interface LiveInput {
  fixtureId: string;
  teamName: string;
  /** Staff only: the other side's name (families never get it). */
  opponent: string | null;
  events: readonly MatchLogEvent[];
  names: ReadonlyMap<string, string>;
  /** Available players (the squad) and the match length, for fair minutes. */
  squad: readonly string[];
  matchLength: number;
  /** `match.fairMinutes` on for the academy. */
  fairMinutesOn: boolean;
}

/** The role-shaped live view. */
export function liveView(v: MatchViewer, i: LiveInput): MatchLiveWire {
  const live = i.events.filter((e) => !e.voidedAt);
  const state = stateWire(live);
  const base: MatchLiveWire = {
    fixtureId: i.fixtureId,
    role: v.role,
    teamName: i.teamName,
    opponent: null,
    state,
    goals: [],
    children: [],
    injuries: [],
    events: [],
    fairMinutes: null,
  };
  if (v.role === "medical")
    return {
      ...base,
      injuries: live
        .filter((e) => e.kind === "injury_flag" && e.athleteId)
        .map((e) => ({
          athleteId: e.athleteId!,
          name: i.names.get(e.athleteId!) ?? null,
          minute: e.minute,
          period: e.period,
        })),
    };
  const mins = minutesFromLog(live, state.phase === "live" ? state.minute : undefined);
  if (v.role === "family") {
    const goals: MatchLiveGoalWire[] = live
      .filter((e) => e.kind === "goal")
      .map((e) => {
        const own = e.side === "ours" && !!e.athleteId && v.children.has(e.athleteId);
        return {
          side: e.side ?? "ours",
          minute: e.minute,
          period: e.period,
          athleteId: own ? e.athleteId : null,
          name: own ? nameOr(i.names, e.athleteId) : null,
        };
      });
    const children: MatchLiveChildWire[] = [...v.children]
      .filter((id) => i.squad.includes(id))
      .map((id) => ({
        athleteId: id,
        name: i.names.get(id) ?? null,
        onPitch: mins.onPitch.has(id),
        minutes: mins.minutes.get(id) ?? 0,
        goals: live.filter((e) => e.kind === "goal" && e.side === "ours" && e.athleteId === id)
          .length,
      }));
    return { ...base, goals, children };
  }
  const report = i.fairMinutesOn
    ? fairMinutes({
        available: i.squad,
        minutes: mins.minutes,
        onPitch: mins.onPitch,
        now: Math.min(state.minute, i.matchLength),
        matchLength: i.matchLength,
      })
    : null;
  const fair: FairMinutesWire | null = report
    ? {
        target: report.target,
        met: report.met,
        rows: report.rows.map((r) => ({ ...r, name: i.names.get(r.athleteId) ?? null })),
        behind: report.behind.map((r) => r.athleteId),
        suggestion: report.suggestion,
      }
    : null;
  return {
    ...base,
    opponent: i.opponent,
    goals: live
      .filter((e) => e.kind === "goal")
      .map((e) => ({
        side: e.side ?? "ours",
        minute: e.minute,
        period: e.period,
        athleteId: e.athleteId,
        name: nameOr(i.names, e.athleteId),
      })),
    injuries: live
      .filter((e) => e.kind === "injury_flag" && e.athleteId)
      .map((e) => ({
        athleteId: e.athleteId!,
        name: i.names.get(e.athleteId!) ?? null,
        minute: e.minute,
        period: e.period,
      })),
    events: i.events.map((e) => staffEventWire(e, i.names, v.notes)),
    fairMinutes: fair,
  };
}
