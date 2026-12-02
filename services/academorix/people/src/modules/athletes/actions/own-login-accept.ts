import { ownLoginInvitePlan, ownLoginMinAgeOf } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";
import { identity, notifications } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { coded } from "../../../../../../platform/service-kit/errors";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";
import { recordAudit } from "../../people/functions/audit-publish.function";
import {
  liveAthlete,
  lockAthletesInOrder,
  publishAthleteUpdated,
  returnHeldIn,
} from "../services/core.service";
import {
  AthleteRow,
  FamilyInviteInboxRow,
  FamilyInviteRow,
  GuardianLinkRow,
  type Athlete,
  type FamilyInviteEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  academyToday,
  athleteRef,
  hasLeft,
  ownLoginMinAgeSetting,
  requireOwnLogin,
  userRef,
} from "./own-login-gate";
import { carryReturnHoldByAddress } from "./return-hold-address-key";

/*
 * ACA-2775: the athlete's side of their own login, and what the invite, approval, accept and
 * handover paths share (own-login-invites.ts, invites.ts `acceptFamilyInvite`, handover.ts). It
 * imports nothing from invites.ts, so the accept in invites.ts can call it without a cycle. The
 * rules and the threat model are in own-login-invites.ts.
 */

// --- notices (in-app; best effort) ------------------------------------------------------------------

export type Lang = "en" | "ar" | "ru";
export type Notice = { title: string; body: string };

export const OWN_LOGIN_NOTICE: Record<
  Lang,
  {
    approve: (child: string) => Notice;
    approved: (child: string) => Notice;
    refused: () => Notice;
    linked: (child: string) => Notice;
  }
> = {
  en: {
    approve: (child: string) => ({
      title: "Approve an own login",
      body: `The academy asked to give ${child} a login of their own. Open it to approve or refuse.`,
    }),
    approved: (child: string) => ({
      title: "Own login approved",
      body: `A guardian approved ${child}'s own login. The invite is on its way.`,
    }),
    refused: () => ({
      title: "Own login refused",
      body: "A guardian refused the athlete's own login. The invite was withdrawn.",
    }),
    linked: (child: string) => ({
      title: "Own login ready",
      body: `${child} now signs in with a login of their own.`,
    }),
  },
  ar: {
    approve: (child: string) => ({
      title: "وافِق على حساب خاص",
      body: `طلبت الأكاديمية منح ${child} حسابًا خاصًا به. افتح الطلب للموافقة أو الرفض.`,
    }),
    approved: (child: string) => ({
      title: "تمت الموافقة على الحساب الخاص",
      body: `وافق وليّ أمر على حساب ${child} الخاص. الدعوة في طريقها إليه.`,
    }),
    refused: () => ({
      title: "رُفض الحساب الخاص",
      body: "رفض وليّ أمر الحساب الخاص بالرياضي، وسُحبت الدعوة.",
    }),
    linked: (child: string) => ({
      title: "الحساب الخاص جاهز",
      body: `أصبح ${child} يدخل بحساب خاص به.`,
    }),
  },
  ru: {
    approve: (child: string) => ({
      title: "Подтвердите личный вход",
      body: `Академия хочет дать ${child} собственный вход. Откройте, чтобы подтвердить или отказать.`,
    }),
    approved: (child: string) => ({
      title: "Личный вход подтверждён",
      body: `Опекун подтвердил личный вход для ${child}. Приглашение отправлено.`,
    }),
    refused: () => ({
      title: "Личный вход отклонён",
      body: "Опекун отказал в личном входе спортсмена. Приглашение отозвано.",
    }),
    linked: (child: string) => ({
      title: "Личный вход готов",
      body: `${child} теперь входит под собственной учётной записью.`,
    }),
  },
};

export async function localesOf(userIds: readonly string[]): Promise<Map<string, Lang>> {
  const out = new Map<string, Lang>();
  if (!userIds.length) return out;
  const { contacts } = await identity
    .contacts({ userIds: [...userIds] })
    .catch(() => ({ contacts: [] }));
  for (const c of contacts)
    out.set(c.userId, c.locale === "ar" ? "ar" : c.locale === "ru" ? "ru" : "en");
  return out;
}

export interface NoticeIntent {
  recipientUserId: string;
  kind: string;
  dedupeKey: string;
  title: string;
  body: string;
  athleteId: string | null;
  data: Record<string, string>;
}

/** In-app notices as the academy itself (best effort: a failure never undoes the change). */
export async function notifyAll(tenantId: string, intents: readonly NoticeIntent[]): Promise<void> {
  if (!intents.length) return;
  try {
    await notifications.emitIntents(
      { intents: intents.map((i) => ({ category: "account", ...i })) },
      { authData: authAs({ tenantID: tenantId, name: "Own login" }) },
    );
  } catch (e) {
    warn("own login notice not delivered", { error: e instanceof Error ? e.name : "error" });
  }
}

// --- shared reads -------------------------------------------------------------------------------------

/** The athlete's guardian links that grant access now (only these approve or hear about it). */
export async function activeGuardianIds(em: EntityManager, athleteId: string): Promise<string[]> {
  const links = await em.find(GuardianLinkRow, {
    athleteId: athleteRef(athleteId),
    status: "active",
  });
  return links.map((l) => l.userId);
}

/** Every guardian of the athlete, whatever the link's status: none of them is the athlete. */
export async function anyGuardianIds(em: EntityManager, athleteId: string): Promise<Set<string>> {
  const links = await em.find(GuardianLinkRow, { athleteId: athleteRef(athleteId) });
  return new Set<string>(links.map((l) => l.userId));
}

/**
 * Refuse anything other than the person themself: a guardian's yes, and an athlete's choice of what
 * a former guardian sees, are their own acts (never a support session, an API key or a job).
 */
export function refuseOnBehalf(a: AuthData): void {
  if (a.actingFor || a.method === "api_key" || a.readOnly === true || a.purpose)
    throw coded.permissionDenied(
      "people_own_login_guardian_own_act",
      "Only the guardian, signed in as themself, can do this",
    );
}

export const refusedForAge = (minAge: number) =>
  coded.failedPrecondition(
    "people_athletes_get_their_own_login",
    `Athletes get their own login from age ${minAge} at this academy`,
  );

/**
 * The athlete's open own-login invites (any not yet accepted, revoked or expired) are withdrawn: one
 * open invite per athlete. Inside the caller's transaction, the athlete row already locked.
 */
export async function withdrawOpenInvites(
  em: EntityManager,
  athleteUuid: string,
  now: Date,
  keep: string | null,
): Promise<void> {
  const open = await em.find(FamilyInviteRow, {
    kind: "athlete_self",
    status: { $in: ["held", "awaiting_approval", "sent"] },
  });
  for (const i of open) {
    if (i.id === keep || !i.athleteIds.includes(athleteUuid)) continue;
    i.status = "revoked";
    i.revokedAt = now;
    i.updatedAt = now;
    await em.nativeDelete(FamilyInviteInboxRow, { inviteId: i.id });
  }
}

// --- the athlete accepts (called from invites.ts acceptFamilyInvite) ------------------------------------

/**
 * Inside the accept's transaction, for an `athlete_self` invite: the invited account (already
 * checked by the caller) proved the athlete's date of birth; link the login. Re-checked here on the
 * academy's day: the age rule, no login yet, the account is not one of the athlete's guardians and
 * no other athlete's login. Accepts the invite and withdraws any other open own-login invite.
 */
export async function acceptOwnLoginInTx(
  em: EntityManager,
  invite: FamilyInviteEntity,
  athletes: readonly Athlete[],
  userId: string,
  check: { minAgeSetting: unknown; today: string },
  now: Date,
): Promise<{ athlete: Athlete; linked: boolean }> {
  const athlete = athletes[0];
  if (!athlete || athletes.length !== 1)
    throw coded.notFound("people_invite_not_found", "invite not found");
  await lockAthletesInOrder(em, [athlete.id]);
  await em.refresh(athlete);
  if (hasLeft(athlete.status))
    throw coded.failedPrecondition(
      "people_own_login_athlete_not_active",
      "Only an athlete who is still with the academy can get their own login",
    );
  const plan = ownLoginInvitePlan({
    dateOfBirth: athlete.dateOfBirth,
    minAgeSetting: check.minAgeSetting,
    today: check.today,
    by: "guardian",
  });
  if (!plan.ok) throw refusedForAge(ownLoginMinAgeOf(check.minAgeSetting));
  // A minor's invite went out only after a guardian's yes; one that did not is never accepted.
  if (plan.needsGuardianApproval && !invite.approvedBy)
    throw coded.notFound("people_invite_not_found", "invite not found");
  if ((await anyGuardianIds(em, athlete.id)).has(userId))
    throw coded.failedPrecondition(
      "people_own_login_not_a_guardian",
      "The athlete's own login needs the athlete's own address, not a guardian's",
    );
  // ACA-2769 b1v (SAFEGUARDING): a person whose access to the academy ended (a removed guardian
  // above all) never comes back as a child's own login: that would reach the child's record and
  // make their membership active again with no staff-confirmed return. Value-free not_found.
  // ACA-2769 cv: a guardian who deleted their account and came back as a NEW account with the same
  // address is held too: the deleted account's hold is carried onto the new one by the invite's
  // address (return-hold-address-key.ts `carryReturnHoldByAddress`, a live keyed match only)
  // before the check, as every guardian write does.
  await carryReturnHoldByAddress(em, invite.tenantId, userId, invite.guardianEmail);
  if (await returnHeldIn(em, userId))
    throw coded.notFound("people_invite_not_found", "invite not found");
  const other = await em.findOne(
    AthleteRow,
    { userId: userRef(userId) },
    { filters: { scope: false } },
  );
  if (other && other.id !== athlete.id)
    throw coded.alreadyExists(
      "people_that_login_belongs_to_another_athlete",
      "that login belongs to another athlete",
    );
  if (athlete.userId && athlete.userId !== userId)
    throw coded.alreadyExists(
      "people_this_athlete_already_has_login",
      "this athlete already has a login",
    );
  const linked = athlete.userId !== userId;
  athlete.userId = userRef(userId);
  athlete.updatedAt = now;
  invite.status = "accepted";
  invite.acceptedAt = now;
  invite.updatedAt = now;
  await withdrawOpenInvites(em, fromPublicId("athlete", athlete.id), now, invite.id);
  await em.flush();
  return { athlete, linked };
}

/**
 * After the accept committed: membership, events, audit and the guardians' notice. `linked` is false
 * when the invite was a guardian's help back into the login the athlete already had (ACA-2776): no
 * link changed, so there is no "linked" audit line and no "own login ready" notice.
 */
export async function afterOwnLoginAccepted(
  a: AuthData,
  tenantId: string,
  invite: FamilyInviteEntity,
  athlete: Athlete,
  idempotencyKey: string,
  linked = true,
): Promise<void> {
  // The athlete's membership: active only once the address is verified (they signed in with it).
  await identity
    .addMembership({ userId: a.userID, tenantId, personas: ["athlete"] })
    .catch((e: unknown) =>
      warn("own login: membership not added", { error: e instanceof Error ? e.name : "error" }),
    );
  await publishAthleteUpdated(tenantId, athlete.id);
  await liveAthlete(tenantId, athlete);
  const bound: AuthData = { ...a, tenantID: tenantId };
  if (linked)
    await recordAudit(bound, tenantId, {
      action: "athlete_login.linked",
      scopePath: athlete.scopePath,
      target: { type: "athlete", id: athlete.id, label: null, athleteId: athlete.id },
      changes: [{ field: "userId", before: null, after: a.userID, class: "internal" }],
      idempotencyKey,
    });
  await recordAudit(bound, tenantId, {
    action: "family_invite.accepted",
    scopePath: athlete.scopePath,
    target: { type: "family_invite", id: invite.id, label: null },
    changes: [{ field: "children", after: 1, class: "internal" }],
    idempotencyKey,
  });
  if (!linked) return;
  const guardians = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    activeGuardianIds(em, athlete.id),
  );
  const locales = await localesOf(guardians);
  await notifyAll(
    tenantId,
    guardians.map((g) => ({
      recipientUserId: g,
      kind: "own_login_linked",
      dedupeKey: `own-login-linked:${athlete.id}:${a.userID}:${g}`,
      ...OWN_LOGIN_NOTICE[locales.get(g) ?? "en"].linked(athlete.firstName),
      athleteId: athlete.id,
      data: { athleteId: athlete.id },
    })),
  );
}

/** Read the accept's checks (before the transaction: no RPC while rows are locked). */
export async function ownLoginAcceptChecks(
  tenantId: string,
  now: Date,
): Promise<{ minAgeSetting: unknown; today: string }> {
  await requireOwnLogin();
  const [minAgeSetting, today] = await Promise.all([
    ownLoginMinAgeSetting(tenantId),
    academyToday(tenantId, now),
  ]);
  return { minAgeSetting, today };
}
