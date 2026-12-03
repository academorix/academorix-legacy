import { fromPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import { attendanceSubmitted } from "../../../../../attendance/src/infra/topics";
import {
  athleteRegistered,
  athleteUpdated,
  enrollmentChanged,
  guardianLinked,
  type AthleteRegisteredV1,
  type AthleteUpdatedV1,
} from "../../../../../people/src/infra/topics";
import {
  scopeChanged,
  seasonChanged,
  teamChanged,
  type SeasonChangedV1,
  type TeamChangedV1,
} from "../../../../../../platform/tenancy/src/infra/topics";
import {
  consentChanged,
  type ConsentChangedV1,
} from "../../../../../../care/safety/src/infra/topics";
import { wearableSessionImported } from "../../../../../wearables/src/modules/wearables/events/wearable-events.event";
import {
  applyAthlete,
  applyConsentCentrePhoto,
  applyEnrollment,
  applyGuardian,
  applyRegister,
  applyTeam,
  endEnrollment,
  type PhotoConsentSeen,
} from "../actions/internal.action";
import type { Em } from "../functions/model.function";
import { applyWearableSession } from "../services/results.service";
import { tellReviewers } from "../services/suggestion-hand-off.service";
import type { NewSuggestion } from "../functions/suggestion-notices.function";
import { withdrawCardAvatar } from "../actions/api-avatars.action";
import { withdrawCardPhoto } from "../actions/api-player-card.action";
import { takeDownGoalPhotos } from "../actions/media-library.action";
import { settleAfterWrite } from "../actions/api-goals.action";
import { grantGoalAwards, grantStreakAwards } from "../services/auto-awards.service";
import { goalAchieved } from "../../../infra/topics";
import { DevAthleteRow, DevEnrollmentRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { retryOnConflict } from "@academorix/backend-kit/retry";
import { rebaseParams, rebaseSql } from "#lib/ltree";

/*
 * development follows its owners' events into its read models. Every handler is an upsert
 * keyed on the owner's ids, so at-least-once redelivery is safe.
 */

const inTenant = async <T>(tenantId: string, fn: (em: Em) => Promise<T>) =>
  withTenant(await getOrm(), { tenantID: tenantId }, fn);

export const onAthleteRegistered = async (msg: AthleteRegisteredV1) =>
  inTenant(msg.tenantId, async (em) => {
    await applyAthlete(em, msg.tenantId, {
      id: msg.athleteId,
      firstName: msg.athlete.firstName,
      lastName: msg.athlete.lastName,
      dateOfBirth: msg.athlete.dateOfBirth,
    });
    for (const g of msg.guardians)
      await applyGuardian(em, msg.tenantId, g.userId, msg.athleteId, true);
    if (msg.enrollment)
      await applyEnrollment(em, msg.tenantId, {
        id: msg.enrollment.enrollmentId,
        athleteId: msg.athleteId,
        teamId: msg.enrollment.teamId,
        sportKey: msg.enrollment.sportKey,
        seasonId: msg.enrollment.seasonId,
        startedOn: msg.enrollment.startedOn,
        endedOn: null,
        scopePath: msg.scopePath,
      });
  });

export const _athletes = new Subscription(athleteRegistered, "development-athletes", {
  handler: onAthleteRegistered,
});

export const _enrollments = new Subscription(enrollmentChanged, "development-enrollments", {
  handler: async (msg) =>
    inTenant(msg.tenantId, async (em) => {
      if (msg.kind === "ended") return endEnrollment(em, msg.enrollmentId, msg.on);
      await applyEnrollment(em, msg.tenantId, {
        id: msg.enrollmentId,
        athleteId: msg.athleteId,
        teamId: msg.teamId,
        sportKey: msg.sportKey,
        seasonId: msg.seasonId,
        startedOn: msg.on,
        endedOn: null,
        scopePath: msg.scopePath,
      });
    }),
});

export const _guardians = new Subscription(guardianLinked, "development-guardians", {
  handler: async (msg) =>
    inTenant(msg.tenantId, (em) =>
      applyGuardian(em, msg.tenantId, msg.userId, msg.athleteId, msg.kind === "linked"),
    ),
});

export const _registers = new Subscription(attendanceSubmitted, "development-attendance", {
  handler: async (msg) => {
    await inTenant(msg.tenantId, (em) =>
      applyRegister(em, msg.tenantId, {
        eventId: msg.eventId,
        teamId: msg.teamId,
        absentAthleteIds: msg.absentAthleteIds,
        at: new Date(msg.occurredAt),
      }),
    );
    // Attendance commitments settle at the end of their window (the daily job); a register
    // only matters here for goals already past it.
    await settleAfterWrite(msg.tenantId, await teamAthletes(msg.tenantId, msg.teamId));
    // Row 2.34: an attendance-streak award fires on the register that completes the streak.
    await grantStreakAwards(msg.tenantId, { eventId: msg.eventId, teamId: msg.teamId });
  },
});

/** Row 2.34: award templates with a "goal achieved" rule issue once per achieved goal. */
export const _goalAwards = new Subscription(goalAchieved, "development-goal-awards", {
  handler: async (msg) => {
    await grantGoalAwards(msg.tenantId, {
      goalId: msg.goalId,
      athleteId: msg.athleteId,
      title: msg.title,
      teamId: null,
    });
  },
});

async function teamAthletes(tenantId: string, teamId: string): Promise<string[]> {
  const ids: string[] = [];
  await inTenant(tenantId, async (em) => {
    const rows = await em.find(
      DevEnrollmentRow,
      { teamId: teamId as never, endedOn: null },
      { filters: { scope: false } },
    );
    ids.push(...rows.map((r) => r.athleteId as string));
  });
  return ids;
}

/** A scope move rewrites the denormalised scope_path of the team + enrollment read models. */
export const _scopeMoves = new Subscription(scopeChanged, "development-follow-scopes", {
  handler: async (msg) => {
    if (msg.kind !== "moved" || !msg.oldPath) return;
    await inTenant(msg.tenantId, async (em) => {
      for (const t of ["dev_teams", "dev_enrollments"])
        await em.execute(
          `UPDATE ${t} SET scope_path = ${rebaseSql("scope_path")}
            WHERE scope_path <@ ?::ltree`,
          [...rebaseParams(msg.oldPath!, msg.path), msg.oldPath],
        );
    });
  },
});

/**
 * Wearable data → goal-metric readings + pending card suggestions (coach-approved, pre-fill
 * only); then wearable performance goals settle (auto-achieve when met).
 */
export const _wearables = new Subscription(
  wearableSessionImported,
  "development-wearable-suggestions",
  {
    handler: async (msg) => {
      const created: NewSuggestion[] = [];
      await inTenant(msg.tenantId, async (em) => {
        await applyWearableSession(em, msg, created);
      });
      await settleAfterWrite(msg.tenantId, [msg.athleteId]);
      // NL10: the coaches who approve hear that new suggestions wait (a redelivery queues none).
      await tellReviewers(msg.tenantId, created, null);
    },
  },
);

// --- structure (tenancy) — replaces the interim `development.syncTeam` feed ---------------------

export async function onTeamChanged(msg: TeamChangedV1): Promise<void> {
  if (msg.version !== 1) return;
  const t = msg.team;
  await retryOnConflict(() =>
    inTenant(msg.tenantId, (em) =>
      applyTeam(em, msg.tenantId, {
        id: t.teamId,
        scopePath: t.scopePath,
        name: t.name,
        sportKey: t.sportKey,
        ageGroup: t.ageGroup,
        level: t.level,
        seasonId: t.season?.id ?? null,
        seasonName: t.season?.name ?? null,
        seasonStartsOn: t.season?.startsOn ?? null,
        seasonEndsOn: t.season?.endsOn ?? null,
        coachUserIds: t.coaches.flatMap((c) => (c.userId ? [c.userId] : [])),
        status: t.status,
      }),
    ),
  );
}

export async function onSeasonChanged(msg: SeasonChangedV1): Promise<void> {
  if (msg.version !== 1) return;
  await inTenant(msg.tenantId, async (em) => {
    const tenantUuid = fromPublicId("tenant", msg.tenantId);
    await em.execute(
      `UPDATE dev_teams SET season_name = ?, season_starts_on = ?, season_ends_on = ?, updated_at = now() WHERE tenant_id = ?::uuid AND season_id = ?`,
      [msg.season.name, msg.season.startsOn, msg.season.endsOn, tenantUuid, msg.season.id],
    );
  });
}

export const _teams = new Subscription(teamChanged, "development-teams", {
  handler: onTeamChanged,
});
export const _seasons = new Subscription(seasonChanged, "development-seasons", {
  handler: onSeasonChanged,
});

/**
 * people.athlete-updated → gender, the guardians' photo consent (awards' sharing rule) and the
 * athlete's own login (self access). Replaces the interim `development.syncAthlete` calls.
 */
export async function onAthleteUpdated(msg: AthleteUpdatedV1): Promise<void> {
  if (msg.version !== 1) return;
  // Pub/Sub has no order: an older snapshot (esp. photoConsent: true after a withdrawal) is ignored.
  const seen = await retryOnConflict(() =>
    inTenant(msg.tenantId, async (em) => {
      await applyAthlete(em, msg.tenantId, {
        id: msg.athleteId,
        firstName: msg.firstName,
        lastName: msg.lastName,
        dateOfBirth: msg.dateOfBirth,
        gender: msg.gender || null,
        photoConsent: msg.photoConsent,
        // A null keeps the stored login: people never unlinks one, and its creation event (null)
        // can arrive after the link-login event (Pub/Sub has no order), which left an adult
        // athlete without self access (404 on their own development pages).
        selfUserId: msg.selfUserId ?? undefined,
        status: msg.status,
        at: new Date(msg.occurredAt),
        seq: msg.sourceSeq,
      });
      // The truth after the version check: what is stored, not what this message says.
      const row = await em.findOne(DevAthleteRow, { id: msg.athleteId as never });
      return row
        ? { consent: row.photoConsent, owedAt: row.purgeOwedAt ?? null, seq: row.sourceSeq ?? null }
        : null;
    }),
  );
  if (seen) await settlePhotoWithdrawal(msg.tenantId, msg.athleteId, seen);
}

/**
 * A withdrawn photo consent takes the stylised avatar (row 12.25), the realistic card photo and
 * its cut-out (ACA-3979) and a child's goal check-in photos with it. Keyed on what is
 * STORED (consent false, or a purge still owed from an applied withdrawal), never on whether
 * this message applied: a purge that failed after the row committed is retried by the
 * redelivery (ignored by the version check) or by any later message, even after a re-grant.
 * The purge is idempotent; the owed marker is cleared only once it succeeded. Shared by the
 * people snapshot and the Consent Centre's Photos answer (ACA-1207).
 */
async function settlePhotoWithdrawal(
  tenantId: string,
  athleteId: string,
  seen: PhotoConsentSeen,
): Promise<void> {
  // Consent withdrawn now: any avatar goes (no cut-off). Only an owed purge after a re-grant: only
  // an avatar that existed at the withdrawal (one made after the grant is newer and stays).
  const madeBefore = seen.consent === false ? undefined : seen.owedAt;
  // Consent stands and nothing is owed: nothing to take down.
  if (madeBefore === null) return;
  await withdrawCardAvatar(tenantId, athleteId, madeBefore ? { madeBefore } : undefined);
  // ACA-3979: the realistic card photo and cut-out go with it (their files and the stored refs),
  // so files never keeps a withdrawn photo for its uploader or anyone else. Idempotent.
  await withdrawCardPhoto(tenantId, athleteId, madeBefore ? { madeBefore } : undefined);
  // ACA-893: a child's goal check-in photos are taken down too (files' media library path:
  // hidden at once everywhere, audited, deleted after the retention window). Idempotent.
  await takeDownGoalPhotos(tenantId, athleteId, madeBefore);
  await inTenant(tenantId, (em) =>
    // Not if a newer withdrawal landed meanwhile (a newer people seq, or a newer owed time from
    // either source): it owes its own purge.
    em.nativeUpdate(
      DevAthleteRow,
      { id: athleteId, sourceSeq: seen.seq, purgeOwedAt: seen.owedAt },
      { purgeOwedAt: null },
    ),
  );
}

export const _athleteFacts = new Subscription(athleteUpdated, "development-athlete-facts", {
  handler: onAthleteUpdated,
});

/**
 * safety.consent-changed, kind `photo` (ACA-1207): the Consent Centre's Photos answer is the one
 * the card photo panel and the generic Photos row write, and its withdraw wording promises the
 * photo leaves the player card, the card is not shared as a picture and the stylised avatar is
 * deleted. A "no" here therefore turns development's photo consent off whatever people says,
 * and runs the same purge as a people withdrawal; a later "yes" gives back only what the
 * guardians' own yes allows. Other kinds belong to other services.
 */
export async function onConsentCentreChanged(msg: ConsentChangedV1): Promise<void> {
  if (msg.version !== 1 || msg.kind !== "photo") return;
  const at = new Date(msg.occurredAt);
  if (Number.isNaN(at.getTime())) return;
  const seen = await retryOnConflict(() =>
    inTenant(msg.tenantId, (em) => applyConsentCentrePhoto(em, msg.athleteId, msg.granted, at)),
  );
  if (!seen) {
    // Not known here yet (athlete-registered still on its way): a "no" must not be lost, so it
    // is redelivered until the athlete exists. A "yes" changes nothing on its own.
    if (!msg.granted)
      throw new Error("development: athlete not known yet; the photo withdrawal is retried");
    return;
  }
  await settlePhotoWithdrawal(msg.tenantId, msg.athleteId, seen);
}

export const _consentCentrePhoto = new Subscription(
  consentChanged,
  "development-consent-centre-photo",
  { handler: onConsentCentreChanged },
);
