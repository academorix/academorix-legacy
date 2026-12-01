// Academorix file contract:
// Purpose: names, part of this unit.
// Boundary: what names declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md

import { accounts as identity, scheduling, tenancy } from "~encore/clients";

/*
 * Display names for wearables' read models, resolved from their owners at read time (nothing
 * here is stored): user names from identity (members of the caller's academy only), the academy
 * name from tenancy, scheduled-session titles from scheduling. Every lookup degrades to a
 * neutral label — a name is decoration, never a reason to fail a read.
 */

/** Names of users who are members of the caller's academy (identity drops anyone else). */
export async function userNames(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const userIds = [...new Set(ids.filter((x): x is string => !!x))];
  if (!userIds.length) return new Map();
  try {
    const r = await identity.contacts({ userIds });
    // Only the name is kept; the e-mail address in the answer is never read or returned.
    return new Map(r.contacts.map((c) => [c.userId, c.name]));
  } catch {
    return new Map();
  }
}

export async function academyName(tenantId: string): Promise<string> {
  try {
    const r = await tenancy.tenantSummaries({ ids: [tenantId] });
    return r.tenants[0]?.name ?? "Your academy";
  } catch {
    return "Your academy";
  }
}

export interface MatchedEventInfo {
  id: string;
  title: string;
  kind: string;
  startsAt: string;
  teamName: string;
}

/** The scheduled sessions some wearable sessions were matched to (caller's tenant). */
export async function eventInfos(eventIds: string[]): Promise<Map<string, MatchedEventInfo>> {
  const ids = [...new Set(eventIds)].slice(0, 100);
  const out = new Map<string, MatchedEventInfo>();
  await Promise.all(
    ids.map(async (eventId) => {
      try {
        const s = await scheduling.sessionInfo({ eventId });
        out.set(eventId, {
          id: s.event.id,
          title: s.event.title,
          kind: s.event.kind,
          startsAt: s.event.startsAt,
          teamName: s.team.name,
        });
      } catch {
        // cancelled / deleted since the match: the label falls back below
      }
    }),
  );
  return out;
}

/** "U10 Boys training", "vs Dubai Stars FC", "Own training" (the fixture's wording). */
export function matchLabelOf(
  match: { kind: string; eventId?: string },
  events: Map<string, MatchedEventInfo>,
): string {
  if (match.kind !== "event" || !match.eventId) return "Own training";
  return events.get(match.eventId)?.title ?? "Academy session";
}
