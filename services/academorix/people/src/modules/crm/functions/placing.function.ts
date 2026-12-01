import type { EntityManager } from "@mikro-orm/postgresql";
import { coded } from "#lib/errors";

import type { Caller } from "../../athletes/services/access.service";
import { afterCreate, placeChild } from "../../athletes/actions/athletes.action";
import {
  activeGuardiansOf,
  branchScopeOf,
  createEnrollment,
  enrollmentBlocker,
  lockTeam,
  publishEnrollment,
  publishRegistered,
  type Actor,
  type ResolvedGuardian,
} from "../../athletes/services/core.service";
import {
  AthleteRow,
  EnrollmentRow,
  GuardianRow,
  type EnrollmentEntity,
  type TeamRef,
} from "../../../database/entities/entities";
import type { Effects } from "./shared.function";
import { planRef } from "./shared.function";

/*
 * Placing a child from an accepted registration or offer: a known child is enrolled; a new
 * one goes through the console's create flow (`placeChild`: athlete + guardian link +
 * enrollment, atomically). Either way `athlete-registered` asks commerce for the first
 * membership and invoice (the payment link) with the guardian as payer.
 */

export interface PlaceInput {
  team: TeamRef;
  athleteId: string | null;
  child: {
    firstName: string;
    lastName: string;
    dateOfBirth: string;
    gender?: string;
    medicalNotes?: string | null;
  };
  guardian: ResolvedGuardian;
  planId: string | null;
  /** Promo code for the first invoice (row 12.17); commerce checks it. */
  promoCode?: string | null;
  ageOverride?: boolean;
  source: "registration" | "offer";
  sourceId: string;
  /** Row 15.25: the registration's referral code, passed on in `athlete-registered`. */
  referralCode?: string | null;
}

export async function placeFor(
  em: EntityManager,
  a: Caller,
  fx: Effects,
  p: PlaceInput,
  by: Actor,
): Promise<{ athleteId: string; enrollment: EnrollmentEntity }> {
  const plan = planRef(p.team, p.planId);
  const planId = p.planId ?? plan?.id ?? null;
  const membership = planId
    ? { planId, payerUserId: p.guardian.userId, promoCode: p.promoCode?.trim() || null }
    : null;
  if (p.athleteId) {
    const athlete = await em.findOne(
      AthleteRow,
      { id: p.athleteId as never },
      { filters: { scope: false } },
    );
    if (!athlete) throw coded.notFound("people_athlete_not_found", "athlete not found");
    await lockTeam(em, p.team.id);
    const { why } = await enrollmentBlocker(em, a, athlete, p.team, { ageOverride: p.ageOverride });
    if (why) throw coded.failedPrecondition("people_failed_precondition", why);
    const hadActive =
      (await em.count(
        EnrollmentRow,
        { athleteId: athlete.id as never, endedOn: null },
        { filters: { scope: false } },
      )) > 0;
    const enrollment = await createEnrollment(em, a.tenantID, athlete, p.team, {}, by, hadActive);
    if (membership && !athlete.payerUserId) athlete.payerUserId = membership.payerUserId as never;
    await em.flush();
    fx.add(async () => {
      await publishRegistered({
        tenantId: a.tenantID,
        scopeId: athlete.scopeId,
        scopePath: athlete.scopePath,
        athleteId: athlete.id,
        athlete: {
          firstName: athlete.firstName,
          lastName: athlete.lastName,
          dateOfBirth: athlete.dateOfBirth,
        },
        guardians: await activeGuardiansOf(a.tenantID, athlete.id),
        enrollment: {
          enrollmentId: enrollment.id,
          teamId: enrollment.teamId,
          seasonId: enrollment.seasonId,
          sportKey: enrollment.sportKey,
          startedOn: enrollment.startedOn,
        },
        membership,
        source: p.source,
        sourceId: p.sourceId,
        actorUserId: by.userId,
        referralCode: p.referralCode ?? null,
      });
      await publishEnrollment(a.tenantID, enrollment, "started");
    });
    fx.audit({
      action: "enrollment.created",
      scopePath: enrollment.scopePath,
      target: { type: "enrollment", id: enrollment.id, label: p.team.name, athleteId: athlete.id },
      changes: [{ field: "teamId", after: p.team.id, class: "public" }],
    });
    return { athleteId: athlete.id, enrollment };
  }
  const known = await em.findOne(GuardianRow, { userId: p.guardian.userId as never });
  const guardian: ResolvedGuardian = known
    ? {
        ...p.guardian,
        firstName: known.firstName,
        lastName: known.lastName,
        email: known.email,
        phone: known.phone ?? p.guardian.phone,
      }
    : p.guardian;
  const placed = await placeChild(
    em,
    a,
    {
      profile: {
        firstName: p.child.firstName,
        lastName: p.child.lastName,
        dateOfBirth: p.child.dateOfBirth,
        gender: p.child.gender ?? "male",
        medicalNotes: p.child.medicalNotes ?? null,
      },
      guardians: [
        { resolved: guardian, draft: { relationship: "guardian", isPrimary: true }, via: "family" },
      ],
      documents: [],
      team: p.team,
      enrollment: { ageOverride: p.ageOverride },
      payerUserId: membership?.payerUserId ?? null,
      scope: branchScopeOf(p.team),
    },
    by,
  );
  fx.add(() =>
    afterCreate(a, placed.athlete, placed.enrollment, [guardian], {
      membership,
      source: p.source,
      sourceId: p.sourceId,
      referralCode: p.referralCode ?? null,
    }),
  );
  return { athleteId: placed.athlete.id, enrollment: placed.enrollment! };
}
