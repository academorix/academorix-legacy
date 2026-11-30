import { withTenant } from "@academorix/db";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { iam } from "~encore/clients";

import { grantChanged, type GrantChangedV1 } from "../../platform/iam/events";
import { athleteUpdated, type AthleteUpdatedV1 } from "../../academy/people/events";
import { rosterChanged, type RosterChangedV1 } from "../../academy/scheduling/events";
import {
  staffChanged,
  teamChanged,
  type StaffChangedV1,
  type TeamChangedV1,
} from "../../platform/tenancy/events";
import { rememberTenant, type Em } from "./core";
import { dslRotaDeliveryTracked } from "./dsl-rota-delivery";
import { AthleteRow, AthleteTeamRow, DirectoryRow, DslRow } from "./entities";
import { applyStaff, upsertAthlete, upsertTeam } from "./internal";
import { tellOwnersNoLead } from "./no-lead";
import { getOrm } from "./orm";
import { retryOnConflict } from "@academorix/backend-kit/retry";

/*
 * safety's feeds from the owners (idempotent upserts; the interim `syncStaff` / `syncDslRota` /
 * `syncAthlete` endpoints stay for the dev seed and tests):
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

export const DSL_ROLE = "dsl";

export async function onGrantChanged(msg: GrantChangedV1): Promise<void> {
  if (msg.version !== 1 || msg.role !== DSL_ROLE) return;
  // A revoke may leave another dsl grant in place: ask iam what the user holds now.
  const holds =
    msg.kind === "given" ||
    (await iam.resolve({ userID: msg.userId, tenantID: msg.tenantId })).grants.some(
      (g) => g.role === DSL_ROLE,
    );
  await inTenant(msg.tenantId, async (em) => {
    const cur = await em.findOne(DslRow, { userId: msg.userId as never });
    if (holds && !cur) {
      const dir = await em.findOne(DirectoryRow, { userId: msg.userId as never });
      em.create(DslRow, {
        tenantId: msg.tenantId as never,
        userId: msg.userId as never,
        name: dir?.name ?? "Designated safeguarding lead",
        updatedAt: new Date(),
      });
    }
    if (!holds && cur) em.remove(cur);
    await em.flush();
  });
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
