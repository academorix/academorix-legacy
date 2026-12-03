import {
  isOwnershipAfterwards,
  ownershipDecisionProblem,
  ownershipOfferExpiresAt,
  ownershipOfferProblem,
  ownershipStatusAt,
  ownershipTransferIntent,
  ownershipViewer,
  type OwnershipDecision,
  type OwnershipDecisionRefusal,
  type OwnershipOfferRefusal,
  type OwnershipViewer,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, tryFromPublicId, withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config, iam, identity, notifications } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { caller } from "../../../../../service-kit/authz";
import type {
  OwnershipCandidateWire,
  OwnershipTransferWire,
  OwnershipViewWire,
} from "../../../../../service-kit/contracts/ownership";
import { coded, guard } from "../../../../../service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../service-kit/idempotency";
import { sendIntents } from "../../../../../service-kit/notify-intents";
import { requireFreshStrongSecondFactor } from "../../../../../service-kit/step-up";
import { requireStepUpFor } from "../../../../../service-kit/step-up-policy";
import { stepUpReaders } from "../services/step-up-readers.service";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  actingIn,
  applyMemberAccess,
  organizationAcademyIds,
  rootPathOf,
} from "../../org/services/org-access.service";
import { getOrm } from "../../../database/orm";

/*
 * Organization ownership transfer (ACA-2774; the rule is @academorix/domain ownership-transfer.ts).
 * The same offer, accept, decline and cancel as an academy's (iam ownership-transfer.ts), for an
 * organization above academies. The organization's "always one owner" rule already holds
 * (memberChangeProblem); the owner role is never given by an add or a change any more, only by an
 * accepted transfer.
 *
 *   GET  /organizations/:id/ownership                                 the open offer the caller may see
 *   GET  /organizations/:id/ownership/candidates                      its admins with a verified address
 *   POST /organizations/:id/ownership/transfers                       offer it (an owner; strong step-up)
 *   POST /organizations/:id/ownership/transfers/:transferId/accept    the admin offered it accepts
 *   POST /organizations/:id/ownership/transfers/:transferId/decline   the admin offered it says no
 *   POST /organizations/:id/ownership/transfers/:transferId/cancel    the owner who offered it withdraws it
 *   POST /internal/tenancy/sole-organization-owner                    identity's account deletion check
 *
 * Accepting makes the admin an owner (every academy, through the organization's grants), the old
 * owner an admin of every academy (or they leave the organization), and ends the old owner's DIRECT
 * ownership of the organization's academies (a founder's owner grant; iam releaseDirectOwnership),
 * so the handover is whole and the billing contacts move with it.
 *
 * `organization_ownership_transfers` is global by design like `account_members`: the boundary is
 * code. An organization the caller doesn't belong to answers not_found (no existence leak); a
 * decision is the caller's own by their session's user id. Behind `identity.ownershipTransfer`
 * (off, or unreadable: not_found).
 */

export const OWNERSHIP_TRANSFER_FLAG = "identity.ownershipTransfer";

/** Where the flag is read; a test switches it in its own process by replacing `flag`. */
export const orgOwnershipGate: { flag: () => Promise<boolean> } = {
  flag: async () => {
    try {
      const answer = await config.platformCapabilityFlag({ key: OWNERSHIP_TRANSFER_FLAG });
      return answer.source === "store" && answer.on;
    } catch (e) {
      warn("organization ownership transfer: flag unreadable; the endpoints stay dark", {
        error: e instanceof Error ? e.name : "error",
      });
      return false;
    }
  },
};

async function requireOwnershipTransfer(): Promise<void> {
  if (!(await orgOwnershipGate.flag()))
    throw coded.notFound("tenancy_ownership_unavailable", "not found");
}

function refuseNonPerson(a: AuthData): void {
  if (a.actingFor || a.method === "api_key" || a.readOnly === true || a.purpose)
    throw coded.permissionDenied(
      "tenancy_ownership_person_only",
      "only the person, signed in as themself, can do this",
    );
}

const NOT_FOUND = "organization not found";

const OFFER_REFUSALS: Record<OwnershipOfferRefusal, () => Error> = {
  not_owner: () =>
    coded.permissionDenied(
      "tenancy_ownership_not_owner",
      "only an owner of the organization can hand it over",
    ),
  // An organization's ownership never comes from another organization.
  owned_through_organization: () =>
    coded.permissionDenied(
      "tenancy_ownership_not_owner",
      "only an owner of the organization can hand it over",
    ),
  self: () => coded.invalidArgument("tenancy_ownership_self", "choose someone other than yourself"),
  not_member: () => coded.notFound("tenancy_ownership_recipient_not_found", "member not found"),
  already_owner: () =>
    coded.failedPrecondition(
      "tenancy_ownership_recipient_owner",
      "they already own this organization",
    ),
  not_admin: () =>
    coded.failedPrecondition(
      "tenancy_ownership_recipient_not_admin",
      "ownership goes to an admin of the organization: make them an admin first",
    ),
  not_verified: () =>
    coded.failedPrecondition(
      "tenancy_ownership_recipient_unverified",
      "they need to confirm their email address first",
    ),
  pending: () =>
    coded.alreadyExists(
      "tenancy_ownership_offer_pending",
      "an offer is already open: cancel it before making another",
    ),
};

const DECISION_REFUSALS: Record<OwnershipDecisionRefusal, () => Error> = {
  not_found: () => coded.notFound("tenancy_ownership_transfer_not_found", "offer not found"),
  not_pending: () =>
    coded.failedPrecondition(
      "tenancy_ownership_transfer_closed",
      "this offer was already answered",
    ),
  expired: () =>
    coded.failedPrecondition("tenancy_ownership_transfer_expired", "this offer has lapsed"),
  offerer_no_longer_owner: () =>
    coded.failedPrecondition(
      "tenancy_ownership_offerer_not_owner",
      "the person who offered it no longer owns the organization",
    ),
  recipient_no_longer_eligible: () =>
    coded.failedPrecondition(
      "tenancy_ownership_recipient_ineligible",
      "you need to be an admin of the organization with a confirmed email address to accept",
    ),
};

interface TransferRow {
  id: string;
  account_id: string;
  from_user_id: string;
  to_user_id: string;
  afterwards: string;
  status: string;
  created_at: Date;
  expires_at: Date;
  decided_at: Date | null;
}

const COLS = `id::text AS id, account_id::text AS account_id, from_user_id, to_user_id, afterwards,
  status, created_at, expires_at, decided_at`;

interface MemberRow {
  user_id: string;
  role: string;
}

/** The organization's row id, or null for a malformed id (an unknown organization). */
const accountUuid = (id: string) => tryFromPublicId("account", id);

/** Every member of the organization (ids and roles). */
async function membersOf(em: EntityManager, accountUuidValue: string): Promise<MemberRow[]> {
  return em.execute<MemberRow[]>(
    `SELECT user_id, role FROM account_members WHERE account_id = ?::uuid`,
    [accountUuidValue],
  );
}

/** The caller's role in the organization, or not_found when they aren't a member (no leak). */
async function callerRole(a: AuthData, accountId: string): Promise<string> {
  const uuid = accountUuid(accountId);
  if (!uuid) throw coded.notFound("tenancy_not_found", NOT_FOUND);
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<MemberRow[]>(
      `SELECT user_id, role FROM account_members WHERE account_id = ?::uuid AND user_id = ?`,
      [uuid, a.userID],
    ),
  );
  const me = rows[0];
  if (!me) throw coded.notFound("tenancy_not_found", NOT_FOUND);
  return me.role;
}

async function namesOf(userIds: readonly string[]): Promise<Map<string, string>> {
  const { users } = await identity.userDirectory({ userIds: [...new Set(userIds)] });
  return new Map(users.map((u) => [u.userId, u.name.trim() || "Member"]));
}

async function verifiedOf(userId: string): Promise<boolean> {
  if (!tryFromPublicId("user", userId)) return false;
  const { users } = await identity.userDirectory({ userIds: [userId] });
  return users[0]?.emailVerified ?? false;
}

function wire(
  row: TransferRow,
  names: Map<string, string>,
  viewer: OwnershipViewer,
  now: Date,
): OwnershipTransferWire {
  return {
    id: toPublicId("ownershipTransfer", row.id),
    of: "organization",
    status: ownershipStatusAt({ status: row.status, expiresAt: row.expires_at }, now),
    from: { userId: row.from_user_id, name: names.get(row.from_user_id) ?? "Member" },
    to: { userId: row.to_user_id, name: names.get(row.to_user_id) ?? "Member" },
    afterwards: row.afterwards,
    createdAt: row.created_at.toISOString(),
    expiresAt: row.expires_at.toISOString(),
    decidedAt: row.decided_at ? row.decided_at.toISOString() : null,
    viewer,
  };
}

async function openOffer(
  em: EntityManager,
  accountUuidValue: string,
  now: Date,
): Promise<TransferRow | null> {
  const rows = await em.execute<TransferRow[]>(
    `SELECT ${COLS} FROM organization_ownership_transfers
      WHERE account_id = ?::uuid AND status = 'pending' AND expires_at > ?
      ORDER BY created_at DESC LIMIT 1`,
    [accountUuidValue, now],
  );
  return rows[0] ?? null;
}

async function tell(
  recipientUserId: string,
  transferId: string,
  stage: "offered" | "declined" | "cancelled",
): Promise<void> {
  await sendIntents(
    (r, o) => notifications.emitIntents(r, o),
    [
      ownershipTransferIntent({
        recipientUserId,
        transferId,
        stage,
        of: "organization",
        at: new Date().toISOString(),
      }),
    ],
    "tenancy",
  );
}

async function tellAccount(
  userId: string,
  event: "offered" | "handed_over" | "received",
  transferId: string,
  actorUserId: string,
): Promise<void> {
  try {
    await identity.ownershipChange({ userId, event, dedupe: transferId, actorUserId });
  } catch (e) {
    warn("organization ownership transfer: account change not told", {
      event,
      error: e instanceof Error ? e.name : "error",
    });
  }
}

/**
 * One audit line in every academy of the organization (the organization has no log of its own; its
 * academies are where an owner looks). Best effort: a failed line is logged, never fails the act.
 */
async function auditAcademies(
  a: AuthData,
  accountId: string,
  action: "ownership.offered" | "ownership.accepted" | "ownership.declined" | "ownership.cancelled",
  transferId: string,
  changes: {
    field: string;
    before?: string | null;
    after: string | null;
    class: "public" | "internal";
  }[],
): Promise<void> {
  for (const tenantId of await organizationAcademyIds(accountId)) {
    try {
      await recordAudit(actingIn(a, tenantId), tenantId, {
        action,
        scopePath: await rootPathOf(tenantId),
        target: { type: "ownership_transfer", id: transferId, label: "organization" },
        changes,
        dedupeKey: `${action}:${transferId}:${tenantId}`,
      });
    } catch (e) {
      warn("organization ownership transfer: audit line not written", {
        action,
        error: e instanceof Error ? e.name : "error",
      });
    }
  }
}

// --- reads ----------------------------------------------------------------------------------------

/**
 * `GET /organizations/:id/ownership` — the open offer, for the owner who made it, the admin offered
 * it and the organization's other owners (null for any other member), and whether the caller may
 * make an offer now (an owner, with none open).
 */
export const organizationOwnershipView = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/organizations/:id/ownership",
  },
  async ({ id }: { id: string }): Promise<OwnershipViewWire> =>
    guard(async () => {
      await requireOwnershipTransfer();
      const a = caller();
      const role = await callerRole(a, id);
      const uuid = accountUuid(id);
      if (!uuid) throw coded.notFound("tenancy_not_found", NOT_FOUND);
      const now = new Date();
      const row = await withGlobal(await getOrm(), (em) => openOffer(em, uuid, now));
      const owns = role === "owner";
      if (!row) return { transfer: null, canOffer: owns };
      const viewer = ownershipViewer({
        callerIsOfferer: row.from_user_id === a.userID,
        callerIsRecipient: row.to_user_id === a.userID,
        callerOwns: owns,
      });
      if (!viewer) return { transfer: null, canOffer: false };
      const names = await namesOf([row.from_user_id, row.to_user_id]);
      return { transfer: wire(row, names, viewer, now), canOffer: false };
    }),
);

/**
 * `GET /organizations/:id/ownership/candidates` — the organization's admins with a verified
 * address. An owner only; anyone else is refused before anything about a person is read.
 */
export const organizationOwnershipCandidates = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/organizations/:id/ownership/candidates",
  },
  async ({ id }: { id: string }): Promise<{ candidates: OwnershipCandidateWire[] }> =>
    guard(async () => {
      await requireOwnershipTransfer();
      const a = caller();
      if ((await callerRole(a, id)) !== "owner") throw OFFER_REFUSALS.not_owner();
      const uuid = accountUuid(id);
      if (!uuid) throw coded.notFound("tenancy_not_found", NOT_FOUND);
      const admins = (await withGlobal(await getOrm(), (em) => membersOf(em, uuid)))
        .filter((m) => m.role === "admin" && m.user_id !== a.userID)
        .map((m) => m.user_id);
      if (admins.length === 0) return { candidates: [] };
      const { users } = await identity.userDirectory({ userIds: admins });
      const candidates = users
        .filter((u) => u.emailVerified)
        .map((u) => ({ userId: u.userId, name: u.name.trim() || "Member" }))
        .sort((x, y) => x.name.localeCompare(y.name));
      return { candidates };
    }),
);

// --- offer ----------------------------------------------------------------------------------------

interface OfferRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  /** The organization admin offered ownership (`usr_…`). */
  toUserId: string;
  /** admin (default): stay an admin afterwards; leave: leave the organization. */
  afterwards?: string;
}

/**
 * `POST /organizations/:id/ownership/transfers` — offer the organization to one of its admins.
 * Nothing changes until they accept; the offer lapses after 7 days. An owner with a fresh strong
 * second factor; the admin is told, the owner gets a security mail on their own account.
 */
export const offerOrganizationOwnership = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/organizations/:id/ownership/transfers",
  },
  async (req: OfferRequest): Promise<OwnershipTransferWire> =>
    guard(async () => {
      await requireOwnershipTransfer();
      const a = caller();
      refuseNonPerson(a);
      const afterwards = req.afterwards ?? "admin";
      if (!isOwnershipAfterwards(afterwards))
        throw coded.invalidArgument(
          "tenancy_ownership_afterwards_invalid",
          "afterwards is admin or leave",
        );
      // Authorise before anything about the person is read: an owner of this organization.
      if ((await callerRole(a, req.id)) !== "owner") throw OFFER_REFUSALS.not_owner();
      const uuid = accountUuid(req.id);
      if (!uuid) throw coded.notFound("tenancy_not_found", NOT_FOUND);
      // ACA-3565: an ownership transfer asks every time while the policy is on.
      await requireStepUpFor(a, "ownershipTransfer", stepUpReaders(a.tenantID ?? null), {
        whenOff: () => requireFreshStrongSecondFactor(a, () => identity.secondFactorEnrolled()),
      });
      const verified = await verifiedOf(req.toUserId);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `offerOrganizationOwnership:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const row = await withGlobal(await getOrm(), async (em) => {
            const now = new Date();
            await em.execute(
              `UPDATE organization_ownership_transfers SET status = 'expired', decided_at = expires_at
                WHERE account_id = ?::uuid AND status = 'pending' AND expires_at <= ?`,
              [uuid, now],
            );
            const members = await membersOf(em, uuid);
            const me = members.find((m) => m.user_id === a.userID);
            const them = members.find((m) => m.user_id === req.toUserId);
            const problem = ownershipOfferProblem({
              callerOwns: me?.role === "owner",
              callerOwnsThroughOrganization: false,
              self: req.toUserId === a.userID,
              recipient: {
                member: them !== undefined,
                verified,
                admin: them?.role === "admin",
                owner: them?.role === "owner",
              },
              pendingOffer: (await openOffer(em, uuid, now)) !== null,
            });
            if (problem) throw OFFER_REFUSALS[problem]();
            const inserted = await em.execute<TransferRow[]>(
              `INSERT INTO organization_ownership_transfers
                 (id, account_id, from_user_id, to_user_id, afterwards, status, created_at, expires_at)
               VALUES (?, ?::uuid, ?, ?, ?, 'pending', ?, ?)
               RETURNING ${COLS}`,
              [
                fromPublicId("ownershipTransfer", newPublicId("ownershipTransfer")),
                uuid,
                a.userID,
                req.toUserId,
                afterwards,
                now,
                ownershipOfferExpiresAt(now),
              ],
            );
            const out = inserted[0];
            if (!out)
              throw coded.failedPrecondition("tenancy_failed_precondition", "offer not saved");
            return out;
          });
          const id = toPublicId("ownershipTransfer", row.id);
          await auditAcademies(a, req.id, "ownership.offered", id, [
            { field: "toUserId", after: req.toUserId, class: "internal" },
            { field: "afterwards", after: afterwards, class: "public" },
          ]);
          await tell(req.toUserId, id, "offered");
          await tellAccount(a.userID, "offered", id, a.userID);
          const names = await namesOf([a.userID, req.toUserId]);
          return wire(row, names, "offerer", new Date());
        },
      );
    }),
);

// --- decisions ------------------------------------------------------------------------------------

interface DecideRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  transferId: string;
}

/**
 * Authorise before the idempotent helper: a member of the organization, and a party to this offer
 * (the admin offered it for accept / decline, the offerer for cancel); anyone else not found.
 */
async function requireParty(a: AuthData, req: DecideRequest, action: OwnershipDecision) {
  await callerRole(a, req.id);
  const uuid = accountUuid(req.id);
  const offer = tryFromPublicId("ownershipTransfer", req.transferId);
  const rows =
    uuid && offer
      ? await withGlobal(await getOrm(), (em) =>
          em.execute<TransferRow[]>(
            `SELECT ${COLS} FROM organization_ownership_transfers
              WHERE id = ?::uuid AND account_id = ?::uuid`,
            [offer, uuid],
          ),
        )
      : [];
  const row = rows[0];
  const party = row ? (action === "cancel" ? row.from_user_id : row.to_user_id) : null;
  if (party !== a.userID) throw DECISION_REFUSALS.not_found();
}

/** One decision, in one transaction with the offer and both memberships locked. */
async function decide(
  a: AuthData,
  req: DecideRequest,
  action: OwnershipDecision,
  verified: boolean,
): Promise<TransferRow> {
  const uuid = accountUuid(req.id);
  const offer = tryFromPublicId("ownershipTransfer", req.transferId);
  if (!uuid || !offer) throw DECISION_REFUSALS.not_found();
  return withGlobal(await getOrm(), async (em) => {
    const locked = await em.execute<TransferRow[]>(
      `SELECT ${COLS} FROM organization_ownership_transfers
        WHERE id = ?::uuid AND account_id = ?::uuid FOR UPDATE`,
      [offer, uuid],
    );
    const row = locked[0];
    if (!row) throw DECISION_REFUSALS.not_found();
    const members = await em.execute<MemberRow[]>(
      `SELECT user_id, role FROM account_members
        WHERE account_id = ?::uuid AND user_id IN (?, ?) FOR UPDATE`,
      [uuid, row.from_user_id, row.to_user_id],
    );
    const roleOf = (u: string) => members.find((m) => m.user_id === u)?.role ?? null;
    const now = new Date();
    const problem = ownershipDecisionProblem({
      action,
      status: row.status,
      expiresAt: row.expires_at,
      now,
      callerIsOfferer: row.from_user_id === a.userID,
      callerIsRecipient: row.to_user_id === a.userID,
      offererStillOwns: roleOf(row.from_user_id) === "owner",
      recipientStillEligible: roleOf(row.to_user_id) === "admin" && verified,
    });
    if (problem) throw DECISION_REFUSALS[problem]();
    if (action === "accept") {
      await em.execute(
        `UPDATE account_members SET role = 'owner', academy_ids = NULL, updated_at = ?
          WHERE account_id = ?::uuid AND user_id = ?`,
        [now, uuid, row.to_user_id],
      );
      if (row.afterwards === "leave")
        await em.execute(`DELETE FROM account_members WHERE account_id = ?::uuid AND user_id = ?`, [
          uuid,
          row.from_user_id,
        ]);
      else
        await em.execute(
          `UPDATE account_members SET role = 'admin', academy_ids = NULL, updated_at = ?
            WHERE account_id = ?::uuid AND user_id = ?`,
          [now, uuid, row.from_user_id],
        );
    }
    const status =
      action === "accept" ? "accepted" : action === "decline" ? "declined" : "cancelled";
    const updated = await em.execute<TransferRow[]>(
      `UPDATE organization_ownership_transfers SET status = ?, decided_at = ?
        WHERE id = ?::uuid AND status = 'pending' RETURNING ${COLS}`,
      [status, now, offer],
    );
    const out = updated[0];
    if (!out) throw DECISION_REFUSALS.not_pending();
    return out;
  });
}

/**
 * `POST /organizations/:id/ownership/transfers/:transferId/accept` — the admin offered it accepts,
 * from their own session, with a fresh strong second factor. In one transaction they become an
 * owner and the old owner an admin (or they leave); then every academy of the organization follows
 * (the organization's grants, and the old owner's direct ownership released), and both are told.
 */
export const acceptOrganizationOwnership = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/organizations/:id/ownership/transfers/:transferId/accept",
  },
  async (req: DecideRequest): Promise<OwnershipTransferWire> =>
    guard(async () => {
      await requireOwnershipTransfer();
      const a = caller();
      refuseNonPerson(a);
      await requireParty(a, req, "accept");
      // ACA-3565: an ownership transfer asks every time while the policy is on.
      await requireStepUpFor(a, "ownershipTransfer", stepUpReaders(a.tenantID ?? null), {
        whenOff: () => requireFreshStrongSecondFactor(a, () => identity.secondFactorEnrolled()),
      });
      const verified = await verifiedOf(a.userID);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `acceptOrganizationOwnership:${req.transferId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const row = await decide(a, req, "accept", verified);
          const id = toPublicId("ownershipTransfer", row.id);
          await applyMemberAccess(a, req.id, row.to_user_id, { role: "owner", academyIds: null });
          await applyMemberAccess(
            a,
            req.id,
            row.from_user_id,
            row.afterwards === "leave" ? null : { role: "admin", academyIds: null },
          );
          for (const tenantId of await organizationAcademyIds(req.id))
            await iam.releaseDirectOwnership(
              { subjectUserId: row.from_user_id, transferId: id },
              { authData: actingIn(a, tenantId) },
            );
          await auditAcademies(a, req.id, "ownership.accepted", id, [
            { field: "ownerUserId", before: row.from_user_id, after: a.userID, class: "internal" },
            { field: "afterwards", after: row.afterwards, class: "public" },
          ]);
          await tellAccount(row.from_user_id, "handed_over", id, a.userID);
          await tellAccount(a.userID, "received", id, a.userID);
          const names = await namesOf([row.from_user_id, a.userID]);
          return wire(row, names, "recipient", new Date());
        },
      );
    }),
);

function closeOffer(
  action: "decline" | "cancel",
  req: DecideRequest,
): Promise<OwnershipTransferWire> {
  return guard(async () => {
    await requireOwnershipTransfer();
    const a = caller();
    refuseNonPerson(a);
    await requireParty(a, req, action);
    return idempotent(
      idempotencyStore,
      {
        tenant: null,
        actor: idempotencyActor(a),
        op: `${action}OrganizationOwnership:${req.transferId}`,
        key: req.idempotencyKey,
      },
      async () => {
        const row = await decide(a, req, action, false);
        const id = toPublicId("ownershipTransfer", row.id);
        await auditAcademies(
          a,
          req.id,
          action === "decline" ? "ownership.declined" : "ownership.cancelled",
          id,
          [{ field: "status", before: "pending", after: row.status, class: "public" }],
        );
        await tell(
          action === "decline" ? row.from_user_id : row.to_user_id,
          id,
          action === "decline" ? "declined" : "cancelled",
        );
        const names = await namesOf([row.from_user_id, row.to_user_id]);
        return wire(row, names, action === "decline" ? "recipient" : "offerer", new Date());
      },
    );
  });
}

/** `POST /organizations/:id/ownership/transfers/:transferId/decline` — the admin says no. */
export const declineOrganizationOwnership = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/organizations/:id/ownership/transfers/:transferId/decline",
  },
  async (req: DecideRequest): Promise<OwnershipTransferWire> => closeOffer("decline", req),
);

/** `POST /organizations/:id/ownership/transfers/:transferId/cancel` — the owner withdraws it. */
export const cancelOrganizationOwnership = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/organizations/:id/ownership/transfers/:transferId/cancel",
  },
  async (req: DecideRequest): Promise<OwnershipTransferWire> => closeOffer("cancel", req),
);

// --- account deletion ------------------------------------------------------------------------------

/**
 * Internal (identity account-deletion.ts): how many organizations `userId` is the ONLY owner of.
 * An account that is the sole owner of one can't be deleted until ownership is handed over.
 */
export const soleOrganizationOwner = api(
  { expose: false, method: "POST", path: "/internal/tenancy/sole-organization-owner" },
  async (req: { userId: string }): Promise<{ organizations: number }> =>
    guard(async () => {
      if (!tryFromPublicId("user", req.userId)) return { organizations: 0 };
      const rows = await withGlobal(await getOrm(), (em) =>
        em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM account_members mine
            WHERE mine.user_id = ? AND mine.role = 'owner'
              AND NOT EXISTS (
                SELECT 1 FROM account_members other
                 WHERE other.account_id = mine.account_id AND other.role = 'owner'
                   AND other.user_id <> mine.user_id)`,
          [req.userId],
        ),
      );
      return { organizations: rows[0]?.n ?? 0 };
    }),
);
