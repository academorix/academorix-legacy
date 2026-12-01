import { CONSENT_KINDS, legacyRecordedAfterAdult, standingDecision } from "@academorix/domain";

import { CENTRE_KIND, type MirroredKind } from "./consent-mirror";

/*
 * ACA-2584 (CTO ruling, FIG-88): the pure rules of the legacy consent hand-over
 * (`consent-legacy-export.ts`), also read by people's own views while an academy's old decisions
 * are not handed over yet, so a reader shows exactly what the hand-over will keep. A decision is
 * the guardian's own (`person`) only when the link's log names that guardian as its recorder;
 * everything else (staff, the register flow, the import, a tick with no recorder) is legacy paper,
 * never counted as given. Across a child's guardians the answer is merged protectively
 * (`standingDecision`): a legacy staff yes never stands over any guardian's own decision or a no.
 */

type StoredLog = Record<string, { by?: string | null; at?: string | null; byName?: string | null }>;

export interface LegacyRow {
  sourceRef: string;
  athleteId: string;
  kind: MirroredKind;
  granted: boolean;
  at: string;
  /** Who recorded it; null when nobody was recorded (then always `paper_legacy`). */
  byUserId: string | null;
  byName: string;
  basis: "person" | "paper_legacy";
  source: "legacy_people_link" | "legacy_guest";
}

/** The name shown for a legacy tick nobody's name was recorded with (never the guardian). */
export const UNATTRIBUTED_NAME = "Not recorded (legacy)";

/**
 * The legacy rows of one guardian link (pure). A decision is the guardian's own (`person`) ONLY
 * when the log names the linked guardian as its recorder (`log.by === link.userId`); anyone
 * else's is `paper_legacy`. A decision with no recorder (a log with no `by`, or a tick with no log
 * at all, dated from the link) is `paper_legacy` with no recorder: it is never counted as given
 * and never dropped. A kind with neither a log nor a tick has no decision.
 */
export function linkLegacyRows(link: {
  athleteId: string;
  userId: string;
  guardianName: string;
  consents: Record<string, boolean>;
  consentLog: StoredLog;
  /** When the link was made: the date of a tick with no log entry. */
  linkedAt?: string;
}): LegacyRow[] {
  return CONSENT_KINDS.flatMap((k): LegacyRow[] => {
    const log = link.consentLog[k];
    const granted = link.consents[k] === true;
    const at = log?.at ?? (granted ? (link.linkedAt ?? null) : null);
    if (!at) return [];
    const by = log?.at ? (log.by ?? null) : null;
    const own = by !== null && by === link.userId;
    return [
      {
        sourceRef: `link:${link.athleteId}:${link.userId}:${k}:${at}`,
        athleteId: link.athleteId,
        kind: CENTRE_KIND[k],
        granted,
        at,
        byUserId: by,
        byName:
          by === null
            ? UNATTRIBUTED_NAME
            : (log?.byName ?? (own ? link.guardianName : "Academy staff")),
        basis: own ? "person" : "paper_legacy",
        source: "legacy_people_link",
      },
    ];
  });
}

/** A guest visit's desk ticks (pure): always staff, so always `paper_legacy`. */
export function guestLegacyRows(g: {
  athleteId: string;
  createdBy: string;
  createdAt: string;
  photo: boolean;
  medical: boolean;
}): LegacyRow[] {
  const row = (kind: MirroredKind): LegacyRow => ({
    sourceRef: `guest:${g.athleteId}:${kind}`,
    athleteId: g.athleteId,
    kind,
    granted: true,
    at: g.createdAt,
    byUserId: g.createdBy,
    byName: "Academy staff",
    basis: "paper_legacy",
    source: "legacy_guest",
  });
  return [...(g.photo ? [row("photo")] : []), ...(g.medical ? [row("emergency_treatment")] : [])];
}

/**
 * The current answer per athlete and kind among legacy rows (pure), merged across the child's
 * guardian links (and guest visits) protectively, exactly as the Consent Centre reads them
 * (`standingDecision`): any guardian's own standing no wins (R1, R3), else the latest stands,
 * except that a legacy staff yes is set aside while any guardian's own decision or any no is on
 * record. CTO ruling (1) (ACA-2584 r8): a row dated on or after the athlete's 18th birthday
 * (`birthOf`: their date of birth) is never counted, exactly as safety reads it once handed over
 * (`legacyRecordedAfterAdult`); it is still handed over and kept in the history there.
 */
export function latestLegacy(
  rows: readonly LegacyRow[],
  birthOf: (athleteId: string) => string | null | undefined = () => null,
): LegacyRow[] {
  const byKey = new Map<string, LegacyRow[]>();
  for (const r of rows) {
    if (legacyRecordedAfterAdult(birthOf(r.athleteId), r.at)) continue;
    const key = `${r.athleteId}:${r.kind}`;
    const list = byKey.get(key) ?? [];
    list.push(r);
    byKey.set(key, list);
  }
  return [...byKey.values()].flatMap((list) => {
    const s = standingDecision(list, (r) => r.byUserId);
    return s ? [s] : [];
  });
}
