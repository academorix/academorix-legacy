import { withTenant } from "@academorix/db";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import {
  grantChanged,
  type GrantChangedV1,
} from "../../../../../../platform/iam/src/modules/grants/events/events.event";
import {
  athleteUpdated,
  type AthleteUpdatedV1,
} from "../../../../../../academorix/people/src/infra/topics";
import {
  rosterChanged,
  type RosterChangedV1,
} from "../../../../../../academorix/scheduling/src/infra/topics";
import {
  staffChanged,
  teamChanged,
  type StaffChangedV1,
  type TeamChangedV1,
} from "../../../../../../platform/tenancy/src/infra/topics";
import { rememberTenant, type Em } from "../services/core.service";
import { syncRotaMember } from "../../dsl_rota/actions/dsl-rota-check";
import { dslRotaDeliveryTracked } from "../../dsl_rota/actions/dsl-rota-delivery";
import { DSL_ROLE } from "../../dsl_rota/functions/dsl-rota-drift";
import { AthleteRow, AthleteTeamRow } from "../../../database/entities/entities";
import { applyStaff, upsertAthlete, upsertTeam } from "../actions/internal.action";
import { tellOwnersNoLead } from "../../safeguarding/actions/no-lead.action";
import { getOrm } from "../../../database/orm";
import { retryOnConflict } from "@academorix/backend-kit/retry";

/*
 * safety's feeds from the owners (idempotent upserts; the interim `syncStaff` / `syncAthlete`
 * endpoints stay for the dev seed and tests; the DSL rota has no such endpoint, ACA-3090):
 *
 *   tenancy.staff-changed      → staff (name, title, teams, login, office flag)
 *   tenancy.team-changed       → team names / paths on the athletes' team rows
 *   iam.grant-changed (dsl)    → the DSL rota (holders of the `dsl` role)
 *   scheduling.roster-changed  → athletes known from a roster (desk pickup for a
 *                                scheduling-only roster: no more "athlete not found")
 *   people.athlete-updated     → name, birth date, status and the athlete's OWN login
 *                                (`selfUserId`): without it a coach couldn't message a 13+
 *                                athlete with their own account (messaging's contacts)
 */

/** One handler's transaction; the tenant is recorded first, outside it (core.ts `rememberTenant`). */
const inTenant = async <T>(tenantId: string, fn: (em: Em) => Promise<T>) => {
  await rememberTenant(tenantId);
  return retryOnConflict(async () => withTenant(await getOrm(), { tenantID: tenantId }, fn));
};

export async function onStaffChanged(msg: StaffChangedV1): Promise<void> {
  if (msg.version !== 1) return;
  const s = msg.staff;
  await inTenant(msg.tenantId, async (em) => {
    await applyStaff(em, msg.tenantId, {
      staffId: s.staffId,
      userId: s.userId,
      name: s.name,
      title: s.title,
      teamIds: msg.kind === "left" ? [] : s.teamIds,
      office: s.office,
    });
    await em.flush();
  });
}

export async function onTeamChanged(msg: TeamChangedV1): Promise<void> {
  if (msg.version !== 1) return;
  await inTenant(msg.tenantId, async (em) => {
    for (const r of await em.find(AthleteTeamRow, { teamId: msg.team.teamId as never })) {
      r.teamName = msg.team.name;
      r.teamPath = msg.team.scopePath;
      r.updatedAt = new Date();
    }
    await em.flush();
  });
}

export { DSL_ROLE };

/**
 * `safety-dsl-rota` (iam.grant-changed): a `dsl` grant was given or revoked, so the person's place
 * on the rota is set from iam's answer NOW, whichever way the message points (ACA-2929). That makes
 * it idempotent and order-safe: a redelivered or late "given" after the grant was taken back never
 * puts a replaced lead back, and a revoke that leaves another `dsl` grant keeps them. Any real
 * failure (iam, the database) throws, so Pub/Sub retries; nothing is swallowed. Whatever an event
 * still misses, the `safety-dsl-rota-check` cron repairs from iam and tells Ops (dsl-rota-check.ts).
 */
export async function onGrantChanged(msg: GrantChangedV1): Promise<void> {
  if (msg.version !== 1 || msg.role !== DSL_ROLE) return;
  const holds = await syncRotaMember(msg.tenantId, msg.userId);
  // The lead was removed and the rota may now be empty with cases still open: tell the academy's
  // owners and admins now, not at tomorrow's reminder (a count of cases only, never a case).
  if (!holds)
    await tellOwnersNoLead(msg.tenantId).catch((e: unknown) =>
      warn("safety: could not check the rota after a lead was removed", {
        error: e instanceof Error ? e.message : String(e),
      }),
    );
}

export async function onRosterChanged(msg: RosterChangedV1): Promise<void> {
  if (msg.version !== 1) return;
  await inTenant(msg.tenantId, async (em) => {
    for (const j of msg.joined) {
      const known = await em.findOne(AthleteRow, { id: j.athleteId as never });
      if (!known)
        await upsertAthlete(em, msg.tenantId, {
          athleteId: j.athleteId,
          scopePath: msg.teamPath,
          firstName: j.firstName,
          lastName: j.lastName,
          dateOfBirth: j.dateOfBirth ?? "",
        });
      await upsertTeam(em, msg.tenantId, j.athleteId, msg.teamId, msg.teamName, msg.teamPath);
    }
    for (const athleteId of msg.left) {
      const t = await em.findOne(AthleteTeamRow, {
        athleteId: athleteId as never,
        teamId: msg.teamId as never,
      });
      if (t) em.remove(t);
    }
    await em.flush();
  });
}

export async function onAthleteUpdated(msg: AthleteUpdatedV1): Promise<void> {
  if (msg.version !== 1) return;
  await inTenant(msg.tenantId, async (em) => {
    // Pub/Sub has no order: upsertAthlete ignores a snapshot older than or equal to the last
    // applied seq (and an unversioned one once a versioned one was applied).
    await upsertAthlete(em, msg.tenantId, {
      athleteId: msg.athleteId,
      scopePath: msg.scopePath,
      firstName: msg.firstName,
      lastName: msg.lastName,
      dateOfBirth: msg.dateOfBirth,
      status: msg.status,
      // A null keeps the stored login: people never unlinks one (the link is set once, see
      // people internal.ts linkAthleteLogin), and the creation event (null) can arrive after the
      // link-login event since Pub/Sub has no order. Clearing it left a 13+ athlete without a
      // login here, so coaches lost them as a messaging contact.
      athleteUserId: msg.selfUserId ?? undefined,
      sourceSeq: msg.sourceSeq,
    });
    await em.flush();
  });
}

export const _staff = new Subscription(staffChanged, "safety-staff", { handler: onStaffChanged });
export const _teams = new Subscription(teamChanged, "safety-teams", { handler: onTeamChanged });
// ACA-2933: the delivery monitor (oldest undelivered, retrying, dead letters; dsl-rota-delivery.ts)
// and an explicit retry policy: 10 s doubling to 5 min, 16 retries, so the last attempt lands about
// an hour after the first (10+20+40+80+160 = 310 s, then 11 × 300 s = 3300 s: 3610 s). The same
// literal is DSL_ROTA_RETRY_POLICY in dsl-rota-delivery-model.ts; its test pins both.
export const _dsl = new Subscription(grantChanged, "safety-dsl-rota", {
  handler: dslRotaDeliveryTracked(onGrantChanged),
  retryPolicy: { minBackoff: "10s", maxBackoff: "5m", maxRetries: 16 },
});
export const _rosters = new Subscription(rosterChanged, "safety-rosters", {
  handler: onRosterChanged,
});
export const _athleteUpdates = new Subscription(athleteUpdated, "safety-athlete-updates", {
  handler: onAthleteUpdated,
});
