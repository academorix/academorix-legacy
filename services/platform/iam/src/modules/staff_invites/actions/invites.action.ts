import { createHash, randomBytes } from "node:crypto";

import { businessTypeOf, inviteAcceptedIntent, type StepUpAction } from "@academorix/domain";
import {
  fromPublicId,
  newPublicId,
  toPublicId,
  tryFromPublicId,
  withGlobal,
  withTenant,
} from "@academorix/db";
import type { AcademorixPermission } from "@academorix/iam";
import { emailLocale, renderEmail, type Academy, type EmailLocale } from "@academorix/emails";
import { appMeta } from "encore.dev";
import { api, type Header } from "encore.dev/api";
import { info, warn } from "encore.dev/log";
import type { EntityManager } from "@mikro-orm/postgresql";
import { identity, notifications, onboarding, settings, tenancy } from "~encore/clients";

import { auditRecorded } from "../../../../../audit/src/infra/topics";
import type { AuditInput } from "#lib/audit";
import type { AuthData } from "#lib/auth-data";
import { can, caller, requirePermission, scopeWithinGrants, tenantCaller } from "#lib/authz";
import { emailFrameOf } from "#lib/email-frame";
import { envConfig } from "#lib/env-config";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { sendIntents } from "#lib/notify-intents";
import { assertPlanRoom } from "#lib/plan-limits";
import { clientIp, hit, rateLimitNow, skipIp, type RateLimitRule } from "#lib/rate-limit";
import { requireStepUpFor } from "#lib/step-up-policy";
import { authAs } from "#lib/synthetic-auth";
import { systemAuditMessage } from "#lib/system-audit";
import { recordAudit } from "../../iam/functions/audit-publish.function";
import { idempotencyStore, inviteOpenHits } from "../../../infra/cache";
import {
  codeHash,
  displayInviteCode,
  isInviteToken,
  MARKER_TTL_SECONDS,
  markerAge,
  markerCookie,
  markerFromCookie,
  newInviteCode,
  newMarker,
  normaliseInviteCode,
  sha256,
} from "../functions/invite-pass.function";
import {
  customRoleIdOf,
  isCustomRole,
  resolvable,
} from "../../custom_roles/functions/custom-roles-core.function";
import { loadCustomRole, refuseAbove } from "../../custom_roles/actions/custom-roles.action";
import { GrantRow } from "../../../database/entities/entities";
import { publishGrantChangesSoon, stageGrantChange } from "../../grants/actions/grant-outbox";
import { staffLoginUserIds } from "../../grants/actions/founder.action";
import { bumpVersion, restrictedIn, type GrantWire } from "../../grants/services/grants.service";
import { stepUpReaders } from "../../grants/services/step-up-readers.service";
import { roleChangeAct } from "../../grants/functions/step-up-role-act.function";
import {
  academyGrantShape,
  assertGuestMayHoldAcademyGrant,
} from "../../grants/actions/org-guest-grants";
import { getOrm } from "../../../database/orm";
import type { ActionContext } from "../../../../../service-kit/kit/action";
import { callerName } from "../../grants/actions/caller-name";

/*
 * Staff invites (BE-2, 2026-09-30). Pilot scope: an owner / admin (`iam.grants.manage` on the
 * academy root) invites a coach, head coach (on their teams) or front-desk member by email.
 *
 *   create  → a pending invite (7 days), the email with the accept link (notifications'
 *             transactional email: Resend, or Mailpit locally), counted against the plan's
 *             staff logins together with the logins that exist (Free: the owner only);
 *   accept  → the signed-in invitee whose account email matches: the academy membership
 *             (identity), the role grant(s) (here, same plan check), their staff record
 *             (tenancy), audited; the invite is spent;
 *   revoke  → a pending invite can no longer be accepted.
 *
 * The token is `<tenant id>.<random>`: the tenant part only picks the academy whose invites
 * are searched (RLS-bound); the random part is the credential and only its SHA-256 is stored.
 * Tenant and user otherwise come from AuthData, never from a body.
 *
 * ACA-2144: the email carries a short code on the console host (`/i/K7QM-4XPA`), never the token.
 * The console reads it once, takes it out of the address bar and exchanges it (`exchange`, no
 * sign-in, single-use) for a short-lived httpOnly pending-invite cookie; `pending` and `accept`
 * read that cookie, so the invite never rides in a URL, the history or `?next=`. A link with the
 * long token (sent before this change) is exchanged the same way, once. See invite-pass.ts.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };
const INVITE_ROLES = [
  "coach",
  "head_coach",
  "front_desk",
  "admin",
  "branch_manager",
  "finance",
  "medical",
] as const;
type InviteRole = (typeof INVITE_ROLES)[number];
/** Roles held on teams; every other invitable role is held academy-wide, as front desk is. */
const TEAM_ROLES: readonly InviteRole[] = ["coach", "head_coach"];
const TTL_DAYS = 7;
const DAY = 86_400_000;
// The staff record's title: an id tenancy knows, or the words shown as they are.
const TITLE: Record<InviteRole, string> = {
  coach: "coach",
  head_coach: "head_coach",
  front_desk: "front_desk",
  admin: "admin",
  branch_manager: "Branch manager",
  finance: "Finance",
  medical: "Medical staff",
};

/** The grant an accepted invite would create at the root, for the no-escalation check. */
function roleGrantDraft(role: string, root: { id: string; path: string }): GrantWire {
  return {
    id: "invite-check",
    subjectUserId: "",
    role,
    permission: null,
    scopeId: root.id,
    scopePath: root.path,
    conditions: [],
    startsAt: null,
    expiresAt: null,
    note: null,
    status: "active",
    createdAt: new Date().toISOString(),
    revokedAt: null,
  };
}

/** The restricted permissions of `role` that `a` doesn't hold at the root: it can't invite it. */
export function escalationsOf(
  a: AuthData,
  role: string,
  root: { id: string; path: string },
): string[] {
  return restrictedIn(roleGrantDraft(role, root)).filter(
    (p) => !can(a, p as AcademorixPermission, root.path),
  );
}

export interface StaffInviteWire {
  id: string;
  email: string;
  name: string;
  role: string;
  scopeIds: string[];
  /** pending | accepted | revoked | expired */
  status: string;
  invitedByName: string;
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
}

interface InviteRow {
  id: string;
  email: string;
  name: string;
  role: string;
  scope_ids: string[];
  status: string;
  invited_by: string;
  invited_by_name: string;
  created_at: Date;
  expires_at: Date;
  accepted_at: Date | null;
}

const wire = (r: InviteRow): StaffInviteWire => ({
  id: toPublicId("staffInvite", r.id),
  email: r.email,
  name: r.name,
  role: r.role,
  scopeIds: r.scope_ids,
  status:
    r.status === "pending" && new Date(r.expires_at).getTime() < Date.now() ? "expired" : r.status,
  invitedByName: r.invited_by_name,
  createdAt: new Date(r.created_at).toISOString(),
  expiresAt: new Date(r.expires_at).toISOString(),
  acceptedAt: r.accepted_at ? new Date(r.accepted_at).toISOString() : null,
});

const COLS = `id::text AS id, email, name, role, scope_ids, status, invited_by::text AS invited_by,
  invited_by_name, created_at, expires_at, accepted_at`;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const normEmail = (e: string) => e.trim().toLowerCase();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * LOCAL / TEST ONLY: the last invite per address (its token and the emailed code), so a developer
 * (without Mailpit) or a test can open it — like identity's dev outbox. Never kept in a cloud
 * environment.
 */
const devOutbox = new Map<string, { token: string; code: string }>();
const devEntry = (email: string) =>
  appMeta().environment.cloud === "local" ? (devOutbox.get(normEmail(email)) ?? null) : null;
export function devInviteToken(email: string): string | null {
  return devEntry(email)?.token ?? null;
}
/** LOCAL / TEST ONLY: the code the last invite email to `email` carried (`/invite/accept#code=<code>`). */
export function devInviteCode(email: string): string | null {
  return devEntry(email)?.code ?? null;
}

/** Invitations open on the no-academy console host (`app.` in production, ADR 0014 §1). */
const consoleUrl = (): string => envConfig().consoleUrl;

/**
 * The one link an invite email carries: the short code on our own host (ACA-2144), in the FRAGMENT
 * (ACA-2952: never a path or query, so no server log, proxy or `Referer` sees it). An older email's
 * `/i/<code>` still works: the console's Worker answers it with one no-store redirect to this form.
 */
export const inviteLink = (code: string): string =>
  `${consoleUrl()}/invite/accept#${new URLSearchParams({ code: displayInviteCode(code) }).toString()}`;

/** The stable refusal the apps map to "verify with UAE PASS first" (16.6). */
export const VERIFIED_IDENTITY_REQUIRED = "verified identity required";
const REQUIRE_VERIFIED_KEY = "security.staff.requireVerifiedIdentity";

/** The academy's "staff need a verified identity" setting; an unreachable Settings Service fails the accept (retryable). */
async function requiresVerifiedIdentity(tenantId: string): Promise<boolean> {
  const r = await settings.tenantValues({ tenantIds: [tenantId], keys: [REQUIRE_VERIFIED_KEY] });
  return r.tenants[0]?.values[REQUIRE_VERIFIED_KEY] === true;
}

async function pendingCount(em: EntityManager, tenantUuid: string) {
  const rows = await em.execute<{ n: number }[]>(
    `SELECT count(*)::int AS n FROM staff_invites WHERE tenant_id = ?::uuid AND status = 'pending' AND expires_at > now()`,
    [tenantUuid],
  );
  return rows[0]?.n ?? 0;
}

/** Room for `adding` more staff logins: existing logins + open invites against the plan. */
export async function assertInviteRoom(em: EntityManager, tenantUuid: string, adding = 1) {
  const { plan, status } = await tenancy.planLimits();
  if (!plan) return;
  const used = (await staffLoginUserIds(em)).size + (await pendingCount(em, tenantUuid));
  assertPlanRoom(plan, "staffLogins", used, adding, status);
}

/** The body of `staffInvites`: the generated wrapper does the session, the permission, the transaction. */
export async function staffInvitesHandler({ a, em }: ActionContext): Promise<{
  invites: StaffInviteWire[];
  staffLogins: { used: number; pending: number };
  canInvite: boolean;
}> {
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  const rows = await em.execute<InviteRow[]>(
    `SELECT ${COLS} FROM staff_invites WHERE tenant_id = ?::uuid ORDER BY created_at DESC LIMIT 200`,
    [tenantUuid],
  );
  return {
    invites: rows.map(wire),
    staffLogins: {
      used: (await staffLoginUserIds(em)).size,
      pending: await pendingCount(em, tenantUuid),
    },
    canInvite: can(a, "iam.grants.manage", a.grantedPaths[0] ?? null),
  };
}

/** `POST /iam/invites` — invite a coach / head coach (on teams) or front desk (academy-wide). */
export const createStaffInvite = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/iam/invites" },
  async (
    req: Idem & {
      email: string;
      name?: string;
      role: string;
      teamIds?: string[];
      /** Branch manager only: the node (inside the inviter's own grants) the role is held on. */
      scopeId?: string;
    },
  ): Promise<StaffInviteWire> =>
    guard(() => {
      const a = tenantCaller();
      // ACA-3565 (f3 review): an accepted invite gives a role, so making one is a role change.
      // Asked here, in the inviter's own session, once every check has passed: a borrowed admin
      // session can't invite its own address as admin and accept it. Inviting an admin, or a
      // role that can do an always-asked act, is always asked (CTO 3 Dec: `privilegedRole`).
      return inviteStaffAs(a, req, req.idempotencyKey, {
        confirm: (act) => requireStepUpFor(a, act, stepUpReaders(a.tenantID)),
      });
    }),
);

/**
 * One staff invite as `a` — the body of `POST /iam/invites`, shared with the CSV import
 * (row 12.28) so both apply the same role, plan-room, duplicate and audit rules. `confirm` is the
 * "Confirm it's you" check (ACA-3565) for the act this invite is (`roleChangeAct`: `privilegedRole`
 * for admin or a role that can do an always-asked act, else `roleChange`), run after every other
 * check and before anything is written; the import asks it once for the whole file at its own
 * endpoint, so its rows pass none.
 */
export async function inviteStaffAs(
  a: AuthData & { tenantID: string },
  req: { email: string; name?: string; role: string; teamIds?: string[]; scopeId?: string },
  idempotencyKey: string,
  opts: { confirm?: (act: StepUpAction) => Promise<void> } = {},
): Promise<StaffInviteWire> {
  const email = normEmail(req.email);
  if (!EMAIL.test(email))
    throw coded.invalidArgument("iam_enter_valid_email_address", "Enter a valid email address");
  // The name is optional (onboarding invites by email only; invitees set their own). The
  // stored name falls back to the address's local part until they accept.
  const given = (req.name ?? "").trim();
  if (given && (given.length < 2 || given.length > 80))
    throw coded.invalidArgument(
      "iam_keep_their_name_between_2",
      "Keep their name between 2 and 80 characters",
    );
  const name = given || email.split("@")[0]!;
  // A custom role (ADR 0032) is academy-wide and checked below against the inviter's own access.
  const custom = isCustomRole(req.role);
  if (!custom && !(INVITE_ROLES as readonly string[]).includes(req.role))
    throw coded.invalidArgument(
      "iam_invite_coach_head_coach_front_desk",
      "Invite a coach, head coach, front-desk, admin, branch manager, finance or medical member",
    );
  const role = req.role as InviteRole;
  const teamIds = [...new Set(req.teamIds ?? [])];
  for (const t of teamIds) fromPublicId("team", t);
  // Authorise before the helper (C-37): a replay never runs the callback.
  const root = await tenancy.rootScope();
  requirePermission(a, "iam.grants.manage", root.path);
  let customName: string | null = null;
  let customPermissions: string[] | null = null;
  // The academy's business type sets the grantable roles (decision D-1): a gym has no
  // head coach. The tenant comes from AuthData, never the request.
  if (custom) {
    const cr = await loadCustomRole(a, customRoleIdOf(req.role));
    customName = cr.name;
    customPermissions = cr.permissions;
    refuseAbove(a, cr.permissions, root.path);
  } else {
    const profile = (await tenancy.academyProfile({ tenantId: a.tenantID })).academy;
    if (!businessTypeOf(profile?.businessType ?? "academy").defaultRoles.includes(role))
      throw coded.invalidArgument(
        "iam_this_role_is_not_available",
        "This role isn't available for your type of business",
      );
  }
  // No escalation (as for a direct grant): a role that carries a restricted permission, such
  // as medical staff's clinical records, is invited only by someone who holds it themself.
  const over = escalationsOf(a, role, root);
  if (over.length) throw coded.permissionDenied("iam_you_cannot_give", `you can't give ${over[0]}`);
  // CTO ruling c: an invitee off a strict organization's verified domains is never invited as
  // owner, admin, a custom role ranking at admin or one managing access or settings.
  await assertGuestMayHoldAcademyGrant(
    a.tenantID,
    { email },
    { role: req.role, permission: null, customPermissions },
  );
  // No team chosen (the team is optional): the role is held academy-wide until an
  // admin narrows it to teams, the same scope front desk gets.
  let scopes: { id: string; path: string; type: string }[];
  if (role === "branch_manager") {
    // A branch manager runs their branches, never the whole academy: the invite names a node
    // inside the inviter's own grants and the role is granted only there.
    if (!req.scopeId)
      throw coded.invalidArgument(
        "iam_choose_branch_this_branch_manager_will",
        "Choose the branch this branch manager will run",
      );
    const node = await tenancy.resolveScope({ scopeId: req.scopeId }).catch(() => null);
    if (!node || node.id === root.id || scopeWithinGrants(a, node.path) === null)
      throw coded.notFound("iam_branch_not_found", "branch not found");
    scopes = [node];
  } else if (!TEAM_ROLES.includes(role) || teamIds.length === 0) {
    scopes = [root];
  } else {
    scopes = await Promise.all(
      teamIds.map((t) =>
        tenancy.resolveScope({ scopeId: toPublicId("scope", fromPublicId("team", t)) }),
      ),
    );
  }
  if (TEAM_ROLES.includes(role) && teamIds.length > 0 && scopes.some((s) => s.type !== "team"))
    throw coded.invalidArgument("iam_that_is_not_team", "That isn't a team");
  // Before the helper (C-37), so a replay asks too.
  await opts.confirm?.(roleChangeAct({ role: req.role, permission: null, customPermissions }));
  return idempotent(
    idempotencyStore,
    {
      tenant: a.tenantID,
      actor: idempotencyActor(a),
      op: "createStaffInvite",
      key: idempotencyKey,
    },
    async () => {
      // Invite-only sign-up: the invitee needs an account to accept. Create one for the address
      // (passwordless, unverified, and no email of its own: the invite email is the one that
      // matters; they sign in with a link to this address). An existing account is reused.
      const [first, ...restName] = name.split(/\s+/);
      await identity.createUser({
        email,
        name,
        password: null,
        givenName: first || name,
        familyName: restName.join(" "),
        verified: false,
        sendVerification: false,
      });
      const token = `${a.tenantID}.${randomBytes(24).toString("base64url")}`;
      // ACA-2144: the email carries this short code, never the token. 40 bits over every open
      // invite: a clash is ~1e-12 per invite and the unique index refuses it (the invite fails,
      // nothing is shared).
      const code = newInviteCode();
      const now = new Date();
      const row = await withTenant(await getOrm(), a, async (em) => {
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        const dup = await em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM staff_invites
                WHERE tenant_id = ?::uuid AND email = ? AND status = 'pending' AND expires_at > now()`,
          [tenantUuid, email],
        );
        if ((dup[0]?.n ?? 0) > 0)
          throw coded.alreadyExists(
            "iam_there_is_already_open_invite",
            "There is already an open invite for that email",
          );
        await assertInviteRoom(em, tenantUuid);
        const id = newPublicId("staffInvite");
        const rows = await em.execute<InviteRow[]>(
          `INSERT INTO staff_invites (id, tenant_id, email, name, role, scope_ids, token_hash, code_hash,
                 status, invited_by, invited_by_name, created_at, expires_at)
               VALUES (?, ?, ?, ?, ?, ?::text[], ?, ?, 'pending',
                 ?, ?, ?, ?)
               RETURNING ${COLS}`,
          [
            fromPublicId("staffInvite", id),
            tenantUuid,
            email,
            name,
            role,
            `{${scopes.map((s) => s.id).join(",")}}`,
            hash(token),
            codeHash(code),
            fromPublicId("user", a.userID),
            await callerName(a),
            now,
            new Date(now.getTime() + TTL_DAYS * DAY),
          ],
        );
        return rows[0]!;
      });
      const link = inviteLink(code);
      if (appMeta().environment.cloud === "local") devOutbox.set(email, { token, code });
      const academy = await academyFor(a.tenantID);
      const mail = await renderEmail("staff-invite", {
        academy: academy.frame,
        inviterName: await callerName(a),
        // Their public id picks their cast head in the who row (never their name).
        inviterId: a.userID,
        inviteeFirstName: given ? given.split(/\s+/)[0] || given : "",
        role,
        ...(customName ? { roleName: customName } : {}),
        acceptUrl: link,
        expiresInDays: TTL_DAYS,
        locale: academy.locale,
      });
      const r = await notifications
        .sendTransactionalEmail({
          to: email,
          ...mail,
          idempotencyKey: `staff-invite-${row.id}`,
        })
        .catch(() => ({ status: "failed" as const }));
      if (r.status !== "sent")
        warn("staff invite email not sent", { status: r.status, invite: row.id });
      await recordAudit(a, a.tenantID, {
        action: "staff_invite.created",
        scopePath: root.path,
        target: { type: "staff_invite", id: toPublicId("staffInvite", row.id), label: role },
        changes: [
          { field: "role", after: role, class: "public" },
          { field: "email", after: email, class: "pii" },
        ],
        idempotencyKey,
      });
      return wire(row);
    },
  );
}

/**
 * The inviting academy's email frame and language (best effort). #65: from tenancy's one
 * branding read (logo pair, palette, footer contact), never from the request.
 */
export async function academyFor(
  tenantId: string,
): Promise<{ frame: Academy; locale: EmailLocale }> {
  try {
    const { branding: b } = await tenancy.brandingFor({ tenantId });
    if (b) return { frame: emailFrameOf(b), locale: emailLocale(b.defaultLocale) };
  } catch {
    // The invite still goes out, in the Academorix frame.
  }
  return { frame: { name: "Academorix", logoUrl: null, logoOn: "light" }, locale: "en" };
}

/** `PUT /iam/invites/:inviteId/revoke` — a pending invite can no longer be accepted. */
export const revokeStaffInvite = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/iam/invites/:inviteId/revoke",
  },
  async (req: Idem & { inviteId: string }): Promise<StaffInviteWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("staffInvite", req.inviteId);
      // Authorise before the helper (C-37): a replay never runs the callback.
      const root = await tenancy.rootScope();
      requirePermission(a, "iam.grants.manage", root.path);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "revokeStaffInvite",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above; the not-found is the invite's own existence.
          const row = await withTenant(await getOrm(), a, async (em) => {
            const tenantUuid = fromPublicId("tenant", a.tenantID);
            const rows = await em.execute<InviteRow[]>(
              `UPDATE staff_invites SET status = 'revoked', revoked_at = now()
                WHERE id = ? AND tenant_id = ?::uuid AND status = 'pending' RETURNING ${COLS}`,
              [fromPublicId("staffInvite", req.inviteId), tenantUuid],
            );
            if (rows[0]) return rows[0];
            const cur = await em.execute<InviteRow[]>(
              `SELECT ${COLS} FROM staff_invites WHERE id = ? AND tenant_id = ?::uuid`,
              [fromPublicId("staffInvite", req.inviteId), tenantUuid],
            );
            if (!cur[0]) throw coded.notFound("iam_invite_not_found", "invite not found");
            throw coded.failedPrecondition(
              "iam_only_pending_invite_can_be_revoked",
              "Only a pending invite can be revoked",
            );
          });
          await recordAudit(a, a.tenantID, {
            action: "staff_invite.revoked",
            scopePath: root.path,
            target: { type: "staff_invite", id: req.inviteId, label: row.role },
            changes: [{ field: "status", before: "pending", after: "revoked", class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          return wire(row);
        },
      );
    }),
);

/**
 * Internal (spec 042 remote-config): the academy a pending, unexpired invite token belongs to,
 * so the sign-in page can carry that academy's branding. Nothing about the invitee (email,
 * role, name) leaves this endpoint; an unknown, spent or expired token answers `null`. With
 * `email` (account mail framing), only an invite sent to that address counts, so an academy
 * can't put its branding on sign-in mail for someone it never invited.
 */
export const inviteAcademy = api(
  { expose: false, method: "POST", path: "/internal/iam/invites/academy", sensitive: true },
  async (req: { token: string; email?: string }): Promise<{ tenantId: string | null }> =>
    guard(async () => {
      const [tenantPart, secret] = req.token.split(".");
      if (!tenantPart || !secret || !tryFromPublicId("tenant", tenantPart))
        return { tenantId: null };
      const rows = await withTenant(await getOrm(), { tenantID: tenantPart }, (em) => {
        const tenantUuid = fromPublicId("tenant", tenantPart);
        return em.execute<{ n: number }[]>(
          `SELECT 1 AS n FROM staff_invites
            WHERE tenant_id = ?::uuid AND token_hash = ? AND status = 'pending' AND expires_at > now()
              AND (?::text IS NULL OR email = ?::text) LIMIT 1`,
          [tenantUuid, hash(req.token), ...Array(2).fill(req.email ? normEmail(req.email) : null)],
        );
      });
      return { tenantId: rows.length > 0 ? tenantPart : null };
    }),
);

// --- the invite link, read once (ACA-2144) ----------------------------------------------------

/** Opening invite links, per address: a person clicks a handful; a guesser is cut off. */
export const INVITE_OPEN_IP: RateLimitRule = {
  bucket: "invite-open-ip",
  max: 20,
  windowMs: 10 * 60_000,
};
/** Attempts on one code (or token), from anywhere: the invitee needs one, a retry or two. */
export const INVITE_OPEN_CODE: RateLimitRule = {
  bucket: "invite-open-code",
  max: 5,
  windowMs: 60 * 60_000,
};
/** Pending-invite reads, per address (the invite page asks on load). */
const INVITE_PENDING_IP: RateLimitRule = {
  bucket: "invite-pending-ip",
  max: 60,
  windowMs: 10 * 60_000,
};

/** The one refusal for every failed exchange: nothing that would help a guess. */
const notFound = () => coded.notFound("iam_invite_not_found", "invite not found");

/**
 * Count an attempt from `ip` on `value` (a code's or token's hash; null for malformed input, which
 * counts against the address only); `resource_exhausted` over either limit.
 */
export async function countInviteOpen(ip: string, value: string | null, now = rateLimitNow()) {
  if (!skipIp(ip)) await hit(inviteOpenHits, INVITE_OPEN_IP, ip, now);
  if (value !== null) await hit(inviteOpenHits, INVITE_OPEN_CODE, value, now);
}

/** The public part of the invite's academy, for the invite page's brand panel and heading. */
export interface InviteAcademyWire {
  id: string;
  slug: string;
  name: string;
}

async function inviteAcademyWire(tenantId: string): Promise<InviteAcademyWire | null> {
  try {
    const { academy } = await tenancy.academyProfile({ tenantId });
    return academy ? { id: academy.id, slug: academy.slug, name: academy.name } : null;
  } catch {
    return null; // the invite still opens, in the Academorix frame
  }
}

/**
 * An exchange or a refused one, audited by ids only (never the code, token, marker or address).
 * Best effort: the audit pipeline never blocks the invitee.
 */
async function auditOpen(
  tenantId: string,
  inviteId: string,
  action: "staff_invite.opened" | "staff_invite.open_refused",
  reason: string | null,
) {
  try {
    const root = await tenancy.rootScope({
      authData: authAs({ tenantID: tenantId, name: "Invite link" }),
    });
    const input: AuditInput = {
      action,
      scopePath: root.path,
      target: { type: "staff_invite", id: toPublicId("staffInvite", inviteId), label: null },
      changes: reason ? [{ field: "reason", after: reason, class: "public" }] : [],
    };
    await auditRecorded.publish(systemAuditMessage(tenantId, "Invite link", input));
  } catch (e) {
    warn("staff invite open not audited", {
      invite: toPublicId("staffInvite", inviteId),
      error: e instanceof Error ? e.name : "error",
    });
  }
}

/**
 * The single cross-academy read of the exchange: which academy a code belongs to. It sets the
 * bypass clause for one transaction and reads only `tenant_id` (as notifications' short links
 * do); everything after it runs inside that academy's RLS.
 */
async function tenantOfCode(hashed: string): Promise<string | null> {
  const rows = await withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return em.execute<{ tenant_id: string }[]>(
      "SELECT tenant_id::text AS tenant_id FROM staff_invites WHERE code_hash = ? LIMIT 1",
      [hashed],
    );
  });
  return rows[0] ? toPublicId("tenant", rows[0].tenant_id) : null;
}

interface OpenRow {
  id: string;
  status: string;
  expires_at: Date;
  exchanged_at: Date | null;
}

/** Why an invite can't be opened (audit wording); null = it can. */
function refusalOf(r: OpenRow, now: Date): string | null {
  if (r.status !== "pending") return r.status; // accepted | revoked
  if (new Date(r.expires_at).getTime() <= now.getTime()) return "expired";
  if (r.exchanged_at) return "already_opened";
  return null;
}

/**
 * `POST /iam/invites/exchange` — the invite link, read once. No sign-in: the invitee may not have
 * a session yet. Takes the emailed code (`/i/<code>`) or, for a link sent before ACA-2144, the
 * long token; spends it (single-use) and answers an httpOnly, Secure, SameSite=Lax cookie that
 * holds the pending invite for an hour (never past the invite's own expiry). The body carries the
 * academy's public name only: never the code, token or marker. An unknown, spent, expired or
 * revoked code answers the same `not_found`; attempts are limited per address and per code.
 */
export const exchangeStaffInvite = api(
  { expose: true, auth: false, method: "POST", path: "/iam/invites/exchange", sensitive: true },
  async (req: {
    code?: string;
    token?: string;
  }): Promise<{ setCookie?: Header<"Set-Cookie">; academy: InviteAcademyWire | null }> =>
    guard(async () => {
      const ip = clientIp();
      const now = new Date();
      const code = req.code !== undefined ? normaliseInviteCode(req.code) : null;
      const token = code === null && isInviteToken(req.token) ? req.token : null;
      // Malformed input still counts against the address.
      await countInviteOpen(ip, code ? codeHash(code) : token ? hash(token) : null);
      if (!code && !token) throw notFound();

      const tenantId = code ? await tenantOfCode(codeHash(code)) : token!.split(".")[0]!;
      if (!tenantId || !tryFromPublicId("tenant", tenantId)) {
        info("staff invite open refused", { reason: "unknown" });
        throw notFound();
      }
      const marker = newMarker(tenantId);
      const tenantUuid = fromPublicId("tenant", tenantId);
      const where = code ? "code_hash = ?" : "token_hash = ?";
      const key = code ? codeHash(code) : hash(token!);
      const result = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
        // Spend it and hold the marker in one statement: two racing exchanges can't both win.
        // The marker never outlives the invite itself.
        const opened = await em.execute<{ id: string; marker_expires_at: Date }[]>(
          `UPDATE staff_invites
              SET exchanged_at = now(), marker_hash = ?, marker_expires_at = LEAST(expires_at, ?)
            WHERE tenant_id = ?::uuid AND ${where}
              AND status = 'pending' AND expires_at > now() AND exchanged_at IS NULL
            RETURNING id::text AS id, marker_expires_at`,
          [
            sha256(marker.value),
            new Date(now.getTime() + 1000 * MARKER_TTL_SECONDS),
            tenantUuid,
            key,
          ],
        );
        if (opened[0]) return { opened: opened[0], refused: null };
        const cur = await em.execute<OpenRow[]>(
          `SELECT id::text AS id, status, expires_at, exchanged_at FROM staff_invites
            WHERE tenant_id = ?::uuid AND ${where} LIMIT 1`,
          [tenantUuid, key],
        );
        return { opened: null, refused: cur[0] ?? null };
      });
      if (!result.opened) {
        if (result.refused)
          await auditOpen(
            tenantId,
            result.refused.id,
            "staff_invite.open_refused",
            refusalOf(result.refused, now) ?? "refused",
          );
        else info("staff invite open refused", { reason: "unknown" });
        throw notFound();
      }
      const age = markerAge(new Date(result.opened.marker_expires_at), now);
      await auditOpen(tenantId, result.opened.id, "staff_invite.opened", code ? "code" : "token");
      return { setCookie: markerCookie(marker, age), academy: await inviteAcademyWire(tenantId) };
    }),
);

/** The academy of the still-open invite this browser holds (its cookie), else null. */
async function heldInviteTenant(cookie: string | undefined): Promise<string | null> {
  const marker = markerFromCookie(cookie);
  if (!marker || !tryFromPublicId("tenant", marker.tenantId)) return null;
  const rows = await withTenant(await getOrm(), { tenantID: marker.tenantId }, (em) =>
    em.execute<{ n: number }[]>(
      `SELECT 1 AS n FROM staff_invites
        WHERE tenant_id = ?::uuid AND marker_hash = ? AND marker_expires_at > now()
          AND status = 'pending' AND expires_at > now() LIMIT 1`,
      [fromPublicId("tenant", marker.tenantId), sha256(marker.value)],
    ),
  );
  return rows.length > 0 ? marker.tenantId : null;
}

/**
 * `GET /iam/invites/pending` — whether this browser holds an opened invite (the httpOnly cookie
 * from `exchange`), and its academy's public name. No sign-in; nothing about the invitee leaves.
 */
export const pendingStaffInvite = api(
  { expose: true, auth: false, method: "GET", path: "/iam/invites/pending", sensitive: true },
  async (req: {
    cookie?: Header<"Cookie">;
  }): Promise<{ pending: boolean; academy: InviteAcademyWire | null }> =>
    guard(async () => {
      const ip = clientIp();
      if (!skipIp(ip)) await hit(inviteOpenHits, INVITE_PENDING_IP, ip, rateLimitNow());
      const tenantId = await heldInviteTenant(req.cookie);
      if (!tenantId) return { pending: false, academy: null };
      return { pending: true, academy: await inviteAcademyWire(tenantId) };
    }),
);

/**
 * `POST /iam/invites/accept` — the signed-in invitee accepts the invite this browser opened (the
 * httpOnly cookie from `exchange`; no token in the body). Their account email must be the
 * invited one. Any mismatch, spent, expired or missing invite answers not_found (no existence leak).
 */
export const acceptStaffInvite = api(
  { expose: true, auth: true, method: "POST", path: "/iam/invites/accept", sensitive: true },
  async (
    req: Idem & { cookie?: Header<"Cookie"> },
  ): Promise<{ tenantId: string; role: string; active: boolean }> =>
    guard(async () => {
      const a = caller();
      const marker = markerFromCookie(req.cookie);
      if (!marker || !tryFromPublicId("tenant", marker.tenantId)) throw notFound();
      const tenantId = marker.tenantId;
      const markerHash = sha256(marker.value);
      return idempotent(
        idempotencyStore,
        {
          tenant: tenantId,
          actor: idempotencyActor(a),
          op: "acceptStaffInvite",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. The token is the authority and this write spends it, so a check
          // in front of the helper would refuse the invitee's own retry; the replay is their own.
          const me = await identity.me();
          const orm = await getOrm();
          const bound: AuthData & { tenantID: string } = { ...a, tenantID: tenantId };
          const inv = await withTenant(orm, bound, async (em) => {
            const tenantUuid = fromPublicId("tenant", tenantId);
            const rows = await em.execute<InviteRow[]>(
              `SELECT ${COLS} FROM staff_invites
                WHERE tenant_id = ?::uuid AND marker_hash = ? AND marker_expires_at > now()
                  AND status = 'pending' AND expires_at > now()`,
              [tenantUuid, markerHash],
            );
            return rows[0] ?? null;
          });
          if (!inv || normEmail(me.user.email) !== inv.email) throw notFound();
          // CTO ruling c, again at acceptance: the organization may have required single sign-on
          // or changed its domains since the invite was sent.
          await assertGuestMayHoldAcademyGrant(
            tenantId,
            { userId: a.userID },
            await academyGrantShape(tenantId, { role: inv.role, permission: null }),
          );
          // 16.6: the academy may require a UAE PASS-verified identity; the invite stays pending.
          if (!me.user.verifiedIdentity?.verified && (await requiresVerifiedIdentity(tenantId)))
            throw coded.failedPrecondition(
              "iam_verified_identity_required",
              VERIFIED_IDENTITY_REQUIRED,
            );

          const joined = await identity.addMembership({
            userId: a.userID,
            tenantId,
            personas: [],
          });
          // An unverified account (a new invitee who signed up with a password) gets a `pending`
          // membership: the grants below are inert until the address is proven, when
          // `onInviteeVerified` activates it (spec 4.1). Refusing here instead stranded them:
          // the invite was never spent, and the console refuses a session with no academy.
          const scopes = await Promise.all(
            inv.scope_ids.map((id) => tenancy.resolveScope({ scopeId: id }, { authData: bound })),
          );
          const grants = await withTenant(orm, bound, async (em) => {
            const tenantUuid = fromPublicId("tenant", tenantId);
            const logins = await staffLoginUserIds(em);
            if (!logins.has(a.userID)) {
              const { plan, status } = await tenancy.planLimits({ authData: bound });
              // This invite's own seat was held while pending: count it out before checking.
              if (plan)
                assertPlanRoom(
                  plan,
                  "staffLogins",
                  logins.size + (await pendingCount(em, tenantUuid)) - 1,
                  1,
                  status,
                );
            }
            const now = new Date();
            const out = [];
            for (const s of scopes) {
              const g = em.create(GrantRow, {
                id: newPublicId("grant"),
                tenantId: tenantId as never,
                scopeId: s.id as never,
                scopePath: s.path,
                subjectUserId: a.userID as never,
                role: inv.role,
                permission: null,
                conditions: [],
                startsAt: null,
                expiresAt: null,
                note: `Staff invite from ${inv.invited_by_name}`,
                createdBy: toPublicId("user", inv.invited_by) as never,
                createdAt: now,
                updatedAt: now,
                revokedAt: null,
                revokedBy: null,
              });
              out.push(g);
            }
            await em.flush();
            await em.execute(
              `UPDATE staff_invites SET status = 'accepted', accepted_at = now(), accepted_by = ?,
                      marker_hash = NULL, marker_expires_at = NULL
                WHERE id = ? AND tenant_id = ?::uuid`,
              [fromPublicId("user", a.userID), inv.id, tenantUuid],
            );
            await bumpVersion(em, fromPublicId("tenant", tenantId), fromPublicId("user", a.userID));
            // ACA-2929: the events commit with the grants (iam's outbox), published just below.
            for (const g of out) await stageGrantChange(em, tenantId, "given", g);
            return out;
          });
          await publishGrantChangesSoon(tenantId);
          for (const g of grants) {
            await recordAudit(bound, tenantId, {
              action: "grant.given",
              scopePath: g.scopePath,
              target: { type: "grant", id: g.id, label: g.role ?? null },
              changes: [
                { field: "subjectUserId", after: g.subjectUserId, class: "internal" },
                { field: "role", after: g.role, class: "public" },
                { field: "scopePath", after: g.scopePath, class: "public" },
              ],
              reason: "Staff invite accepted",
            });
          }
          // Their staff record, as themselves now that they hold the role.
          // A custom role (ADR 0032) is presented as its permissions, as the resolver does.
          const cr = isCustomRole(inv.role)
            ? await loadCustomRole(bound, customRoleIdOf(inv.role)).catch(() => null)
            : null;
          const withRole: AuthData = {
            ...bound,
            grants: grants.flatMap<AuthData["grants"][number]>((g) =>
              isCustomRole(inv.role)
                ? resolvable(cr?.permissions ?? []).map((permission) => ({
                    id: `${g.id}:${permission}`,
                    role: null,
                    permission,
                    scopePath: g.scopePath,
                    conditions: [],
                    startsAt: null,
                    expiresAt: null,
                  }))
                : [
                    {
                      id: g.id,
                      role: g.role ?? null,
                      permission: null,
                      scopePath: g.scopePath,
                      conditions: [],
                      startsAt: null,
                      expiresAt: null,
                    },
                  ],
            ),
            grantedPaths: grants.map((g) => g.scopePath),
          };
          await tenancy
            .joinStaff(
              {
                name: inv.name,
                title: cr?.name ?? TITLE[inv.role as InviteRole] ?? "coach",
                email: inv.email,
                office: !TEAM_ROLES.includes(inv.role as InviteRole),
              },
              { authData: withRole },
            )
            .catch((e) => warn("staff record not created", { error: String(e) }));
          // Their personal journey (spec 045), so the console opens it on first entry. Start is
          // idempotent per member; a failure must not undo the accepted invite.
          await onboarding
            .startOnboardingRun(
              { journey: "personal", idempotencyKey: `invite-accept:${inv.id}` },
              { authData: withRole },
            )
            .catch((e) => warn("personal onboarding not started", { error: String(e) }));
          // The person who invited hears it (in-app). Best effort, after the invite is spent.
          await sendIntents(
            (r, o) => notifications.emitIntents(r, o),
            [
              inviteAcceptedIntent({
                recipientUserId: toPublicId("user", inv.invited_by),
                inviteId: toPublicId("staffInvite", inv.id),
                inviteeName: inv.name,
                role: inv.role,
                at: new Date().toISOString(),
              }),
            ],
            "iam",
            { tenantId },
          );
          return { tenantId, role: inv.role, active: joined.active };
        },
      );
    }),
);
