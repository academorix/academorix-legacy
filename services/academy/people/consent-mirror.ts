import { CONSENT_KINDS, type ConsentBasis, type ConsentKind } from "@academorix/domain";
import { fromPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import { AthleteConsentRow, type AthleteConsentEntity } from "./entities";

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
  /** The decision's own time (the Consent Centre row's `at`): the newer one wins. */
  decidedAt: string;
  /** The guardian, when people saw the write itself; null from an event. */
  byUser: string | null;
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

/**
 * Upsert one kind's current answer; an older decision never overwrites a newer one, and an
 * identical one writes nothing (no snapshot republish for a redelivery). True when it wrote.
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
        updated_at)
     VALUES (?::uuid, ?::uuid, ?, ?, ?::timestamptz, ?, ?::timestamptz, ?::uuid, now())
     ON CONFLICT (athlete_id, kind) DO UPDATE
       SET granted = EXCLUDED.granted, in_force_until = EXCLUDED.in_force_until,
           basis = EXCLUDED.basis, decided_at = EXCLUDED.decided_at,
           by_user = COALESCE(EXCLUDED.by_user,
                              CASE WHEN athlete_consents.decided_at = EXCLUDED.decided_at
                                   THEN athlete_consents.by_user END),
           updated_at = now()
     WHERE athlete_consents.decided_at <= EXCLUDED.decided_at
       AND (athlete_consents.granted, athlete_consents.in_force_until, athlete_consents.basis,
            athlete_consents.decided_at)
           IS DISTINCT FROM (EXCLUDED.granted, EXCLUDED.in_force_until, EXCLUDED.basis,
                             EXCLUDED.decided_at)`,
    [
      fromPublicId("tenant", tenantId),
      fromPublicId("athlete", athleteId),
      kind,
      stored.granted,
      stored.inForceUntil,
      d.basis,
      d.decidedAt,
      d.byUser ? fromPublicId("user", d.byUser) : null,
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
