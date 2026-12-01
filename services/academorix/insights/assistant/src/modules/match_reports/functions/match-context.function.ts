import { halftimeFacts, type MatchLogKind, type MatchReportInput } from "@academorix/domain";
import { competitions as competition } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { aiAllowedAthletes } from "../../ai_consent/functions/ai-consent.function";
import type { BuiltContext } from "../../assistant/functions/context.function";
import { coded } from "#lib/errors";

/*
 * Match Day (plan ai-full-scope §16): what the assistant may read about a match, from
 * competition's log as ids (matchFacts) plus first names, filtered by Academorix AI consent in the
 * pure allow-list (`@academorix/domain` match/report-facts.ts). Shared by the half-time capability
 * (capabilities.ts) and the match reports (match-reports.ts).
 */

type Facts = Awaited<ReturnType<typeof competition.matchFacts>>;

export function reportInput(f: Facts, consented: ReadonlySet<string>): MatchReportInput {
  return {
    teamName: f.teamName,
    ours: f.state.ours,
    theirs: f.state.theirs,
    matchLength: f.matchLength,
    minute:
      f.state.phase === "full_time" ? Math.max(f.matchLength, f.state.minute) : f.state.minute,
    events: f.events.map((e) => ({
      ...e,
      kind: e.kind as MatchLogKind,
      side: (e.side ?? null) as "ours" | "theirs" | null,
    })),
    squad: f.squad,
    names: new Map(f.names.map((n) => [n.athleteId, n.firstName])),
    consented,
  };
}

/** The caller's relation to the fixture's match log (as the caller: competition decides). */
export async function staffOf(fixtureId: string) {
  try {
    const log = await competition.matchEventLog({ fixtureId });
    return { confirmed: log.confirmed, manage: log.canRecord || log.canConfirm };
  } catch (e) {
    const c = (e as { code?: string }).code;
    if (c === "permission_denied" || c === "not_found") return null;
    throw e;
  }
}

/** match.halftime-points (capabilities.ts): the first half so far, for the team's coaches only. */
export async function halftimeContext(fixtureId: string): Promise<BuiltContext> {
  const a = tenantCaller();
  const s = await staffOf(fixtureId);
  if (!s?.manage)
    throw coded.permissionDenied(
      "assistant_half_time_points_are_for_this_teams",
      "Half-time points are for this team's coaches",
    );
  const f = await competition.matchFacts({ tenantId: a.tenantID, fixtureId, squadNames: true });
  const consented = await aiAllowedAthletes(f.squad);
  return { facts: halftimeFacts(reportInput(f, consented)), records: f.events.length };
}
