import { clearanceExpired, type Clearance } from "@academorix/domain";

/*
 * N6-3 (ACA-1131): the standing of every clearance row, decided once on the server so no screen
 * works out "replaced" or "in force" from the list or the browser's clock.
 */

/** A clearance's facts the standing is read from. */
export type ClearanceFacts = Pick<
  Clearance,
  "id" | "kind" | "outcome" | "issuedOn" | "expiresOn" | "injuryId" | "recordedAt"
>;

export interface ClearanceStanding {
  /** The newer clearance that took this one's place, or null while it is the latest. */
  replacedBy: string | null;
  /** Its expiry date has passed on `day` (no expiry date never expires; the last day is in date). */
  expired: boolean;
  /** The latest of its line, cleared (with or without restrictions) and in date. */
  inForce: boolean;
}

/**
 * The line a clearance belongs to. A return-to-play clearance belongs to its own injury, so only
 * a newer one for the same injury replaces it; a pre-participation clearance is replaced by the
 * newer pre-participation one (eligibility reads the newest only). With no such link a record is
 * never replaced (lead verdict N6: not by kind alone, across different injuries).
 */
export function clearanceLine(c: Pick<ClearanceFacts, "kind" | "injuryId">): string | null {
  if (c.injuryId) return `${c.kind}:${c.injuryId}`;
  return c.kind === "pre_participation" ? c.kind : null;
}

const older = (a: ClearanceFacts, b: ClearanceFacts) =>
  a.issuedOn.localeCompare(b.issuedOn) ||
  a.recordedAt.localeCompare(b.recordedAt) ||
  a.id.localeCompare(b.id);

/**
 * The standing of each of one athlete's clearances on `day`, by clearance id. `replacedBy` names
 * the next newer clearance of the same line (issue date, then the time it was recorded). For the
 * latest pre-participation clearance `inForce` is exactly the eligibility word being `valid`.
 */
export function clearanceStandings(
  clearances: readonly ClearanceFacts[],
  day: string,
): Map<string, ClearanceStanding> {
  const lines = new Map<string, ClearanceFacts[]>();
  for (const c of clearances) {
    const line = clearanceLine(c);
    if (line === null) continue;
    lines.set(line, [...(lines.get(line) ?? []), c]);
  }
  const next = new Map<string, string>();
  for (const members of lines.values()) {
    const sorted = [...members].sort(older);
    for (let i = 0; i < sorted.length - 1; i++) next.set(sorted[i]!.id, sorted[i + 1]!.id);
  }
  const out = new Map<string, ClearanceStanding>();
  for (const c of clearances) {
    const replacedBy = next.get(c.id) ?? null;
    const expired = clearanceExpired(c, day as never);
    out.set(c.id, {
      replacedBy,
      expired,
      inForce: replacedBy === null && !expired && c.outcome !== "not_cleared",
    });
  }
  return out;
}
