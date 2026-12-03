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
import { fromPublicId, newPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config, identity, notifications, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { requirePermission, tenantCaller } from "../../../../../service-kit/authz";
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
import { recordAudit } from "../../iam/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { publishGrantChangesSoon, stageGrantChange } from "./grant-outbox";
import { bumpVersion } from "../services/grants.service";
import {
  acceptPlan,
  adminOf,
  MOVES_WITH_OWNERSHIP,
  ownersAt,
  ownershipOf,
  type GrantFact,
} from "./ownership-grants";
import { getOrm } from "../../../database/orm";

/*
 * Academy ownership transfer (ACA-2774; the rule is @academorix/domain ownership-transfer.ts, the
 * grant facts ownership-grants.ts).
 *
 *   GET  /iam/ownership                        the open offer the caller may see; may they offer
 *   GET  /iam/ownership/candidates             the admins with a verified address (the owner only)
 *   POST /iam/ownership/transfers              offer it (a direct owner; strong step-up)
 *   POST /iam/ownership/transfers/:id/accept   accept it (the person offered it; strong step-up)
 *   POST /iam/ownership/transfers/:id/decline  decline it (the person offered it)
 *   POST /iam/ownership/transfers/:id/cancel   withdraw it (the owner who offered it)
 *   POST /internal/iam/ownership/release       an organization's transfer: the old owner's direct
 *                                              ownership of this academy goes (tenancy calls it)
 *
 * Threat model (services/platform/iam/README.md "Ownership transfer"): a stolen session or a
 * mailbox alone hands an academy away (refused: a strong step-up on both sides, never the emailed
 * code, never in a support session or with an API key; the owner role's ordinary grant paths ask
 * the same, api.ts); an admin makes themself owner (refused: only an owner gives, edits or removes
 * the owner role, and `settings.ownership.transfer` is never a grant of its own, api.ts); the offerer
 * accepts their own offer, or someone else accepts it (refused: only the person offered it, by the
 * session's own id; anyone else is told not found); a replayed or raced accept (the offer row is
 * locked and must still be pending in the same transaction; one open offer per academy, a unique
 * index); a guest or an unverified address receives ownership (refused: an admin with a verified
 * address, re-read at the moment of accepting); one academy reads or decides another's offer (RLS
 * ENABLE + FORCE on `ownership_transfers`, every read under the caller's tenant).
 *
 * The tenant comes from AuthData, never from the request. Behind the platform flag
 * `identity.ownershipTransfer` (a kill switch: off, or unreadable, and every exposed endpoint answers
 * not_found); on in development and staging, off in production until the console screens have their
 * board and the staging run.
 */

export const OWNERSHIP_TRANSFER_FLAG = "identity.ownershipTransfer";

/** Where the flag is read; a test switches it in its own process by replacing `flag`. */
export const ownershipGate: { flag: () => Promise<boolean> } = {
  flag: async () => {
    try {
      const answer = await config.platformCapabilityFlag({ key: OWNERSHIP_TRANSFER_FLAG });
      return answer.source === "store" && answer.on;
    } catch (e) {
      warn("ownership transfer: flag unreadable; the endpoints stay dark", {
        error: e instanceof Error ? e.name : "error",
      });
      return false;
    }
  },
};

async function requireOwnershipTransfer(): Promise<void> {
  if (!(await ownershipGate.flag())) throw coded.notFound("iam_ownership_unavailable", "not found");
}

/**
 * A person, signed in as themself: never a support session, an API key or a job's AuthData. Also
 * the owner role's ordinary grant paths (api.ts `requireOwnerChangeProof`).
 */
export function refuseNonPerson(a: AuthData): void {
  if (a.actingFor || a.method === "api_key" || a.readOnly === true || a.purpose)
    throw coded.permissionDenied(
      "iam_ownership_person_only",
      "only the person, signed in as themself, can do this",
    );
}

const OFFER_REFUSALS: Record<OwnershipOfferRefusal, () => Error> = {
  not_owner: () =>
    coded.permissionDenied("iam_ownership_not_owner", "only the academy's owner can hand it over"),
  owned_through_organization: () =>
    coded.failedPrecondition(
      "iam_ownership_through_organization",
      "you own this academy through its organization: hand the organization over instead",
    ),
  self: () => coded.invalidArgument("iam_ownership_self", "choose someone other than yourself"),
  not_member: () => coded.notFound("iam_ownership_recipient_not_found", "member not found"),
  already_owner: () =>
    coded.failedPrecondition("iam_ownership_recipient_owner", "they already own this academy"),
  not_admin: () =>
    coded.failedPrecondition(
      "iam_ownership_recipient_not_admin",
      "ownership goes to an admin: make them an admin first",
    ),
  not_verified: () =>
    coded.failedPrecondition(
      "iam_ownership_recipient_unverified",
      "they need to confirm their email address first",
    ),
  pending: () =>
    coded.alreadyExists(
      "iam_ownership_offer_pending",
      "an offer is already open: cancel it before making another",
    ),
};

const DECISION_REFUSALS: Record<OwnershipDecisionRefusal, () => Error> = {
  not_found: () => coded.notFound("iam_ownership_transfer_not_found", "offer not found"),
  not_pending: () =>
    coded.failedPrecondition("iam_ownership_transfer_closed", "this offer was already answered"),
  expired: () =>
    coded.failedPrecondition("iam_ownership_transfer_expired", "this offer has lapsed"),
  offerer_no_longer_owner: () =>
    coded.failedPrecondition(
      "iam_ownership_offerer_not_owner",
      "the person who offered it no longer owns the academy",
    ),
  recipient_no_longer_eligible: () =>
    coded.failedPrecondition(
      "iam_ownership_recipient_ineligible",
      "you need to be an admin with a confirmed email address to accept",
    ),
};

// --- rows -----------------------------------------------------------------------------------------

interface TransferRow {
  id: string;
  from_user_id: string;
  to_user_id: string;
  afterwards: string;
  status: string;
  created_at: Date;
  expires_at: Date;
  decided_at: Date | null;
}

const COLS = `id::text AS id, from_user_id::text AS from_user_id, to_user_id::text AS to_user_id,
  afterwards, status, created_at, expires_at, decided_at`;

interface GrantSqlRow {
  id: string;
  subject_user_id: string;
  role: string | null;
  permission: string | null;
  scope_id: string;
  scope_path: string;
  origin_account_id: string | null;
  starts_at: Date | null;
  expires_at: Date | null;
  revoked_at: Date | null;
}

const GRANT_COLS = `id::text AS id, subject_user_id::text AS subject_user_id, role, permission,
  scope_id::text AS scope_id, scope_path::text AS scope_path,
  origin_account_id::text AS origin_account_id, starts_at, expires_at, revoked_at`;

const userPublic = (uuid: string) => toPublicId("user", uuid);

const factOf = (g: GrantSqlRow): GrantFact => ({
  id: toPublicId("grant", g.id),
  subjectUserId: toPublicId("user", g.subject_user_id),
  role: g.role,
  permission: g.permission,
  scopeId: toPublicId("scope", g.scope_id),
  scopePath: g.scope_path,
  originAccountId: g.origin_account_id ? toPublicId("account", g.origin_account_id) : null,
  startsAt: g.starts_at,
  expiresAt: g.expires_at,
  revokedAt: g.revoked_at,
});

/**
 * Every not-revoked owner and admin grant in the caller's academy, and every not-revoked grant of
 * `userIds` (RLS-bound: the open transaction's tenant only).
 */
async function grantFacts(
  em: EntityManager,
  userIds: readonly string[] = [],
): Promise<GrantFact[]> {
  const ids = userIds.map((u) => fromPublicId("user", u));
  const rows = await em.execute<GrantSqlRow[]>(
    `SELECT ${GRANT_COLS} FROM grants
      WHERE revoked_at IS NULL AND (role IN ('owner', 'admin') OR subject_user_id = ANY(?::uuid[]))`,
    [`{${ids.join(",")}}`],
  );
  return rows.map(factOf);
}

/** Display names, best effort (a person with no directory entry shows as "Member"). */
async function namesOf(userIds: readonly string[]): Promise<Map<string, string>> {
  const { users } = await identity.userDirectory({ userIds: [...new Set(userIds)] });
  return new Map(users.map((u) => [u.userId, u.name.trim() || "Member"]));
}

function wire(
  row: TransferRow,
  names: Map<string, string>,
  viewer: OwnershipViewer,
  now: Date,
): OwnershipTransferWire {
  const from = userPublic(row.from_user_id);
  const to = userPublic(row.to_user_id);
  return {
    id: toPublicId("ownershipTransfer", row.id),
    of: "academy",
    status: ownershipStatusAt({ status: row.status, expiresAt: row.expires_at }, now),
    from: { userId: from, name: names.get(from) ?? "Member" },
    to: { userId: to, name: names.get(to) ?? "Member" },
    afterwards: row.afterwards,
    createdAt: row.created_at.toISOString(),
    expiresAt: row.expires_at.toISOString(),
    decidedAt: row.decided_at ? row.decided_at.toISOString() : null,
    viewer,
  };
}

/** The open (stored pending, not lapsed) offer of the caller's academy, if any. */
async function openOffer(em: EntityManager, now: Date): Promise<TransferRow | null> {
  const rows = await em.execute<TransferRow[]>(
    `SELECT ${COLS} FROM ownership_transfers
      WHERE status = 'pending' AND expires_at > ? ORDER BY created_at DESC LIMIT 1`,
    [now],
  );
  return rows[0] ?? null;
}

/** A person's standing from identity, read outside any transaction. */
async function personFacts(
  tenantId: string,
  userId: string,
): Promise<{ member: boolean; verified: boolean }> {
  if (!tryFromPublicId("user", userId)) return { member: false, verified: false };
  const [{ member }, { users }] = await Promise.all([
    identity.memberCheck({ userId, tenantId }),
    identity.userDirectory({ userIds: [userId] }),
  ]);
  return { member, verified: users[0]?.emailVerified ?? false };
}

/** Tell the other person (in-app + email), best effort, after the change committed. */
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
        of: "academy",
        at: new Date().toISOString(),
      }),
    ],
    "iam",
  );
}

/** The security mail and event on the person's own account (identity's account-change table). */
async function tellAccount(
  userId: string,
  event: "offered" | "handed_over" | "received",
  transferId: string,
  actorUserId: string,
): Promise<void> {
  try {
    await identity.ownershipChange({ userId, event, dedupe: transferId, actorUserId });
  } catch (e) {
    warn("ownership transfer: account change not told", {
      event,
      error: e instanceof Error ? e.name : "error",
    });
  }
}

// --- grant writes (raw SQL in the open transaction; RLS-bound) ------------------------------------

/** Revoke grants by public id; answers the ones this call revoked (not already revoked). */
async function revokeGrants(
  em: EntityManager,
  grantIds: readonly string[],
  byUserId: string,
  now: Date,
): Promise<GrantFact[]> {
  if (grantIds.length === 0) return [];
  const rows = await em.execute<GrantSqlRow[]>(
    `UPDATE grants SET revoked_at = ?, revoked_by = ?, updated_at = ?
      WHERE id = ANY(?::uuid[]) AND revoked_at IS NULL RETURNING ${GRANT_COLS}`,
    [
      now,
      fromPublicId("user", byUserId),
      now,
      `{${grantIds.map((g) => fromPublicId("grant", g)).join(",")}}`,
    ],
  );
  return rows.map(factOf);
}

/** Give a role on the academy root, given here (no organization origin). */
async function giveRootRole(
  em: EntityManager,
  a: AuthData & { tenantID: string },
  root: { id: string; path: string },
  subjectUserId: string,
  role: "owner" | "admin",
  note: string,
  now: Date,
): Promise<GrantFact> {
  const rows = await em.execute<GrantSqlRow[]>(
    `INSERT INTO grants (id, tenant_id, scope_id, scope_path, subject_user_id, role, permission,
       conditions, starts_at, expires_at, note, created_by, created_at, updated_at, revoked_at,
       revoked_by, origin_account_id)
     VALUES (?, ?, ?, ?::ltree, ?, ?, NULL, '{}', NULL, NULL, ?, ?, ?, ?, NULL, NULL, NULL)
     RETURNING ${GRANT_COLS}`,
    [
      fromPublicId("grant", newPublicId("grant")),
      fromPublicId("tenant", a.tenantID),
      fromPublicId("scope", root.id),
      root.path,
      fromPublicId("user", subjectUserId),
      role,
      note,
      fromPublicId("user", a.userID),
      now,
      now,
    ],
  );
  const row = rows[0];
  if (!row) throw coded.failedPrecondition("iam_failed_precondition", "grant not saved");
  return factOf(row);
}

/**
 * Publish and audit the grant changes a transfer made (after the transaction committed). The
 * events were staged in that transaction (iam's outbox, ACA-2929); a failed publish is left to the
 * `iam-grant-outbox-relay` cron.
 */
async function announceGrants(
  a: AuthData & { tenantID: string },
  changes: { given: readonly GrantFact[]; revoked: readonly GrantFact[] },
  transferId: string,
): Promise<void> {
  if (changes.given.length || changes.revoked.length) await publishGrantChangesSoon(a.tenantID);
  for (const g of changes.given) {
    await recordAudit(a, a.tenantID, {
      action: "grant.given",
      scopePath: g.scopePath,
      target: { type: "grant", id: g.id, label: g.role },
      changes: [
        { field: "subjectUserId", after: g.subjectUserId, class: "internal" },
        { field: "role", after: g.role, class: "public" },
        { field: "scopePath", after: g.scopePath, class: "public" },
      ],
      reason: `Ownership transfer ${transferId}`,
      dedupeKey: `grant.given:${g.id}`,
    });
  }
  for (const g of changes.revoked) {
    await recordAudit(a, a.tenantID, {
      action: "grant.revoked",
      scopePath: g.scopePath,
      target: { type: "grant", id: g.id, label: g.role ?? g.permission },
      changes: [
        {
          field: "revokedAt",
          after: g.revokedAt ? g.revokedAt.toISOString() : null,
          class: "public",
        },
      ],
      reason: `Ownership transfer ${transferId}`,
      dedupeKey: `grant.revoked:${g.id}`,
    });
  }
}

// --- reads ----------------------------------------------------------------------------------------

/**
 * `GET /iam/ownership` — the open offer, for the owner who made it, the person offered it and the
 * academy's other owners (null for anyone else), and whether the caller may make an offer now.
 */
export const ownershipView = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/iam/ownership" },
  async (): Promise<OwnershipViewWire> =>
    guard(async () => {
      await requireOwnershipTransfer();
      const a = tenantCaller();
      const root = await tenancy.rootScope();
      const now = new Date();
      const { row, direct, viaOrganization } = await withTenant(await getOrm(), a, async (em) => {
        const mine = ownershipOf(await grantFacts(em), a.userID, root.id, now);
        return { row: await openOffer(em, now), ...mine };
      });
      const owns = direct || viaOrganization;
      const canOffer = direct && !viaOrganization && row === null;
      if (!row) return { transfer: null, canOffer };
      const viewer = ownershipViewer({
        callerIsOfferer: userPublic(row.from_user_id) === a.userID,
        callerIsRecipient: userPublic(row.to_user_id) === a.userID,
        callerOwns: owns,
      });
      if (!viewer) return { transfer: null, canOffer: false };
      const names = await namesOf([userPublic(row.from_user_id), userPublic(row.to_user_id)]);
      return { transfer: wire(row, names, viewer, now), canOffer };
    }),
);

/**
 * `GET /iam/ownership/candidates` — who the caller may offer ownership to: the academy's admins
 * (over the whole academy) with a verified address who are active members, not owners, not
 * themself. A direct owner only; anyone else is refused before anything about a person is read.
 */
export const ownershipCandidates = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/iam/ownership/candidates" },
  async (): Promise<{ candidates: OwnershipCandidateWire[] }> =>
    guard(async () => {
      await requireOwnershipTransfer();
      const a = tenantCaller();
      requirePermission(a, "settings.ownership.transfer", null);
      const root = await tenancy.rootScope();
      const now = new Date();
      const facts = await withTenant(await getOrm(), a, (em) => grantFacts(em));
      const mine = ownershipOf(facts, a.userID, root.id, now);
      if (!mine.direct) throw OFFER_REFUSALS.not_owner();
      if (mine.viaOrganization) throw OFFER_REFUSALS.owned_through_organization();
      const owners = ownersAt(facts, root.id, now);
      const admins = [...new Set(facts.map((g) => g.subjectUserId))].filter(
        (u) => u !== a.userID && !owners.has(u) && adminOf(facts, u, root.id, now),
      );
      if (admins.length === 0) return { candidates: [] };
      const { users } = await identity.userDirectory({ userIds: admins });
      const candidates: OwnershipCandidateWire[] = [];
      for (const u of users) {
        if (!u.emailVerified) continue;
        const { member } = await identity.memberCheck({ userId: u.userId, tenantId: a.tenantID });
        if (member) candidates.push({ userId: u.userId, name: u.name.trim() || "Member" });
      }
      candidates.sort((x, y) => x.name.localeCompare(y.name));
      return { candidates };
    }),
);

// --- offer ----------------------------------------------------------------------------------------

interface OfferRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The admin offered ownership (`usr_…`). */
  toUserId: string;
  /** admin (default): keep admin afterwards; leave: every role held here directly goes. */
  afterwards?: string;
}

/**
 * `POST /iam/ownership/transfers` — offer the academy to an admin. Nothing changes until they
 * accept; the offer lapses after 7 days. A direct owner with a fresh strong second factor; the
 * person is told (in-app + email), the owner gets a security mail on their own account.
 */
export const offerOwnership = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/iam/ownership/transfers" },
  async (req: OfferRequest): Promise<OwnershipTransferWire> =>
    guard(async () => {
      await requireOwnershipTransfer();
      const a = tenantCaller();
      refuseNonPerson(a);
      const afterwards = req.afterwards ?? "admin";
      if (!isOwnershipAfterwards(afterwards))
        throw coded.invalidArgument(
          "iam_ownership_afterwards_invalid",
          "afterwards is admin or leave",
        );
      // Authorise before anything about the person is read: the owner's own right to hand the academy
      // over (anyone else, an admin too, is refused `missing_permission`), then (from the grants
      // themselves) a direct owner.
      requirePermission(a, "settings.ownership.transfer", null);
      const root = await tenancy.rootScope();
      const before = await withTenant(await getOrm(), a, (em) => grantFacts(em));
      const mine = ownershipOf(before, a.userID, root.id, new Date());
      if (!mine.direct && !mine.viaOrganization) throw OFFER_REFUSALS.not_owner();
      if (mine.viaOrganization) throw OFFER_REFUSALS.owned_through_organization();
      // ACA-3565: an ownership transfer asks every time while the policy is on.
      await requireStepUpFor(a, "ownershipTransfer", stepUpReaders(a.tenantID), {
        whenOff: () => requireFreshStrongSecondFactor(a, () => identity.secondFactorEnrolled()),
      });
      const person = await personFacts(a.tenantID, req.toUserId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "offerOwnership",
          key: req.idempotencyKey,
        },
        async () => {
          const row = await withTenant(await getOrm(), a, async (em) => {
            const now = new Date();
            // A lapsed offer is closed for good, so the one-open-offer index frees up.
            await em.execute(
              `UPDATE ownership_transfers SET status = 'expired', decided_at = expires_at
                WHERE status = 'pending' AND expires_at <= ?`,
              [now],
            );
            const facts = await grantFacts(em, [req.toUserId]);
            const me = ownershipOf(facts, a.userID, root.id, now);
            const problem = ownershipOfferProblem({
              callerOwns: me.direct || me.viaOrganization,
              callerOwnsThroughOrganization: me.viaOrganization,
              self: req.toUserId === a.userID,
              recipient: {
                member: person.member,
                verified: person.verified,
                admin: adminOf(facts, req.toUserId, root.id, now),
                owner: ownersAt(facts, root.id, now).has(req.toUserId),
              },
              pendingOffer: (await openOffer(em, now)) !== null,
            });
            if (problem) throw OFFER_REFUSALS[problem]();
            const inserted = await em.execute<TransferRow[]>(
              `INSERT INTO ownership_transfers
                 (id, tenant_id, from_user_id, to_user_id, afterwards, status, created_at, expires_at)
               VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
               RETURNING ${COLS}`,
              [
                fromPublicId("ownershipTransfer", newPublicId("ownershipTransfer")),
                fromPublicId("tenant", a.tenantID),
                fromPublicId("user", a.userID),
                fromPublicId("user", req.toUserId),
                afterwards,
                now,
                ownershipOfferExpiresAt(now),
              ],
            );
            const out = inserted[0];
            if (!out) throw coded.failedPrecondition("iam_failed_precondition", "offer not saved");
            return out;
          });
          const id = toPublicId("ownershipTransfer", row.id);
          await recordAudit(a, a.tenantID, {
            action: "ownership.offered",
            scopePath: root.path,
            target: { type: "ownership_transfer", id, label: "academy" },
            changes: [
              { field: "toUserId", after: req.toUserId, class: "internal" },
              { field: "afterwards", after: afterwards, class: "public" },
              { field: "expiresAt", after: row.expires_at.toISOString(), class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
            dedupeKey: `ownership.offered:${id}`,
          });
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
}

interface Decided {
  row: TransferRow;
  given: GrantFact[];
  revoked: GrantFact[];
}

const offerUuid = (id: string) => tryFromPublicId("ownershipTransfer", id);

/**
 * Authorise before the idempotent helper (C-37: a replay never runs the callback): only a party to
 * the offer passes (the person offered it for accept / decline, the offerer for cancel); anyone
 * else, and an id unknown in this academy, is told not found.
 */
async function requireParty(
  a: AuthData & { tenantID: string },
  id: string,
  action: OwnershipDecision,
): Promise<void> {
  const uuid = offerUuid(id);
  const rows = uuid
    ? await withTenant(await getOrm(), a, (em) =>
        em.execute<TransferRow[]>(`SELECT ${COLS} FROM ownership_transfers WHERE id = ?::uuid`, [
          uuid,
        ]),
      )
    : [];
  const row = rows[0];
  const partyId = row ? (action === "cancel" ? row.from_user_id : row.to_user_id) : null;
  if (!partyId || userPublic(partyId) !== a.userID) throw DECISION_REFUSALS.not_found();
}

/** One decision on an offer, in one transaction with the offer row locked. */
async function decide(
  a: AuthData & { tenantID: string },
  id: string,
  action: OwnershipDecision,
  root: { id: string; path: string },
  person: { member: boolean; verified: boolean },
): Promise<Decided> {
  return withTenant(await getOrm(), a, async (em) => {
    const uuid = offerUuid(id);
    const locked = uuid
      ? await em.execute<TransferRow[]>(
          `SELECT ${COLS} FROM ownership_transfers WHERE id = ?::uuid FOR UPDATE`,
          [uuid],
        )
      : [];
    const row = locked[0];
    if (!row) throw DECISION_REFUSALS.not_found();
    const now = new Date();
    const from = userPublic(row.from_user_id);
    const to = userPublic(row.to_user_id);
    const facts = action === "accept" ? await grantFacts(em, [from, to]) : [];
    const theirs = ownershipOf(facts, from, root.id, now);
    const problem = ownershipDecisionProblem({
      action,
      status: row.status,
      expiresAt: row.expires_at,
      now,
      callerIsOfferer: from === a.userID,
      callerIsRecipient: to === a.userID,
      offererStillOwns: theirs.direct && !theirs.viaOrganization,
      recipientStillEligible:
        person.member &&
        person.verified &&
        adminOf(facts, to, root.id, now) &&
        !ownersAt(facts, root.id, now).has(to),
    });
    if (problem) throw DECISION_REFUSALS[problem]();
    const transferId = toPublicId("ownershipTransfer", row.id);
    const given: GrantFact[] = [];
    const revoked: GrantFact[] = [];
    if (action === "accept") {
      const plan = acceptPlan({
        grants: facts,
        offererId: from,
        rootId: root.id,
        afterwards: row.afterwards === "leave" ? "leave" : "admin",
        now,
      });
      revoked.push(...(await revokeGrants(em, plan.revoke, a.userID, now)));
      const note = `Ownership transfer ${transferId}`;
      given.push(await giveRootRole(em, a, root, to, "owner", note, now));
      if (plan.giveAdmin) given.push(await giveRootRole(em, a, root, from, "admin", note, now));
      // ACA-2929: the events commit with the grants (iam's outbox), published after the commit.
      for (const g of given) await stageGrantChange(em, a.tenantID, "given", g);
      for (const g of revoked) await stageGrantChange(em, a.tenantID, "revoked", g);
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      await bumpVersion(em, tenantUuid, fromPublicId("user", from));
      await bumpVersion(em, tenantUuid, fromPublicId("user", to));
    }
    const status =
      action === "accept" ? "accepted" : action === "decline" ? "declined" : "cancelled";
    const updated = await em.execute<TransferRow[]>(
      `UPDATE ownership_transfers SET status = ?, decided_at = ?
        WHERE id = ?::uuid AND status = 'pending' RETURNING ${COLS}`,
      [status, now, row.id],
    );
    const out = updated[0];
    if (!out) throw DECISION_REFUSALS.not_pending();
    return { row: out, given, revoked };
  });
}

/**
 * `POST /iam/ownership/transfers/:id/accept` — the person offered it accepts, from their own
 * session, with a fresh strong second factor. They must still be an admin with a verified address
 * and an active member, and the person who offered it must still own it directly. In one
 * transaction: their owner grant, the old owner's direct owner grant (and the permissions that move
 * with ownership, so the billing contacts follow) revoked, admin kept or every direct role gone.
 * Both get a security mail on their own account.
 */
export const acceptOwnership = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/iam/ownership/transfers/:id/accept",
  },
  async (req: DecideRequest): Promise<OwnershipTransferWire> =>
    guard(async () => {
      await requireOwnershipTransfer();
      const a = tenantCaller();
      refuseNonPerson(a);
      await requireParty(a, req.id, "accept");
      // ACA-3565: an ownership transfer asks every time while the policy is on.
      await requireStepUpFor(a, "ownershipTransfer", stepUpReaders(a.tenantID), {
        whenOff: () => requireFreshStrongSecondFactor(a, () => identity.secondFactorEnrolled()),
      });
      const root = await tenancy.rootScope();
      const person = await personFacts(a.tenantID, a.userID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `acceptOwnership:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const d = await decide(a, req.id, "accept", root, person);
          const id = toPublicId("ownershipTransfer", d.row.id);
          const from = userPublic(d.row.from_user_id);
          await recordAudit(a, a.tenantID, {
            action: "ownership.accepted",
            scopePath: root.path,
            target: { type: "ownership_transfer", id, label: "academy" },
            changes: [
              { field: "ownerUserId", before: from, after: a.userID, class: "internal" },
              { field: "afterwards", after: d.row.afterwards, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
            dedupeKey: `ownership.accepted:${id}`,
          });
          await announceGrants(a, d, id);
          await tellAccount(from, "handed_over", id, a.userID);
          await tellAccount(a.userID, "received", id, a.userID);
          const names = await namesOf([from, a.userID]);
          return wire(d.row, names, "recipient", new Date());
        },
      );
    }),
);

/** Decline or cancel: the same shape, no step-up (saying no never hands anything over). */
function closeOffer(
  action: "decline" | "cancel",
  req: DecideRequest,
): Promise<OwnershipTransferWire> {
  return guard(async () => {
    await requireOwnershipTransfer();
    const a = tenantCaller();
    refuseNonPerson(a);
    await requireParty(a, req.id, action);
    const root = await tenancy.rootScope();
    return idempotent(
      idempotencyStore,
      {
        tenant: a.tenantID,
        actor: idempotencyActor(a),
        op: `${action}Ownership:${req.id}`,
        key: req.idempotencyKey,
      },
      async () => {
        const d = await decide(a, req.id, action, root, { member: false, verified: false });
        const id = toPublicId("ownershipTransfer", d.row.id);
        await recordAudit(a, a.tenantID, {
          action: action === "decline" ? "ownership.declined" : "ownership.cancelled",
          scopePath: root.path,
          target: { type: "ownership_transfer", id, label: "academy" },
          changes: [{ field: "status", before: "pending", after: d.row.status, class: "public" }],
          idempotencyKey: req.idempotencyKey,
          dedupeKey: `ownership.${action}:${id}`,
        });
        const from = userPublic(d.row.from_user_id);
        const to = userPublic(d.row.to_user_id);
        await tell(
          action === "decline" ? from : to,
          id,
          action === "decline" ? "declined" : "cancelled",
        );
        const names = await namesOf([from, to]);
        return wire(d.row, names, action === "decline" ? "recipient" : "offerer", new Date());
      },
    );
  });
}

/** `POST /iam/ownership/transfers/:id/decline` — the person offered it says no. */
export const declineOwnership = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/iam/ownership/transfers/:id/decline",
  },
  async (req: DecideRequest): Promise<OwnershipTransferWire> => closeOffer("decline", req),
);

/** `POST /iam/ownership/transfers/:id/cancel` — the owner who offered it withdraws it. */
export const cancelOwnership = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/iam/ownership/transfers/:id/cancel",
  },
  async (req: DecideRequest): Promise<OwnershipTransferWire> => closeOffer("cancel", req),
);

// --- an organization's transfer ------------------------------------------------------------------

/**
 * Internal (tenancy org-ownership-transfer.ts): an organization's ownership moved, so the old
 * owner's DIRECT ownership of this academy goes too (a founder's owner grant): their direct owner
 * grants on the root and their direct grants of the permissions that move with ownership are
 * revoked. Their organization role (admin, or none) gives them what they keep, through the
 * organization's own grants. Bound by AuthData tenancy builds for THIS academy (the acting user's
 * id), so RLS stays per academy. Idempotent: a second call revokes nothing.
 */
export const releaseDirectOwnership = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/iam/ownership/release",
    tags: ["writes-as-caller"],
  },
  async (req: { subjectUserId: string; transferId: string }): Promise<{ revoked: number }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("user", req.subjectUserId);
      fromPublicId("ownershipTransfer", req.transferId);
      const root = await tenancy.rootScope();
      const now = new Date();
      const revoked = await withTenant(await getOrm(), a, async (em) => {
        const facts = await grantFacts(em, [req.subjectUserId]);
        const ids = facts
          .filter(
            (g) =>
              g.subjectUserId === req.subjectUserId &&
              g.originAccountId === null &&
              ((g.role === "owner" && g.scopeId === root.id) ||
                (g.permission !== null && MOVES_WITH_OWNERSHIP.includes(g.permission))),
          )
          .map((g) => g.id);
        const out = await revokeGrants(em, ids, a.userID, now);
        // ACA-2929: the events commit with the revocations (iam's outbox), published after it.
        for (const g of out) await stageGrantChange(em, a.tenantID, "revoked", g);
        if (out.length > 0)
          await bumpVersion(
            em,
            fromPublicId("tenant", a.tenantID),
            fromPublicId("user", req.subjectUserId),
          );
        return out;
      });
      await announceGrants(a, { given: [], revoked }, req.transferId);
      return { revoked: revoked.length };
    }),
);
