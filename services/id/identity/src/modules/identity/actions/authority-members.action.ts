import { createHash, randomBytes } from "node:crypto";

import {
  AUTHORITY_ROLE_LABELS,
  emailDomainAllowed,
  isAuthorityRole,
  parseAuthorityReach,
  type AuthorityReach,
  type AuthorityRole,
} from "@academorix/domain";
import { fromPublicId, toPublicId, tryFromPublicId, uuidv7 } from "@academorix/db";
import { authorityKeysGained } from "@academorix/iam";
import { renderEmail } from "@academorix/emails";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { notifications, tenancy } from "~encore/clients";

import type { AuthorityPrincipal } from "#lib/auth-data";
import { authorityCaller, caller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";

import { hit, hitIp, type RateLimitRule } from "#lib/rate-limit";
import { idempotencyStore, signupAttempts } from "../../../infra/cache";
import { db } from "../../../infra/database";
import { authorityFacts } from "../services/authority-principal-store.service";
import {
  recordSecurityEvent,
  recordSecurityEventIn,
} from "../../security/services/security-events-store.service";
import { authPage } from "../services/mailer.service";
import { callerName } from "./caller-names";

/*
 * Oversight officials (sign-in by realm, step c; cbc6fc6270:docs/plans/signin-by-realm-2026-11-16.md).
 *
 * An authority is a realm, not a tenant. Its officials are `authority_members` rows (global by
 * design, code-enforced): the authHandler turns a session bound to an authority host into an
 * authority principal from this table (auth.ts), and the realm-host allow-list lets only members
 * mint a code for that host (custom-host-sign-in.ts).
 *
 *   GET    /identity/authority/me                 the calling official's principal  [authority]
 *   GET    /authority/members                     the authority's officials (admins) [authority]
 *   POST   /authority/invitations                 invite an official (admins)        [authority]
 *   PATCH  /authority/members/:userId             role, admin, reach, status         [authority]
 *   DELETE /authority/members/:userId             remove an official                 [authority]
 *   POST   /public/authority/invitations/lookup   what an invitation is for (public; token in the body)
 *   GET    /public/authority/invitations/:token   LEGACY path form of the lookup (deploy window)
 *   POST   /authority/invitations/accept          join with the signed-in account   [personal]
 *   internal inviteAuthorityAdmin                 Ops invites the first administrator
 *
 * An authority always keeps an active administrator. Removing an official cancels, in the same
 * transaction, every pending invitation they sent or that is addressed to them (ACA-4044). Tokens and addresses are stored as SHA-256;
 * the token travels once, in the emailed link, in its FRAGMENT (ACA-2952 u5), and every read of it
 * takes it in a body, never a path or a query.
 */

const INVITE_LIMIT_IP = {
  bucket: "authority-invite-ip",
  max: 60,
  windowMs: 3_600_000,
} as const satisfies RateLimitRule;

const INVITES_PER_AUTHORITY = {
  bucket: "authority-invites",
  max: 100,
  windowMs: 3_600_000,
} as const satisfies RateLimitRule;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const normEmail = (e: string) => e.trim().toLowerCase();
const DAY = 86_400_000;

interface MemberRow {
  authority_id: string;
  user_id: string;
  role: AuthorityRole;
  is_admin: boolean;
  all_reach: boolean;
  office_ids: string[];
  area_ids: string[];
  sports: string[] | null;
  status: "active" | "suspended";
}

export {
  authorityFacts,
  authorityPrincipalOf,
} from "../services/authority-principal-store.service";

/** `GET /identity/authority/me` — the calling official's authority, role and reach. */
export const authorityMe = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/identity/authority/me",
    tags: ["authority"],
  },
  async (): Promise<{ principal: AuthorityPrincipal }> =>
    guard(async () => ({ principal: authorityCaller().authority })),
);

/* ------------------------------------------------------------------------ administrators */

function adminCaller() {
  const a = authorityCaller();
  if (!a.authority.admin)
    throw coded.permissionDenied(
      "identity_authority_admin_only",
      "only the authority's administrators can do that",
    );
  return a;
}

export interface AuthorityMemberWire {
  userId: string;
  name: string;
  role: string;
  admin: boolean;
  allReach: boolean;
  officeIds: string[];
  areaIds: string[];
  sports: string[] | null;
  status: string;
  source: string;
}

/** `GET /authority/members` — the authority's officials (administrators only). */
export const authorityMembers = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/authority/members",
    tags: ["authority"],
  },
  async (): Promise<{ members: AuthorityMemberWire[] }> =>
    guard(async () => {
      const a = adminCaller();
      const uuid = fromPublicId("authority", a.authority.authorityID);
      const rows = await db.rawQueryAll<MemberRow & { source: string; name: string | null }>(
        `SELECT m.authority_id, m.user_id, m.role, m.is_admin, m.all_reach, m.office_ids, m.area_ids,
                m.sports, m.status, m.source, u.name
           FROM authority_members m
           LEFT JOIN "user" u ON u.id = substring(m.user_id from 5)
          WHERE m.authority_id = $1 ORDER BY u.name NULLS LAST`,
        uuid,
      );
      return {
        members: rows.map((r) => ({
          userId: r.user_id,
          name: r.name ?? "",
          role: r.role,
          admin: r.is_admin,
          allReach: r.all_reach,
          officeIds: r.office_ids,
          areaIds: r.area_ids,
          sports: r.sports,
          status: r.status,
          source: r.source,
        })),
      };
    }),
);

type Tx = Awaited<ReturnType<typeof db.begin>>;

/**
 * Inside `tx`: lock the authority's active administrators (FOR UPDATE, so two administrators
 * demoting each other at once are serialised) and answer whether a change would leave none.
 */
async function wouldLeaveNoAdmin(
  tx: Tx,
  authorityUuid: string,
  exceptUserId: string,
): Promise<boolean> {
  const rows = await tx.queryAll<{ user_id: string }>`
    SELECT user_id FROM authority_members
    WHERE authority_id = ${authorityUuid} AND is_admin AND status = 'active'
    FOR UPDATE`;
  return rows.filter((r) => r.user_id !== exceptUserId).length === 0;
}

/** Run `fn` in a transaction (commit on success, roll back on any error). */
async function inTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = await db.begin();
  try {
    const out = await fn(tx);
    await tx.commit();
    return out;
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}

interface ChangeMemberRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  userId: string;
  role?: string;
  admin?: boolean;
  reach?: AuthorityReach;
  status?: "active" | "suspended";
}

/** `PATCH /authority/members/:userId` — role, administrator, reach or status (admins). */
export const changeAuthorityMember = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PATCH",
    path: "/authority/members/:userId",
    tags: ["authority"],
  },
  async (req: ChangeMemberRequest): Promise<{ member: AuthorityMemberWire }> =>
    guard(async () => {
      const a = adminCaller();
      const uuid = fromPublicId("authority", a.authority.authorityID);
      if (req.role !== undefined && !isAuthorityRole(req.role))
        throw coded.invalidArgument("identity_authority_role_invalid", "unknown role");
      const reach = req.reach === undefined ? undefined : parseAuthorityReach(req.reach);
      if (reach === null)
        throw coded.invalidArgument(
          "identity_authority_reach_invalid",
          "choose all of the jurisdiction, or offices or areas",
        );
      if (req.status !== undefined && req.status !== "active" && req.status !== "suspended")
        throw coded.invalidArgument("identity_authority_status_invalid", "active or suspended");
      // Rank-bounded (ACA-878): an administrator never raises their own role to one carrying an
      // authority-only key (oversight.answers.settings, oversight.answers.permit) they do not already hold.
      if (
        req.role !== undefined &&
        req.userId === a.userID &&
        authorityKeysGained(a.authority.role, req.role).length > 0
      )
        throw coded.permissionDenied(
          "identity_authority_no_self_elevation",
          "another administrator has to give you this role",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.authority.authorityID,
          actor: idempotencyActor(a),
          op: "changeAuthorityMember",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. adminCaller() authorises above; the not-found is the member row's
          // existence.
          const losesAdmin = req.admin === false || req.status === "suspended";
          const row = await inTx(async (tx) => {
            if (losesAdmin && (await wouldLeaveNoAdmin(tx, uuid, req.userId)))
              throw coded.failedPrecondition(
                "identity_authority_needs_admin",
                "the authority needs another active administrator first",
              );
            return tx.queryRow<MemberRow & { source: string }>`
              UPDATE authority_members SET
                role = coalesce(${req.role ?? null}, role),
                is_admin = coalesce(${req.admin ?? null}, is_admin),
                all_reach = coalesce(${reach?.allReach ?? null}, all_reach),
                office_ids = coalesce(${reach ? reach.officeIds : null}::text[], office_ids),
                area_ids = coalesce(${reach ? reach.areaIds : null}::text[], area_ids),
                sports = CASE WHEN ${reach !== undefined} THEN ${reach?.sports ?? null}::text[] ELSE sports END,
                status = coalesce(${req.status ?? null}, status),
                status_by = CASE WHEN ${req.status ?? null}::text IS NULL THEN status_by ELSE 'admin' END,
                updated_at = now()
              WHERE authority_id = ${uuid} AND user_id = ${req.userId}
              RETURNING authority_id, user_id, role, is_admin, all_reach, office_ids, area_ids, sports, status, source`;
          });
          if (!row) throw coded.notFound("identity_authority_member_not_found", "not found");
          await recordSecurityEvent({
            action: "authority.member.changed",
            actorId: a.userID,
            subjectId: req.userId,
            realm: { kind: "authority", id: a.authority.authorityID },
            details: { role: row.role, admin: row.is_admin, status: row.status },
          });
          return {
            member: {
              userId: row.user_id,
              name: "",
              role: row.role,
              admin: row.is_admin,
              allReach: row.all_reach,
              officeIds: row.office_ids,
              areaIds: row.area_ids,
              sports: row.sports,
              status: row.status,
              source: row.source,
            },
          };
        },
      );
    }),
);

/**
 * ACA-4044: inside the removal's transaction, cancel every pending invitation of the authority that
 * the removed official SENT (to anyone, their own address included) or that is ADDRESSED to their
 * account's address. Without this, a removed administrator could rejoin with an invitation they sent
 * themselves earlier, and an old invitation to them could undo the removal. Re-inviting them then
 * needs a current administrator (rank-bounded, ACA-878).
 *
 * Each cancellation is a security event with the invitation's id and the reason word only (never an
 * address or a role); answers how many were cancelled. A cancelled row stays for the record.
 */
async function cancelPendingInvitationsOf(
  tx: Tx,
  who: {
    authorityUuid: string;
    authorityId: string;
    userId: string;
    userUuid: string | null;
    actorId: string;
  },
): Promise<number> {
  // invited_by holds the public id as the inviter's AuthData carried it; match the canonical
  // spelling too (public ids decode without regard to case).
  const senders = [who.userId];
  if (who.userUuid) senders.push(toPublicId("user", who.userUuid));
  const user = who.userUuid
    ? await tx.queryRow<{ email: string | null }>`
        SELECT email FROM "user" WHERE id = ${who.userUuid}`
    : null;
  const emailHash = user?.email ? sha(normEmail(user.email)) : null;
  const rows = await tx.queryAll<{ id: string }>`
    UPDATE authority_invitations
       SET cancelled_at = now(), cancelled_reason = 'member_removed'
     WHERE authority_id = ${who.authorityUuid}
       AND used_at IS NULL AND cancelled_at IS NULL
       AND (invited_by = ANY(${senders}::text[])
            OR (${emailHash}::text IS NOT NULL AND email_hash = ${emailHash}::text))
     RETURNING id`;
  for (const r of rows)
    await recordSecurityEventIn(tx, {
      action: "authority.invitation.cancelled",
      actorId: who.actorId,
      subjectId: who.userId,
      realm: { kind: "authority", id: who.authorityId },
      details: {
        invitationId: toPublicId("authorityInvitation", r.id),
        reason: "member_removed",
      },
    });
  return rows.length;
}

/**
 * `DELETE /authority/members/:userId` — remove an official (admins); their sessions there end and
 * every pending invitation they sent or that is addressed to them is cancelled (ACA-4044).
 */
export const removeAuthorityMember = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/authority/members/:userId",
    tags: ["authority"],
  },
  async (req: { userId: string }): Promise<{ removed: boolean }> =>
    guard(async () => {
      const a = adminCaller();
      const uuid = fromPublicId("authority", a.authority.authorityID);
      const userUuid = tryFromPublicId("user", req.userId);
      const cancelled = await inTx(async (tx) => {
        if (await wouldLeaveNoAdmin(tx, uuid, req.userId))
          throw coded.failedPrecondition(
            "identity_authority_needs_admin",
            "the authority needs another active administrator first",
          );
        const gone = await tx.queryRow<{ user_id: string }>`
          DELETE FROM authority_members WHERE authority_id = ${uuid} AND user_id = ${req.userId}
          RETURNING user_id`;
        // Thrown inside the transaction: nothing is cancelled for a person who is not a member here
        // (another authority's official answers not_found, as an unknown one does).
        if (!gone) throw coded.notFound("identity_authority_member_not_found", "not found");
        return cancelPendingInvitationsOf(tx, {
          authorityUuid: uuid,
          authorityId: a.authority.authorityID,
          userId: req.userId,
          userUuid,
          actorId: a.userID,
        });
      });
      if (userUuid)
        await db.exec`
          DELETE FROM "session"
          WHERE "userId" = ${userUuid} AND "realmKind" = 'authority'
            AND "realmId" = ${a.authority.authorityID}`;
      await recordSecurityEvent({
        action: "authority.member.removed",
        actorId: a.userID,
        subjectId: req.userId,
        realm: { kind: "authority", id: a.authority.authorityID },
        details: { invitationsCancelled: cancelled },
      });
      return { removed: true };
    }),
);

/* ------------------------------------------------------------------------- invitations */

interface InviteInput {
  email: string;
  role: string;
  admin?: boolean;
  reach: AuthorityReach;
}

export interface InvitationCreated {
  id: string;
  emailDomain: string;
  expiresAt: string;
}

/** Create an invitation and mail its link; the token never leaves except in the email. */
export async function createAuthorityInvitation(
  authorityId: string,
  input: InviteInput,
  invitedBy: { userId: string; name: string },
): Promise<InvitationCreated & { token: string }> {
  const uuid = tryFromPublicId("authority", authorityId);
  if (!uuid) throw coded.notFound("identity_authority_not_found", "not found");
  const email = normEmail(input.email ?? "");
  const at = email.lastIndexOf("@");
  if (at < 1 || at === email.length - 1 || email.length > 254 || /\s/.test(email))
    throw coded.invalidArgument("identity_authority_email_invalid", "enter an email address");
  if (!isAuthorityRole(input.role))
    throw coded.invalidArgument("identity_authority_role_invalid", "unknown role");
  const reach = parseAuthorityReach(input.reach);
  if (!reach)
    throw coded.invalidArgument(
      "identity_authority_reach_invalid",
      "choose all of the jurisdiction, or offices or areas",
    );
  const facts = await authorityFacts(authorityId);
  if (facts?.status !== "active") throw coded.notFound("identity_authority_not_found", "not found");
  // At most 100 invitations an hour per authority (Academorix's sender is not a mass mailer).
  await hit(signupAttempts, INVITES_PER_AUTHORITY, authorityId);
  const { policy } = await tenancy.realmPolicy({ kind: "authority", id: authorityId });
  if (!emailDomainAllowed(policy, email))
    throw coded.failedPrecondition(
      "identity_authority_email_domain_refused",
      "the authority invites addresses of its own domains only",
    );
  const token = randomBytes(32).toString("base64url");
  const id = uuidv7();
  const expiresAt = new Date(Date.now() + policy.invitations.expiresDays * DAY);
  await db.exec`
    INSERT INTO authority_invitations (id, authority_id, token_hash, email_hash, email_domain, role,
      is_admin, all_reach, office_ids, area_ids, sports, invited_by, expires_at)
    VALUES (${id}, ${uuid}, ${sha(token)}, ${sha(email)}, ${email.slice(at + 1)}, ${input.role},
      ${input.admin === true}, ${reach.allReach}, ${reach.officeIds}::text[], ${reach.areaIds}::text[],
      ${reach.sports}::text[], ${invitedBy.userId}, ${expiresAt})`;
  try {
    const mail = await renderEmail("staff-invite", {
      academy: { name: facts.name, logoUrl: facts.logoUrl },
      inviterName: invitedBy.name,
      inviteeFirstName: "",
      role: "admin",
      roleName: AUTHORITY_ROLE_LABELS[input.role as AuthorityRole],
      // ACA-2952 u5: the token in the fragment, never the path or the query.
      acceptUrl: authPage(`/authority-invite#${new URLSearchParams({ token }).toString()}`),
      expiresInDays: policy.invitations.expiresDays,
    });
    const r = await notifications.sendTransactionalEmail({
      to: email,
      ...mail,
      idempotencyKey: `authority-invite-${id}`,
    });
    if (r.status !== "sent") warn("authority invitation email not sent", { status: r.status });
    await recordSecurityEvent({
      action: "authority.member.invited",
      actorId: invitedBy.userId,
      realm: { kind: "authority", id: authorityId },
      details: { role: input.role, admin: input.admin === true },
    });
  } catch (e) {
    warn("authority invitation email failed", {
      error: e instanceof Error ? e.constructor.name : "error",
    });
  }
  return {
    id: toPublicId("authorityInvitation", id),
    emailDomain: email.slice(at + 1),
    expiresAt: expiresAt.toISOString(),
    token,
  };
}

/** `POST /authority/invitations` — invite an official (administrators only). */
export const inviteAuthorityMember = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/authority/invitations",
    tags: ["authority"],
  },
  async (
    req: InviteInput & { idempotencyKey: Header<"Idempotency-Key"> },
  ): Promise<InvitationCreated> =>
    guard(async () => {
      const a = adminCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.authority.authorityID,
          actor: idempotencyActor(a),
          op: "inviteAuthorityMember",
          key: req.idempotencyKey,
        },
        async () => {
          const { token: _t, ...out } = await createAuthorityInvitation(
            a.authority.authorityID,
            req,
            {
              userId: a.userID,
              name: await callerName(a),
            },
          );
          return out;
        },
      );
    }),
);

/**
 * Ops invites an authority's first administrator (internal: the support service checks the
 * roster, capability, step-up and reason first, as for every operator write).
 */
export const inviteAuthorityAdmin = api(
  { expose: false, method: "POST", path: "/internal/identity/authority-admin-invitations" },
  async (req: {
    operatorId: string;
    operatorName: string;
    authorityId: string;
    email: string;
    role: string;
  }): Promise<InvitationCreated> =>
    guard(async () => {
      if (!tryFromPublicId("user", req.operatorId ?? ""))
        throw coded.invalidArgument("identity_operator_required", "the operator is required");
      const { token: _t, ...out } = await createAuthorityInvitation(
        req.authorityId,
        {
          email: req.email,
          role: req.role,
          admin: true,
          reach: { allReach: true, officeIds: [], areaIds: [], sports: null },
        },
        { userId: req.operatorId, name: req.operatorName },
      );
      return out;
    }),
);

export interface InvitationLookupWire {
  state: "open" | "expired" | "used" | "unknown";
  authority: { shortName: string; name: string } | null;
  role: string | null;
  emailDomain: string | null;
  expiresAt: string | null;
}

const UNKNOWN: InvitationLookupWire = {
  state: "unknown",
  authority: null,
  role: null,
  emailDomain: null,
  expiresAt: null,
};

/** What an invitation is for, by its token; a token nobody made is `unknown` (never a 404). */
async function invitationLookupOf(token: string): Promise<InvitationLookupWire> {
  await hitIp(signupAttempts, INVITE_LIMIT_IP);
  const row = await db.queryRow<{
    authority_id: string;
    role: string;
    email_domain: string;
    expires_at: Date;
    used_at: Date | null;
    cancelled_at: Date | null;
  }>`
    SELECT authority_id, role, email_domain, expires_at, used_at, cancelled_at
    FROM authority_invitations WHERE token_hash = ${sha(token ?? "")}`;
  // ACA-4044: an invitation cancelled with its sender's or invitee's removal says nothing more.
  if (!row || row.cancelled_at) return UNKNOWN;
  const facts = await authorityFacts(toPublicId("authority", row.authority_id));
  if (facts?.status !== "active") return UNKNOWN;
  const authority = { shortName: facts.shortName, name: facts.name };
  if (row.used_at) return { ...UNKNOWN, state: "used", authority };
  if (row.expires_at.getTime() <= Date.now())
    return { ...UNKNOWN, state: "expired", authority, expiresAt: row.expires_at.toISOString() };
  return {
    state: "open",
    authority,
    role: row.role,
    emailDomain: row.email_domain,
    expiresAt: row.expires_at.toISOString(),
  };
}

/**
 * `POST /public/authority/invitations/lookup` — what an invitation is for (the token is the secret).
 * The token travels in the BODY, never the path (ACA-2952 u5: an API path lands in request logs and
 * traces). A read: it changes nothing but the per-network limit.
 */
export const authorityInvitation = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/public/authority/invitations/lookup",
    sensitive: true,
  },
  async (req: { token: string }): Promise<InvitationLookupWire> =>
    guard(() => invitationLookupOf(req.token)),
);

/**
 * `GET /public/authority/invitations/:token` — LEGACY (ACA-2952 u5, trace leak f2). The Oversight web
 * app is deployed with this release, so the row answers ONLY `unknown` (never the authority, the
 * role or the domain) until it is deleted after 2026-12-15 (lib/legacy-window.ts
 * `authorityInvitation`, policy `tokenPaths.legacy`). The path it is called on is recorded by
 * Encore: its trace sampling is 0% for the window (apps/academorix/docs/src/internal/runbooks/trace-leak-legacy-rows.md).
 */
export const authorityInvitationByPath = api(
  {
    expose: true,
    auth: false,
    method: "GET",
    path: "/public/authority/invitations/:token",
    sensitive: true,
  },
  async (_req: { token: string }): Promise<InvitationLookupWire> => UNKNOWN,
);

/**
 * `POST /authority/invitations/accept` — join the authority with the signed-in account. The
 * account's verified email must be the invited one; the invitation works once. The person then
 * signs in on the authority's host (realm-host sign-in), where their session is an official's.
 */
export const acceptAuthorityInvitation = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/authority/invitations/accept",
    tags: ["personal"],
    sensitive: true,
  },
  async (req: { token: string }): Promise<{ authority: { shortName: string; name: string } }> =>
    guard(async () => {
      const a = caller();
      if (a.actingFor || a.method === "api_key")
        throw coded.permissionDenied(
          "identity_not_available_in_support_session",
          "not available in a support session",
        );
      const refused = () =>
        coded.failedPrecondition(
          "identity_authority_invitation_unusable",
          "this invitation can't be used; ask for a new one",
        );
      const userUuid = fromPublicId("user", a.userID);
      const user = await db.queryRow<{ email: string; emailVerified: boolean }>`
        SELECT email, "emailVerified" FROM "user" WHERE id = ${userUuid}`;
      if (!user?.emailVerified) throw refused();
      const tokenHash = sha(req.token ?? "");
      // The authority must be active before anything is burnt.
      const pre = await db.queryRow<{
        authority_id: string;
        used_by: string | null;
        cancelled_at: Date | null;
      }>`
        SELECT authority_id, used_by, cancelled_at FROM authority_invitations
        WHERE token_hash = ${tokenHash}`;
      // ACA-4044: cancelled when its sender or its invitee was removed; never usable again.
      if (!pre || pre.cancelled_at) throw refused();
      const facts = await authorityFacts(toPublicId("authority", pre.authority_id));
      if (facts?.status !== "active") throw refused();
      // A retry after a lost answer: the same person already joined with it, and is still a member
      // (a person removed since then does not get a success that joined nothing).
      if (pre.used_by === a.userID) {
        const still = await db.queryRow<{ one: number }>`
          SELECT 1 AS one FROM authority_members
          WHERE authority_id = ${pre.authority_id} AND user_id = ${a.userID}`;
        if (!still) throw refused();
        return { authority: { shortName: facts.shortName, name: facts.name } };
      }
      // Burn it and join in one transaction, only for the invited address (a wrong account leaves
      // it usable by the right one).
      const tx = await db.begin();
      let inv: {
        authority_id: string;
        role: string;
        is_admin: boolean;
        all_reach: boolean;
        office_ids: string[];
        area_ids: string[];
        sports: string[] | null;
        invited_by: string;
      } | null;
      try {
        inv = await tx.queryRow`
          UPDATE authority_invitations SET used_at = now(), used_by = ${a.userID}
          WHERE token_hash = ${tokenHash} AND email_hash = ${sha(normEmail(user.email))}
            AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > now()
          RETURNING authority_id, role, is_admin, all_reach, office_ids, area_ids, sports, invited_by`;
        // Rank-bounded (ACA-878): an invitation an administrator sent to their own address never
        // raises their role to one carrying an authority-only key they do not already hold.
        if (inv && inv.invited_by === a.userID) {
          const was = await tx.queryRow<{ role: string }>`
            SELECT role FROM authority_members
            WHERE authority_id = ${inv.authority_id} AND user_id = ${a.userID}`;
          // Thrown inside the transaction: rolled back, so nothing is burnt or joined.
          if (authorityKeysGained(was?.role ?? null, inv.role).length > 0) throw refused();
        }
        if (inv)
          await tx.exec`
            INSERT INTO authority_members (authority_id, user_id, role, is_admin, all_reach, office_ids,
              area_ids, sports, status, source, invited_by)
            VALUES (${inv.authority_id}, ${a.userID}, ${inv.role}, ${inv.is_admin}, ${inv.all_reach},
              ${inv.office_ids}::text[], ${inv.area_ids}::text[], ${inv.sports}::text[], 'active',
              'invite', ${inv.invited_by})
            ON CONFLICT (authority_id, user_id) DO UPDATE SET
              role = EXCLUDED.role, is_admin = authority_members.is_admin OR EXCLUDED.is_admin,
              all_reach = EXCLUDED.all_reach, office_ids = EXCLUDED.office_ids,
              area_ids = EXCLUDED.area_ids, sports = EXCLUDED.sports, status = 'active',
              updated_at = now()`;
        await tx.commit();
      } catch (e) {
        await tx.rollback();
        throw e;
      }
      if (!inv) throw refused();
      await recordSecurityEvent({
        action: "authority.member.joined",
        actorId: a.userID,
        realm: { kind: "authority", id: toPublicId("authority", inv.authority_id) },
        details: { role: inv.role, admin: inv.is_admin },
      });
      return { authority: { shortName: facts.shortName, name: facts.name } };
    }),
);
