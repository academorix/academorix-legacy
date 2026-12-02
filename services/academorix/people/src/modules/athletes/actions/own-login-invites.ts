import { isEmail, ownLoginInvitePlan, ownLoginMinAgeOf } from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { identity } from "~encore/clients";

import { can, tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { loadViewer, visibleAthlete, type Caller } from "../services/access.service";
import { recordAudit, recordSystemAudit } from "../../people/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { lockAthletesInOrder, retryOnDeadlock } from "../services/core.service";
import {
  AthleteRow,
  FamilyInviteInboxRow,
  FamilyInviteRow,
  type Athlete,
  type FamilyInviteEntity,
} from "../../../database/entities/entities";
import { holdWhileNotLive } from "../../family_invites/services/held-rule.service";
import {
  DAY,
  deliver,
  hash,
  liveInvite,
  maskEmail,
  newToken,
  TTL_DAYS,
} from "../../family_invites/actions/invites.action";
import {
  activeGuardianIds,
  anyGuardianIds,
  localesOf,
  notifyAll,
  OWN_LOGIN_NOTICE,
  refusedForAge,
  refuseOnBehalf,
  withdrawOpenInvites,
} from "./own-login-accept";
import { getOrm } from "../../../database/orm";
import {
  academyToday,
  athleteRef,
  hasLeft,
  inviteRef,
  ownLoginMinAgeSetting,
  requireOwnLogin,
  tenantRef,
  userRef,
} from "./own-login-gate";

/*
 * An athlete's own login (ACA-2775, legal v2.2 T04 / ACA-2550). Staff who edit athletes, or one of
 * the athlete's guardians, invites the athlete to a login of their own (`athlete_self` invite):
 *
 *   - never under the academy's `minor.ownLogin.minAge` (13 to 18; never under 13); an adult always;
 *   - a minor's invite from staff waits for a guardian's yes (`awaiting_approval`: no email, no
 *     usable token); a guardian who sends it gives that yes by sending it;
 *   - the address is the athlete's own: never an account that is a guardian of this athlete, never
 *     a login already linked to another athlete;
 *   - the accept (invites.ts `acceptFamilyInvite`) asks the date of birth on the record and links the
 *     login (`athletes.user_id`, the `self` relation), a full account of its own (passkey or emailed
 *     code), never shared with a guardian.
 *
 * Threat model (HIGH, children's data): a guardian or staff member points the child's "own" login
 * at an address they control (refused: a guardian's account is never the invitee, and the accept
 * re-checks it); a child under the academy's age is given a login (refused at send, at approval and
 * at accept, on the academy's own day); staff bypass the guardian (a minor's staff invite holds for
 * a guardian's yes, given only by an active guardian of THIS athlete in their own session, never a
 * support session); a stranger approves or accepts by id (not_found unless the session's own links
 * reach the athlete; the accept only for the invited account); a replayed or raced approve/accept
 * (idempotency key; the athlete row is locked and the invite must still be in the expected state
 * in the same transaction); another academy reads or acts on an invite (RLS ENABLE + FORCE on
 * `family_invites`, every read under the caller's tenant). Notices name only the athlete's own first
 * name to that athlete's own guardians, never another child.
 *
 * Behind `identity.athleteOwnLogin` (own-login-gate.ts): off, and every endpoint answers not_found.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

// --- wire -------------------------------------------------------------------------------------------

export interface OwnLoginInviteWire {
  inviteId: string;
  athleteId: string;
  /** awaiting_approval | held | sent */
  status: string;
  /** The invited address, masked (`m•••@example.com`). */
  maskedEmail: string;
  expiresAt: string;
}

export interface OwnLoginApprovalWire {
  inviteId: string;
  athleteId: string;
  /** Your own child's first name (an approval is only ever shown to that child's guardians). */
  athleteFirstName: string;
  maskedEmail: string;
  createdAt: string;
}

// --- staff or a guardian invites the athlete ---------------------------------------------------------

interface InviteRequest extends Idem {
  athleteId: string;
  /** The athlete's own address (never a guardian's). */
  email: string;
}

/**
 * `POST /people/athletes/:athleteId/own-login-invite` — invite the athlete to their own login. Staff
 * with `athletes.edit` at the athlete's scope, or one of the athlete's active guardians. Refused
 * under the academy's minimum age (never under 13) and for an athlete who already has a login. A
 * minor's invite from staff waits for a guardian's yes (the active guardians are asked); a guardian
 * sending it gives that yes. Idempotent per Idempotency-Key.
 */
export const inviteAthleteOwnLogin = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/people/athletes/:athleteId/own-login-invite",
  },
  async (req: InviteRequest): Promise<OwnLoginInviteWire> =>
    guard(async () => {
      await requireOwnLogin();
      const a = tenantCaller();
      const email = String(req.email ?? "")
        .trim()
        .toLowerCase();
      if (!isEmail(email))
        throw coded.invalidArgument("people_enter_valid_email", "Enter a valid email address");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `inviteAthleteOwnLogin:${req.athleteId}`,
          key: req.idempotencyKey,
        },
        () => sendOwnLoginInvite(a, req.athleteId, email, req.idempotencyKey),
      );
    }),
);

async function sendOwnLoginInvite(
  a: Caller,
  athleteId: string,
  email: string,
  idempotencyKey: string,
): Promise<OwnLoginInviteWire> {
  const orm = await getOrm();
  const now = new Date();
  // Read before the transaction: no RPC while the athlete row is locked.
  const [minAgeSetting, today, held] = await Promise.all([
    ownLoginMinAgeSetting(a.tenantID),
    academyToday(a.tenantID, now),
    holdWhileNotLive(a.tenantID),
  ]);
  const first = await withTenant(orm, a, async (em) => {
    const v = await loadViewer(em, a);
    const { athlete, kind } = await visibleAthlete(em, v, athleteId);
    const by = inviterOf(a, athlete, kind);
    // Refused before any account is found or made for the address.
    sendablePlan(athlete, by, minAgeSetting, today);
    return { athlete, by };
  });
  // The athlete's account: found or made for the address (unverified until they sign in with it).
  const { userId } = await identity.createUser({
    email,
    name: `${first.athlete.firstName} ${first.athlete.lastName}`.trim(),
    password: null,
    givenName: first.athlete.firstName,
    familyName: first.athlete.lastName,
    verified: false,
    sendVerification: false,
  });
  const made = await retryOnDeadlock(() =>
    withTenant(orm, a, async (em) => {
      await lockAthletesInOrder(em, [first.athlete.id]);
      const athlete = await em.findOne(
        AthleteRow,
        { id: first.athlete.id },
        { filters: { scope: false } },
      );
      if (!athlete) throw coded.notFound("people_athlete_not_found", "athlete not found");
      const plan = sendablePlan(athlete, first.by, minAgeSetting, today);
      // Never a guardian's account, never a login another athlete already has.
      if ((await anyGuardianIds(em, athlete.id)).has(userId) || userId === a.userID)
        throw coded.failedPrecondition(
          "people_own_login_not_a_guardian",
          "The athlete's own login needs the athlete's own address, not a guardian's",
        );
      if (await em.findOne(AthleteRow, { userId: userRef(userId) }, { filters: { scope: false } }))
        throw coded.alreadyExists(
          "people_that_login_belongs_to_another_athlete",
          "that login belongs to another athlete",
        );
      const uuid = fromPublicId("athlete", athlete.id);
      await withdrawOpenInvites(em, uuid, now, null);
      const status = plan.status === "sent" && held ? "held" : plan.status;
      const token = newToken(a.tenantID);
      const invite = em.create(FamilyInviteRow, {
        id: newPublicId("familyInvite"),
        tenantId: tenantRef(a.tenantID),
        kind: "athlete_self",
        athleteIds: [uuid],
        guardianUserId: userRef(userId),
        guardianEmail: email,
        channel: "email",
        tokenHash: hash(token),
        expiresAt: new Date(now.getTime() + TTL_DAYS * DAY),
        status,
        resendCount: 0,
        resendDay: null,
        paperReason: null,
        createdBy: userRef(a.userID),
        createdAt: now,
        updatedAt: now,
        acceptedAt: null,
        revokedAt: null,
        approvedBy: first.by === "guardian" ? userRef(a.userID) : null,
        approvedAt: first.by === "guardian" ? now : null,
      });
      em.create(FamilyInviteInboxRow, {
        inviteId: invite.id,
        tenantId: tenantRef(a.tenantID),
        userId: userRef(userId),
      });
      await em.flush();
      const ask = status === "awaiting_approval" ? await activeGuardianIds(em, athlete.id) : [];
      return { invite, token, athlete, ask };
    }),
  );
  if (made.invite.status === "sent") await deliver(a.tenantID, made.invite, made.token);
  await recordAudit(a, a.tenantID, {
    action: "athlete_login.invited",
    scopePath: made.athlete.scopePath,
    target: { type: "family_invite", id: made.invite.id, label: null, athleteId },
    changes: [
      { field: "status", after: made.invite.status, class: "public" },
      { field: "invitedBy", after: first.by, class: "public" },
    ],
    idempotencyKey,
  });
  if (made.ask.length) {
    const locales = await localesOf(made.ask);
    await notifyAll(
      a.tenantID,
      made.ask.map((g) => ({
        recipientUserId: g,
        kind: "own_login_approval",
        dedupeKey: `own-login-approval:${made.invite.id}:${g}`,
        ...OWN_LOGIN_NOTICE[locales.get(g) ?? "en"].approve(made.athlete.firstName),
        athleteId,
        data: { inviteId: made.invite.id, athleteId },
      })),
    );
  }
  await liveInvite(a.tenantID, made.athlete.scopePath, made.invite.id);
  return wireOf(made.invite, athleteId);
}

/** Staff who edit athletes here, or an active guardian of this athlete; anyone else is refused. */
function inviterOf(a: Caller, athlete: Athlete, kind: string): "staff" | "guardian" {
  if (kind === "staff" && can(a, "athletes.edit", athlete.scopePath)) return "staff";
  if (kind === "guardian") return "guardian";
  throw coded.permissionDenied(
    "people_own_login_not_allowed",
    "Only the academy's staff or the athlete's guardians can invite an athlete to their own login",
  );
}

/**
 * The refusals that need no address: an athlete who has left, one who already has a login, or one
 * under the academy's age on its own day. Checked before the account is found or made, and again
 * with the athlete row locked.
 */
function sendablePlan(
  athlete: Athlete,
  by: "staff" | "guardian",
  minAgeSetting: unknown,
  today: string,
) {
  if (hasLeft(athlete.status))
    throw coded.failedPrecondition(
      "people_own_login_athlete_not_active",
      "Only an athlete who is still with the academy can get their own login",
    );
  if (athlete.userId)
    throw coded.alreadyExists(
      "people_this_athlete_already_has_login",
      "this athlete already has a login",
    );
  const plan = ownLoginInvitePlan({ dateOfBirth: athlete.dateOfBirth, minAgeSetting, today, by });
  if (!plan.ok) throw refusedForAge(ownLoginMinAgeOf(minAgeSetting));
  return plan;
}

function wireOf(i: FamilyInviteEntity, athleteId: string): OwnLoginInviteWire {
  return {
    inviteId: i.id,
    athleteId,
    status: i.status,
    maskedEmail: maskEmail(i.guardianEmail),
    expiresAt: i.expiresAt.toISOString(),
  };
}

// --- a guardian approves or refuses -------------------------------------------------------------------

/**
 * `GET /people/own-login-approvals` — the own-login invites waiting for the caller's yes: only for
 * children the caller is an active guardian of, here. Names only their own child.
 */
export const ownLoginApprovals = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/own-login-approvals" },
  async (): Promise<{ approvals: OwnLoginApprovalWire[] }> =>
    guard(async () => {
      await requireOwnLogin();
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const v = await loadViewer(em, a);
        if (!v.childIds.size) return { approvals: [] };
        const mine = new Set([...v.childIds].map((id) => fromPublicId("athlete", id)));
        const rows = await em.find(
          FamilyInviteRow,
          { kind: "athlete_self", status: "awaiting_approval", expiresAt: { $gt: new Date() } },
          { orderBy: { createdAt: "asc" } },
        );
        const waiting = rows.filter((i) => i.athleteIds.some((u) => mine.has(u)));
        const ids = [...new Set(waiting.flatMap((i) => i.athleteIds))]
          .filter((u) => mine.has(u))
          .map((u) => toPublicId("athlete", u));
        const kids = ids.length
          ? await em.find(AthleteRow, { id: { $in: ids } }, { filters: { scope: false } })
          : [];
        const names = new Map<string, string>(kids.map((k) => [k.id, k.firstName]));
        return {
          approvals: waiting.flatMap((i) =>
            i.athleteIds
              .filter((u) => mine.has(u))
              .slice(0, 1)
              .map((u) => {
                const athleteId: string = toPublicId("athlete", u);
                return {
                  inviteId: i.id,
                  athleteId,
                  athleteFirstName: names.get(athleteId) ?? "",
                  maskedEmail: maskEmail(i.guardianEmail),
                  createdAt: i.createdAt.toISOString(),
                };
              }),
          ),
        };
      });
    }),
);

interface DecideRequest extends Idem {
  id: string;
}

/** The awaiting invite, when the caller is an active guardian of its athlete; else not_found. */
async function awaitingFor(em: EntityManager, a: Caller, id: string) {
  try {
    fromPublicId("familyInvite", id);
  } catch {
    throw coded.notFound("people_invite_not_found", "invite not found");
  }
  const inv = await em.findOne(FamilyInviteRow, { id: inviteRef(id), kind: "athlete_self" });
  const athleteUuid = inv?.athleteIds[0];
  if (!inv || athleteUuid === undefined)
    throw coded.notFound("people_invite_not_found", "invite not found");
  const athleteId: string = toPublicId("athlete", athleteUuid);
  const v = await loadViewer(em, a);
  if (!v.childIds.has(athleteId))
    throw coded.notFound("people_invite_not_found", "invite not found");
  return { inv, athleteId };
}

/**
 * `PUT /people/own-login-invites/:id/approve` — an active guardian of the athlete says yes to the
 * academy's own-login invite for their child. The guardian themself, in their own session (never a
 * support session or an API key). The age is checked again on the academy's day; the invite gets a
 * fresh token and seven days and goes out (held while the academy is not live). Idempotent.
 */
export const approveOwnLogin = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/own-login-invites/:id/approve",
  },
  async (req: DecideRequest): Promise<OwnLoginInviteWire> =>
    guard(async () => {
      await requireOwnLogin();
      const a = tenantCaller();
      refuseOnBehalf(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `approveOwnLogin:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const [minAgeSetting, today, held] = await Promise.all([
            ownLoginMinAgeSetting(a.tenantID),
            academyToday(a.tenantID, now),
            holdWhileNotLive(a.tenantID),
          ]);
          const orm = await getOrm();
          const r = await retryOnDeadlock(() =>
            withTenant(orm, a, async (em) => {
              const { inv, athleteId } = await awaitingFor(em, a, req.id);
              await lockAthletesInOrder(em, [athleteId]);
              await em.refresh(inv);
              if (inv.status !== "awaiting_approval" || inv.expiresAt <= now)
                throw coded.notFound("people_invite_not_found", "invite not found");
              const athlete = await em.findOne(
                AthleteRow,
                { id: athleteRef(athleteId) },
                { filters: { scope: false } },
              );
              if (!athlete) throw coded.notFound("people_invite_not_found", "invite not found");
              if (athlete.userId)
                throw coded.alreadyExists(
                  "people_this_athlete_already_has_login",
                  "this athlete already has a login",
                );
              const plan = ownLoginInvitePlan({
                dateOfBirth: athlete.dateOfBirth,
                minAgeSetting,
                today,
                by: "guardian",
              });
              if (!plan.ok) throw refusedForAge(ownLoginMinAgeOf(minAgeSetting));
              const token = newToken(a.tenantID);
              inv.tokenHash = hash(token);
              inv.status = held ? "held" : "sent";
              inv.approvedBy = userRef(a.userID);
              inv.approvedAt = now;
              inv.expiresAt = new Date(now.getTime() + TTL_DAYS * DAY);
              inv.updatedAt = now;
              await em.flush();
              return { inv, token, athlete };
            }),
          );
          if (r.inv.status === "sent") await deliver(a.tenantID, r.inv, r.token);
          await recordAudit(a, a.tenantID, {
            action: "athlete_login.approved",
            scopePath: r.athlete.scopePath,
            target: { type: "family_invite", id: r.inv.id, label: null, athleteId: r.athlete.id },
            changes: [
              {
                field: "status",
                before: "awaiting_approval",
                after: r.inv.status,
                class: "public",
              },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          const staff = r.inv.createdBy ?? null;
          if (staff && staff !== a.userID) {
            const locale = (await localesOf([staff])).get(staff) ?? "en";
            await notifyAll(a.tenantID, [
              {
                recipientUserId: staff,
                kind: "own_login_approved",
                dedupeKey: `own-login-approved:${r.inv.id}`,
                ...OWN_LOGIN_NOTICE[locale].approved(r.athlete.firstName),
                athleteId: r.athlete.id,
                data: { inviteId: r.inv.id, athleteId: r.athlete.id },
              },
            ]);
          }
          await liveInvite(a.tenantID, r.athlete.scopePath, r.inv.id);
          return wireOf(r.inv, r.athlete.id);
        },
      );
    }),
);

/**
 * `PUT /people/own-login-invites/:id/refuse` — an active guardian of the athlete says no. The invite
 * is withdrawn and the staff member who sent it is told (no reason text: a code-free notice).
 * The guardian themself only. Idempotent.
 */
export const refuseOwnLogin = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/own-login-invites/:id/refuse",
  },
  async (req: DecideRequest): Promise<{ refused: boolean }> =>
    guard(async () => {
      await requireOwnLogin();
      const a = tenantCaller();
      refuseOnBehalf(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `refuseOwnLogin:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const orm = await getOrm();
          const r = await retryOnDeadlock(() =>
            withTenant(orm, a, async (em) => {
              const { inv, athleteId } = await awaitingFor(em, a, req.id);
              await lockAthletesInOrder(em, [athleteId]);
              await em.refresh(inv);
              if (inv.status !== "awaiting_approval")
                throw coded.notFound("people_invite_not_found", "invite not found");
              inv.status = "revoked";
              inv.revokedAt = now;
              inv.updatedAt = now;
              await em.nativeDelete(FamilyInviteInboxRow, { inviteId: inv.id });
              await em.flush();
              const athlete = await em.findOne(
                AthleteRow,
                { id: athleteRef(athleteId) },
                { filters: { scope: false } },
              );
              return { inv, athleteId, scopePath: athlete?.scopePath ?? "" };
            }),
          );
          await recordAudit(a, a.tenantID, {
            action: "athlete_login.refused",
            scopePath: r.scopePath,
            target: { type: "family_invite", id: r.inv.id, label: null, athleteId: r.athleteId },
            changes: [
              { field: "status", before: "awaiting_approval", after: "revoked", class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          const staff = r.inv.createdBy ?? null;
          if (staff) {
            const locale = (await localesOf([staff])).get(staff) ?? "en";
            await notifyAll(a.tenantID, [
              {
                recipientUserId: staff,
                kind: "own_login_refused",
                dedupeKey: `own-login-refused:${r.inv.id}`,
                ...OWN_LOGIN_NOTICE[locale].refused(),
                athleteId: null,
                data: { inviteId: r.inv.id },
              },
            ]);
          }
          await liveInvite(a.tenantID, r.scopePath, r.inv.id);
          return { refused: true };
        },
      );
    }),
);

/**
 * The handover's system path: an own-login invite still waiting for a guardian's yes when the
 * athlete turns 18 needs no yes any more, and goes out (held while the academy is not live).
 */
export async function releaseAwaitingAtEighteen(
  tenantId: string,
  athleteId: string,
  scopePath: string,
): Promise<void> {
  const orm = await getOrm();
  const now = new Date();
  const held = await holdWhileNotLive(tenantId);
  const out = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const uuid = fromPublicId("athlete", athleteId);
    const rows = await em.find(FamilyInviteRow, {
      kind: "athlete_self",
      status: "awaiting_approval",
    });
    const mine = rows.filter((i) => i.athleteIds.includes(uuid));
    const sent: { invite: FamilyInviteEntity; token: string }[] = [];
    for (const inv of mine) {
      const token = newToken(tenantId);
      inv.tokenHash = hash(token);
      inv.status = held ? "held" : "sent";
      inv.expiresAt = new Date(now.getTime() + TTL_DAYS * DAY);
      inv.updatedAt = now;
      sent.push({ invite: inv, token });
    }
    await em.flush();
    return sent;
  });
  for (const s of out) {
    if (s.invite.status === "sent") await deliver(tenantId, s.invite, s.token);
    await recordSystemAudit(tenantId, "Own login", {
      action: "athlete_login.approved",
      scopePath,
      target: { type: "family_invite", id: s.invite.id, label: null, athleteId },
      changes: [
        { field: "status", before: "awaiting_approval", after: s.invite.status, class: "public" },
      ],
      reason: "adult",
      dedupeKey: `own-login-adult:${s.invite.id}`,
    });
  }
}
