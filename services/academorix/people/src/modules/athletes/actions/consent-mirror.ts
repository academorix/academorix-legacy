import { CONSENT_KINDS, type ConsentBasis, type ConsentKind } from "@academorix/domain";
import { fromPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import { AthleteConsentRow, type AthleteConsentEntity } from "../../../database/entities/entities";

/*
 * ACA-2584 (CTO ruling, FIG-88): the Consent Centre (safety) is the one source of truth for the
 * consents people used to keep on guardian links. people keeps only a MIRROR of its current answer
 * per athlete (`athlete_consents`): fed by safety's `consent-changed` (any decision: the guardian's,
 * a paper form staff put on file, a withdrawal) and written at once when the guardian answers
 * through people (`setConsents`). people never decides a consent and never writes one for a
 * guardian. Readers (the athlete summary, households, the data export, the snapshot's
 * `photoConsent`) read the mirror; the frozen link columns are history only.
 *
 * The mirror keeps the answer IN FORCE (ACA-1883), never the raw "yes": `granted` is the Consent
 * Centre's `consentInForce` with the academy's re-ask policy when the decision was announced, and
 * `in_force_until` the time an in-force yes stops counting on its own (a photo yes with no wording
 * version, or a migrated staff yes, at the end of its grace). Readers use `mirrorGranted`; once the
 * time passes, the facts sweep turns the row off (`athlete_consents_lapse`), which republishes the
 * athlete snapshot, so development's cards and avatars follow without anyone answering.
 *
 * Which announcement wins (D1): the one with the greater (`decisionsThrough`, `resolvedAt`), the
 * latest decision safety had on record and when it read the answer, never the newer `decidedAt`. A
 * guardian's own "no" (t1) stands over a later desk yes (t2) (CTO rule R1), so the standing
 * decision's time can be older than what the mirror already saw; ordering by it would drop the no.
 * An announcement with the key the row already holds never turns a lapsed row back on (ACA-2630):
 * only a later read or a later decision can (`announcementReplaces`).
 * Only safety's resolved answers are written here (the guardian's write through people, the legacy
 * hand-over, the events): people never mirrors a raw yes of its own (D2).
 */

/** people's kinds (the wire's `photo`, `medical`, `transport`) → the Consent Centre's. */
export const CENTRE_KIND: Readonly<Record<ConsentKind, MirroredKind>> = {
  photo: "photo",
  medical: "emergency_treatment",
  transport: "transport",
};

export type MirroredKind = "photo" | "emergency_treatment" | "transport";

const MIRRORED: ReadonlySet<string> = new Set<MirroredKind>([
  "photo",
  "emergency_treatment",
  "transport",
]);

export function isMirroredKind(kind: string): kind is MirroredKind {
  return MIRRORED.has(kind);
}

/** A stored basis, read fail-closed: anything unknown is not a person's own decision. */
export function basisOf(stored: string | null | undefined): ConsentBasis {
  return stored === "person" || stored === "paper" ? stored : "paper_legacy";
}

export interface MirroredDecision {
  /** The answer in force (`consentInForce`), never the raw record. */
  granted: boolean;
  /** When an in-force yes stops counting on its own; null: until someone answers again. */
  inForceUntil: string | null;
  basis: ConsentBasis;
  /** The standing decision's own time (the Consent Centre row's `at`), shown to readers. */
  decidedAt: string;
  /** The latest decision on record when safety announced it; orders announcements (D1). */
  decisionsThrough: string;
  /** When safety read the answer; orders announcements with the same decisions (D4). */
  resolvedAt: string;
  /** The person whose own decision stands; null for paper, legacy, or unknown (an event). */
  byUser: string | null;
  /** R4: a migrated tick nobody's name was recorded with. */
  unattributed: boolean;
  /** R2: a paper form received after a guardian's own no, waiting for them to confirm. */
  pendingPaper: boolean;
}

/**
 * The answer as stored (pure): a yes whose in-force time already passed is stored as a no with no
 * end, so a late or redelivered announcement never turns a lapsed yes back on.
 */
export function storedAnswer(
  d: Pick<MirroredDecision, "granted" | "inForceUntil">,
  now: Date = new Date(),
): { granted: boolean; inForceUntil: string | null } {
  if (!d.granted) return { granted: false, inForceUntil: null };
  if (d.inForceUntil !== null && !(now.getTime() < Date.parse(d.inForceUntil)))
    return { granted: false, inForceUntil: null };
  return { granted: true, inForceUntil: d.inForceUntil };
}

/** Does this mirror row count now (pure): in force, and its in-force time not passed. */
export function mirrorGranted(
  r: Pick<AthleteConsentEntity, "granted" | "inForceUntil">,
  now: Date = new Date(),
): boolean {
  if (!r.granted) return false;
  const until = r.inForceUntil ?? null;
  return until === null || now.getTime() < until.getTime();
}

/** The parts of a mirror row the write rule reads, as stored. */
export interface StoredMirrorRow {
  granted: boolean;
  inForceUntil: Date | null;
  basis: string;
  decidedAt: Date;
  decisionsThrough: Date | null;
  resolvedAt: Date | null;
  unattributed: boolean;
  pendingPaper: boolean;
}

/** -1, 0 or 1: how the (`decisionsThrough`, `resolvedAt`) key of `d` orders against the row's. */
function keyOrder(
  stored: StoredMirrorRow,
  d: Pick<MirroredDecision, "decisionsThrough" | "resolvedAt">,
): number {
  const through = (stored.decisionsThrough ?? stored.decidedAt).getTime();
  const read = (stored.resolvedAt ?? stored.decidedAt).getTime();
  const dThrough = Date.parse(d.decisionsThrough);
  if (dThrough !== through) return dThrough < through ? -1 : 1;
  const dRead = Date.parse(d.resolvedAt);
  return dRead === read ? 0 : dRead < read ? -1 : 1;
}

/**
 * Does this announcement replace the stored mirror row (pure)? `mirrorDecision`'s upsert is the
 * same rule in SQL (atomic there, against concurrent deliveries); this is what the pure tests pin.
 *
 * - No row yet: it is written.
 * - A smaller (`decisionsThrough`, `resolvedAt`) never overwrites a greater one (D1, D4).
 * - The same key never turns a no into a yes (ACA-2630, R4 grace end). An announcement with the
 *   key the row already holds is the same read of the Consent Centre: a redelivery, or the
 *   hand-over's own `consent-changed` twin of the answer it mirrored directly. Once the facts sweep
 *   lapsed that row at its grace end (`athlete_consents_lapse` keeps the key), the twin delivered
 *   after it must not turn it back on with the grace end it carries: that end is judged on this
 *   process's clock, the lapse on the database's, and the stricter answer wins. Only a later read
 *   (a re-announcement) or a later decision (the guardian's confirmation) can.
 * - An identical answer writes nothing (no snapshot republish for a redelivery or a re-run).
 */
export function announcementReplaces(
  stored: StoredMirrorRow | null,
  d: MirroredDecision,
  now: Date = new Date(),
): boolean {
  if (stored === null) return true;
  const order = keyOrder(stored, d);
  if (order < 0) return false;
  const next = storedAnswer(d, now);
  if (order === 0 && next.granted && !stored.granted) return false;
  const until = next.inForceUntil === null ? null : Date.parse(next.inForceUntil);
  const same =
    stored.granted === next.granted &&
    (stored.inForceUntil?.getTime() ?? null) === until &&
    stored.basis === d.basis &&
    stored.decidedAt.getTime() === Date.parse(d.decidedAt) &&
    stored.unattributed === d.unattributed &&
    stored.pendingPaper === d.pendingPaper;
  return !same;
}

/**
 * Upsert one kind's current answer as safety resolved it, by `announcementReplaces`: an
 * announcement with smaller (`decisionsThrough`, `resolvedAt`) never overwrites a greater one, the
 * same key never turns a lapsed no back into a yes (ACA-2630), and an identical answer writes
 * nothing (no snapshot republish for a redelivery or a hand-over re-run). True when it wrote.
 */
export async function mirrorDecision(
  em: EntityManager,
  tenantId: string,
  athleteId: string,
  kind: MirroredKind,
  d: MirroredDecision,
): Promise<boolean> {
  const stored = storedAnswer(d);
  const r = await em.execute<{ affectedRows?: number }>(
    `INSERT INTO athlete_consents
       (tenant_id, athlete_id, kind, granted, in_force_until, basis, decided_at, by_user,
        decisions_through, resolved_at, unattributed, pending_paper, updated_at)
     VALUES (?::uuid, ?::uuid, ?, ?, ?::timestamptz, ?, ?::timestamptz, ?::uuid,
             ?::timestamptz, ?::timestamptz, ?, ?, now())
     ON CONFLICT (athlete_id, kind) DO UPDATE
       SET granted = EXCLUDED.granted, in_force_until = EXCLUDED.in_force_until,
           basis = EXCLUDED.basis, decided_at = EXCLUDED.decided_at,
           by_user = COALESCE(EXCLUDED.by_user,
                              CASE WHEN athlete_consents.decided_at = EXCLUDED.decided_at
                                    AND athlete_consents.basis = EXCLUDED.basis
                                   THEN athlete_consents.by_user END),
           decisions_through = EXCLUDED.decisions_through,
           resolved_at = EXCLUDED.resolved_at,
           unattributed = EXCLUDED.unattributed,
           pending_paper = EXCLUDED.pending_paper,
           updated_at = now()
     WHERE (COALESCE(athlete_consents.decisions_through, athlete_consents.decided_at),
            COALESCE(athlete_consents.resolved_at, athlete_consents.decided_at))
           <= (EXCLUDED.decisions_through, EXCLUDED.resolved_at)
       AND NOT (EXCLUDED.granted AND NOT athlete_consents.granted
                AND (COALESCE(athlete_consents.decisions_through, athlete_consents.decided_at),
                     COALESCE(athlete_consents.resolved_at, athlete_consents.decided_at))
                    = (EXCLUDED.decisions_through, EXCLUDED.resolved_at))
       AND (athlete_consents.granted, athlete_consents.in_force_until, athlete_consents.basis,
            athlete_consents.decided_at, athlete_consents.unattributed,
            athlete_consents.pending_paper)
           IS DISTINCT FROM (EXCLUDED.granted, EXCLUDED.in_force_until, EXCLUDED.basis,
                             EXCLUDED.decided_at, EXCLUDED.unattributed,
                             EXCLUDED.pending_paper)`,
    [
      fromPublicId("tenant", tenantId),
      fromPublicId("athlete", athleteId),
      kind,
      stored.granted,
      stored.inForceUntil,
      d.basis,
      d.decidedAt,
      d.byUser ? fromPublicId("user", d.byUser) : null,
      d.decisionsThrough,
      d.resolvedAt,
      d.unattributed,
      d.pendingPaper,
    ],
    "run",
  );
  return (r.affectedRows ?? 0) > 0;
}

/** The mirror rows of these athletes, by athlete (inside withTenant). */
export async function mirrorRows(
  em: EntityManager,
  athleteIds: readonly string[],
): Promise<Map<string, AthleteConsentEntity[]>> {
  const out = new Map<string, AthleteConsentEntity[]>();
  if (athleteIds.length === 0) return out;
  const rows = await em.find(AthleteConsentRow, { athleteId: { $in: [...new Set(athleteIds)] } });
  for (const r of rows) {
    const list = out.get(r.athleteId) ?? [];
    list.push(r);
    out.set(r.athleteId, list);
  }
  return out;
}

/** One athlete's current answer per people kind, from the mirror (undefined: no decision yet). */
export function mirroredByPeopleKind(
  rows: readonly AthleteConsentEntity[] | undefined,
): Partial<Record<ConsentKind, AthleteConsentEntity>> {
  const out: Partial<Record<ConsentKind, AthleteConsentEntity>> = {};
  for (const k of CONSENT_KINDS) {
    const r = rows?.find((x) => x.kind === CENTRE_KIND[k]);
    if (r) out[k] = r;
  }
  return out;
}
