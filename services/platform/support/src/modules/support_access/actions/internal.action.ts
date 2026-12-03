// Academorix file contract:
// Purpose: Internal endpoints for the auth handler and every tenant service: operator check, impersonation context, begin and end of a recorded request, operator roster add, remove and capabilities, the operator trail writers, the dev roster seed and the grant expiry sweep.
// Boundary: what internal.action declares and nothing the rest of the support_access module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { fromPublicId, newPublicId, toPublicId, withGlobal } from "@academorix/db";
import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { getAuthData } from "~encore/auth";
import { config } from "~encore/clients";

import type { ActingFor } from "#lib/auth-data";
import { caller } from "#lib/authz";
import { localDevOnly } from "@academorix/backend-kit/dev-only";
import { coded, guard } from "#lib/errors";
import { OPERATOR_SIGN_IN_FLAG } from "#lib/operator-sign-in-flag";
import { OPERATOR_REASON_MAX_BOUNDS } from "#lib/operator-authority";
import { onlySessionExpired } from "#lib/support-sessions";
import { recordAudit } from "../../support/functions/audit-publish.function";
import {
  AccountGrantRow,
  ImpersonationRequestRow,
  ImpersonationSessionRow,
  OperatorRosterChangeRow,
  OperatorRosterRow,
  OperatorTenantLogRow,
  SupportGrantRow,
} from "../../../database/entities/entities";
import { endGrant, endOneSession, endSessionsOf } from "../services/lifecycle.service";
import { getOrm } from "../../../database/orm";
import {
  OPERATOR_CAPABILITIES,
  OPERATOR_FACTOR_REQUIRED,
  effectiveStatus,
  operatorFactorSatisfied,
  requireOperatorFlag,
  rootPathOf,
  selfLockout,
} from "../../support/functions/policy.function";
import { operatorReason } from "../../support_chat/services/settings-read.service";
import {
  academyGrant,
  accountGrant,
  fromAcademy,
  fromAccount,
  withPrivileged,
} from "../../support/services/store.service";
import { logOperatorAction } from "../../operator_roster/services/trail.service";

/*
 * Internal endpoints (expose: false). Callers: identity's authHandler (isOperator,
 * impersonationContext), the Impersonation Middleware in every tenant service
 * (begin/endImpersonatedRequest), the cron (expiry sweep) and a human through Encore's internal
 * tooling (the roster).
 */

// --- Operator Flag ------------------------------------------------------------------------------

export const isOperator = api(
  { expose: false, method: "POST", path: "/internal/support/is-operator" },
  async (req: {
    userId: string;
  }): Promise<{
    operator: boolean;
    capabilities: string[];
    /**
     * Set while the entry is "invited, not yet enrolled" (ISO time it lapses): identity lets an
     * account with no second factor enrol one only inside it (operator-sign-in.ts).
     */
    enrolUntil: string | null;
  }> =>
    guard(async () => {
      if (!req.userId.startsWith("usr_"))
        return { operator: false, capabilities: [], enrolUntil: null };
      const row = await withGlobal(await getOrm(), (em) =>
        em.findOne(OperatorRosterRow, { userId: req.userId as never }),
      );
      return {
        operator: !!row,
        capabilities: row?.capabilities ?? [],
        enrolUntil: row?.enrolUntil ? row.enrolUntil.toISOString() : null,
      };
    }),
);

// --- Impersonation context (authHandler) ------------------------------------------------------

export interface ImpersonationContextWire {
  active: boolean;
  memberUserId: string | null;
  tenantId: string | null;
  actingFor: ActingFor | null;
}

const INACTIVE: ImpersonationContextWire = {
  active: false,
  memberUserId: null,
  tenantId: null,
  actingFor: null,
};

/**
 * What an Impersonation Session may do right now: active only while the session row is active,
 * unexpired, and its grant is still `active` and unexpired (criteria 2.1, 2.3, 2.5). A session
 * found ended by its grant is closed here (rows + Better Auth sessions) on first sight.
 */
export const impersonationContext = api(
  { expose: false, method: "POST", path: "/internal/support/impersonation-context" },
  async (req: { impersonationId: string }): Promise<ImpersonationContextWire> =>
    guard(async () => {
      if (!req.impersonationId.startsWith("ims_")) return INACTIVE;
      const s = await withGlobal(await getOrm(), (em) =>
        em.findOne(ImpersonationSessionRow, { id: req.impersonationId as never }),
      );
      if (!s || s.status !== "active") return INACTIVE;
      const g =
        s.grantKind === "account"
          ? await accountGrant(s.grantId as string)
          : await academyGrant(s.tenantId as string, s.grantId as string);
      const now = new Date();
      const grantLive = !!g && effectiveStatus(g.status, g.expiresAt, now) === "active";
      if (onlySessionExpired(s.expiresAt, grantLive, now)) {
        // The session's own length ran out (a session started from Ops, ACA-2638): only it ends.
        await endOneSession(s.id as string, "expired");
        return INACTIVE;
      }
      if (!grantLive || s.expiresAt.getTime() <= now.getTime()) {
        if (g && g.status === "active" && g.expiresAt.getTime() <= now.getTime())
          await endGrant(g, "expired", null);
        else
          await endSessionsOf(s.grantId as string, g?.status === "revoked" ? "revoked" : "expired");
        return INACTIVE;
      }
      return {
        active: true,
        memberUserId: s.memberUserId as string,
        tenantId: (s.tenantId as string | null) ?? null,
        actingFor: {
          operatorUserID: s.operatorUserId as string,
          grantID: s.grantId as string,
          grantScope: s.grantKind,
          sessionID: s.id as string,
          special: s.special,
          expiresAt: new Date(
            Math.min(s.expiresAt.getTime(), g!.expiresAt.getTime()),
          ).toISOString(),
        },
      };
    }),
);

// --- Requests served in a session (Impersonation Middleware) ----------------------------------

interface BeginRequest {
  service: string;
  endpoint: string;
  method: string;
  path: string;
}

/** Record that a request is about to be served in the caller's Impersonation Session. */
export const beginImpersonatedRequest = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/support/requests/begin",
    tags: ["writes-as-caller"],
  },
  async (req: BeginRequest): Promise<{ requestId: string }> =>
    guard(async () => {
      const a = caller();
      const f = a.actingFor;
      if (!f)
        throw coded.permissionDenied(
          "support_not_impersonation_session",
          "not an impersonation session",
        );
      const requestId = newPublicId("event");
      await withGlobal(await getOrm(), async (em) => {
        em.create(ImpersonationRequestRow, {
          id: requestId as never,
          sessionId: f.sessionID as never,
          grantId: f.grantID as never,
          operatorUserId: f.operatorUserID as never,
          memberUserId: a.userID as never,
          tenantId: (a.tenantID ?? null) as never,
          service: req.service.slice(0, 64),
          endpoint: req.endpoint.slice(0, 128),
          method: req.method.slice(0, 8),
          path: req.path.split("?")[0]!.slice(0, 512),
          outcome: null,
          startedAt: new Date(),
          endedAt: null,
        });
        await em.flush();
      });
      return { requestId };
    }),
);

/**
 * Record the outcome and publish the audit event (operator id, member id, grant id, route,
 * outcome — criterion 4.1) into the academy the request ran in. A publish failure fails this call
 * and so the request (4.5).
 */
export const endImpersonatedRequest = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/support/requests/end",
    tags: ["writes-as-caller"],
  },
  async (req: { requestId: string; outcome: string }): Promise<{ recorded: boolean }> =>
    guard(async () => {
      const a = caller();
      const f = a.actingFor;
      if (!f)
        throw coded.permissionDenied(
          "support_not_impersonation_session",
          "not an impersonation session",
        );
      const outcome = req.outcome.slice(0, 64);
      const row = await withGlobal(await getOrm(), async (em) => {
        const r = await em.findOne(ImpersonationRequestRow, {
          id: req.requestId as never,
          sessionId: f.sessionID as never,
        });
        if (!r) return null;
        r.outcome = outcome;
        r.endedAt = new Date();
        await em.flush();
        return r;
      });
      if (!row) throw coded.notFound("support_request_not_found", "request not found");
      const scopePath = rootPathOf(a.grantedPaths);
      if (a.tenantID && scopePath)
        await recordAudit(a, a.tenantID, {
          action: "support_session.requested",
          scopePath,
          target: {
            type: "support_session",
            id: f.sessionID,
            label: `${row.method} ${row.path}`,
            parent: { type: "support_grant", id: f.grantID },
          },
          changes: [
            { field: "route", after: `${row.service}.${row.endpoint}`, class: "internal" },
            { field: "outcome", after: outcome, class: "internal" },
          ],
          dedupeKey: `support-request:${req.requestId}`,
        });
      return { recorded: true };
    }),
);

// --- Operator roster (criterion 5.1) -----------------------------------------------------------

export interface RosterChange {
  userId: string;
  /** Display name for the operator list (the user's own name). */
  name?: string;
  capabilities?: string[];
  reason: string;
}

/**
 * Who may change the roster: an Operator (outside a session) holding `roster`. A request with NO caller is always
 * refused (ACA-2142): the first operators come from the `OpsBootstrapOperators` secret (ops-bootstrap.ts, applied once on
 * an empty roster), not from an unauthenticated route.
 */
export async function assertRosterAuthority(): Promise<string | null> {
  const a = getAuthData();
  if (!a)
    throw coded.permissionDenied(
      "support_roster_is_changed_by_operator",
      "the roster is changed by an operator with roster",
    );
  const orm = await getOrm();
  if (a.actingFor || a.operator !== true)
    throw coded.permissionDenied(
      "support_roster_is_changed_by_operator",
      "the roster is changed by an operator with roster",
    );
  // Changing the roster is an operator action: it needs the second factor too (criterion 5.3).
  if (!operatorFactorSatisfied(a))
    throw coded.permissionDenied("support_operator_factor_required", OPERATOR_FACTOR_REQUIRED);
  const me = await withGlobal(orm, (em) =>
    em.findOne(OperatorRosterRow, { userId: a.userID as never }),
  );
  if (!me?.capabilities.includes("roster"))
    throw coded.permissionDenied(
      "support_roster_is_changed_by_operator",
      "the roster is changed by an operator with roster",
    );
  return a.userID;
}

/** How long an invited (or reset) operator may enrol a first second factor. */
export const OPERATOR_ENROL_WINDOW_MS = 7 * 86_400_000;

/** A successful flag read is reused for this long, so the invite is not one config call per request. */
const FLAG_CACHE_MS = 5_000;
let flagCache: { on: boolean; at: number } | null = null;

/**
 * Whether passwordless Ops sign-in is switched on (platform flag `identity.operatorSignIn`, ON
 * everywhere with a platform kill switch; ACA-777, ACA-1976), read per call. Inviting an operator by email (an account with no password)
 * is the first half of it, so `inviteOperator` is refused while it is off. Fails closed: an
 * unreadable flag store, or the config answering its defaults, means off and is never remembered.
 * The 7-day enrolment window is NOT gated: identity's enrolment guard stays on whatever the flag
 * says, so an operator added or reset with it off still needs the window to set up a first factor.
 */
async function readOperatorSignInFlag(): Promise<boolean> {
  if (flagCache && Date.now() - flagCache.at < FLAG_CACHE_MS) return flagCache.on;
  try {
    const answer = await config.platformCapabilityFlag({ key: OPERATOR_SIGN_IN_FLAG });
    // The config endpoint answers its catalogue default with source "defaults" when its store is
    // unreadable (it does not throw): that is not a reading. Off here, and never remembered.
    if (answer.source !== "store") return false;
    flagCache = { on: answer.on, at: Date.now() };
    return answer.on;
  } catch (e) {
    warn("support: operator sign-in flag unreadable; treating it as off", {
      error: e instanceof Error ? e.message : String(e),
    });
    return false;
  }
}

/** Where the flag is read; a test switches the feature on in its own process by replacing `read`. */
export const operatorSignInGate = { read: readOperatorSignInFlag };

export const operatorSignInOn = (): Promise<boolean> => operatorSignInGate.read();

/**
 * Put an operator back in "invited, not yet enrolled" after a second operator approved clearing
 * their factors (a roster reset: 7 days; an operator recovery: until the approval's usable window
 * ends): they may enrol a new factor until `until`. False when they are not on the roster.
 */
export async function reopenEnrolment(
  userId: string,
  until = new Date(Date.now() + OPERATOR_ENROL_WINDOW_MS),
): Promise<boolean> {
  return withGlobal(await getOrm(), async (em) => {
    const row = await em.findOne(OperatorRosterRow, { userId: userId as never });
    if (!row) return false;
    row.enrolUntil = until;
    await em.flush();
    return true;
  });
}

/** The operator used Ops with a second factor: enrolment is over (idempotent). */
export async function closeEnrolment(userId: string): Promise<void> {
  await withGlobal(await getOrm(), (em) =>
    em.nativeUpdate(
      OperatorRosterRow,
      { userId: userId as never, enrolUntil: { $ne: null } },
      { enrolUntil: null },
    ),
  );
}

function validCapabilities(caps: string[] | undefined): string[] {
  const list = [...new Set(caps ?? ["support"])];
  if (
    list.length === 0 ||
    list.some((c) => !(OPERATOR_CAPABILITIES as readonly string[]).includes(c))
  )
    throw coded.invalidArgument(
      "support_capabilities_must_be_support_roster_verification",
      `capabilities must be one or more of ${OPERATOR_CAPABILITIES.join(", ")}`,
    );
  return list;
}

/** Add an operator or replace their capabilities; one `operator_roster_changes` row. */
export async function rosterAdd(
  by: string | null,
  req: RosterChange,
): Promise<{ userId: string; capabilities: string[] }> {
  fromPublicId("user", req.userId);
  const capabilities = validCapabilities(req.capabilities);
  const reason = await operatorReason(req.reason);
  if (by && selfLockout(by, req.userId, capabilities))
    throw coded.failedPrecondition(
      "support_you_cannot_remove_roster_from_yourself",
      "you cannot remove roster from yourself",
    );
  const now = new Date();
  await withGlobal(await getOrm(), async (em) => {
    const existing = await em.findOne(OperatorRosterRow, { userId: req.userId as never });
    if (existing) {
      existing.capabilities = capabilities;
      if (req.name) existing.name = req.name;
    } else
      em.create(OperatorRosterRow, {
        userId: req.userId as never,
        name: req.name ?? "",
        capabilities,
        addedBy: by as never,
        addedAt: now,
        // Invited, not yet enrolled: the new operator may set up a first factor for 7 days.
        enrolUntil: new Date(now.getTime() + OPERATOR_ENROL_WINDOW_MS),
      });
    em.create(OperatorRosterChangeRow, {
      id: newPublicId("event") as never,
      userId: req.userId as never,
      change: existing ? "changed" : "added",
      capabilities,
      changedBy: by as never,
      reason,
      changedAt: now,
    });
    await em.flush();
  });
  return { userId: req.userId, capabilities };
}

/** Take an operator off the roster and end their open sessions. */
export async function rosterRemove(
  by: string | null,
  req: RosterChange,
): Promise<{ removed: boolean }> {
  const reason = await operatorReason(req.reason);
  if (by && selfLockout(by, req.userId, null))
    throw coded.failedPrecondition(
      "support_you_cannot_remove_yourself_from_roster",
      "you cannot remove yourself from the roster",
    );
  const removed = await withGlobal(await getOrm(), async (em) => {
    const row = await em.findOne(OperatorRosterRow, { userId: req.userId as never });
    if (!row) return false;
    em.remove(row);
    em.create(OperatorRosterChangeRow, {
      id: newPublicId("event") as never,
      userId: req.userId as never,
      change: "removed",
      capabilities: row.capabilities,
      changedBy: by as never,
      reason,
      changedAt: new Date(),
    });
    await em.flush();
    return true;
  });
  // End the removed operator's open sessions: power ends with the roster entry.
  if (removed) {
    const open = await withGlobal(await getOrm(), (em) =>
      em.find(ImpersonationSessionRow, {
        operatorUserId: req.userId as never,
        status: "active",
      }),
    );
    for (const g of new Set(open.map((s) => s.grantId as string)))
      await endSessionsOf(g, "operator_removed");
  }
  return { removed };
}

export const addOperator = api(
  { expose: false, method: "POST", path: "/internal/support/roster/add" },
  async (req: RosterChange): Promise<{ userId: string; capabilities: string[] }> =>
    guard(async () => rosterAdd(await assertRosterAuthority(), req)),
);

export const removeOperator = api(
  { expose: false, method: "POST", path: "/internal/support/roster/remove" },
  async (req: RosterChange): Promise<{ removed: boolean }> =>
    guard(async () => rosterRemove(await assertRosterAuthority(), req)),
);

/**
 * One user's roster capabilities (empty when not on the roster). The verification review console
 * calls it to require `verification_review` (backlog 17.5): the Operator Flag alone is not enough.
 */
export const operatorCapabilities = api(
  { expose: false, method: "POST", path: "/internal/support/roster/capabilities" },
  async (req: { userId: string }): Promise<{ capabilities: string[] }> =>
    guard(async () => {
      const row = await withGlobal(await getOrm(), (em) =>
        em.findOne(OperatorRosterRow, { userId: req.userId as never }),
      );
      return { capabilities: row?.capabilities ?? [] };
    }),
);

/*
 * The operator trail, for the other services that hold operator writes: settings (platform-scope
 * values) and verification (review decisions) record theirs here, so every operator write is in
 * one trail. The caller's own AuthData is the actor and must carry operator authority (Operator
 * Flag, second factor, live operator session): nothing else can write a trail row. `tenantId`
 * is the academy the owning service already resolved, never client input.
 */
export interface RecordOperatorActionRequest {
  tenantId: string | null;
  action: string;
  body: string;
  key?: string;
  /** Already masked by the owning service where the key is sensitive. */
  before?: unknown;
  after?: unknown;
}

const TRAIL_BODY_MAX = OPERATOR_REASON_MAX_BOUNDS.max + 600;

export const recordOperatorAction = api(
  { expose: false, auth: true, method: "POST", path: "/internal/support/trail/record" },
  async (req: RecordOperatorActionRequest): Promise<{ recorded: boolean }> =>
    guard(async () => {
      const a = caller();
      requireOperatorFlag(a);
      // Room for the longest operator reason the platform allows (`ops.reason.maxLength`, up to
      // 2000) plus the caller's key / selector prefix (settings: "<key> @ <selector> — <reason>").
      if (
        !/^[a-z][a-z0-9_.]{2,80}$/.test(req.action) ||
        !req.body.trim() ||
        req.body.length > TRAIL_BODY_MAX
      )
        throw coded.invalidArgument("support_trail_entry_invalid", "not a trail entry");
      await logOperatorAction(
        a,
        req.tenantId,
        req.action,
        req.body.trim(),
        req.key ? { key: req.key, before: req.before, after: req.after } : undefined,
      );
      return { recorded: true };
    }),
);

/**
 * How many trail rows of one action the CALLER wrote since a time: verification's "Your openings
 * today" on the requirement reviews board (ACA-2444) counts `requirement.document_opened` since
 * 00:00 UTC. The caller's own rows only (their AuthData is the operator), never another
 * operator's; the same operator authority as writing a row.
 */
export const operatorActionCount = api(
  { expose: false, auth: true, method: "POST", path: "/internal/support/trail/count" },
  async (req: { action: string; since: string }): Promise<{ count: number }> =>
    guard(async () => {
      const a = caller();
      requireOperatorFlag(a);
      const since = Date.parse(req.since);
      if (!/^[a-z][a-z0-9_.]{2,80}$/.test(req.action) || !Number.isFinite(since))
        throw coded.invalidArgument("support_trail_entry_invalid", "not a trail entry");
      const count = await withGlobal(await getOrm(), (em) =>
        em.count(OperatorTenantLogRow, {
          kind: "action",
          action: req.action,
          operatorUserId: a.userID as never,
          createdAt: { $gte: new Date(since) },
        }),
      );
      return { count };
    }),
);

/**
 * The operator trail for work that runs unattended ON BEHALF of an operator who set it up: the website
 * service's scheduled page publish (a cron has no session, so `recordOperatorAction` cannot be used).
 * Only for a user who is on the roster (anyone else records nothing), only a platform-wide entry
 * (`tenantId` is always null here), and the action must be a `website.` one: this is not a general
 * way to write a trail row as someone else. The row says in its body that a schedule ran it.
 */
export const recordScheduledOperatorAction = api(
  { expose: false, method: "POST", path: "/internal/support/trail/record-scheduled" },
  async (req: {
    operatorUserId: string;
    action: string;
    body: string;
    key?: string;
  }): Promise<{ recorded: boolean }> =>
    guard(async () => {
      if (
        !/^website\.[a-z][a-z0-9_.]{2,70}$/.test(req.action) ||
        !req.body.trim() ||
        req.body.length > 1900
      )
        throw coded.invalidArgument("support_trail_entry_invalid", "not a trail entry");
      if (!req.operatorUserId.startsWith("usr_")) return { recorded: false };
      const row = await withGlobal(await getOrm(), (em) =>
        em.findOne(OperatorRosterRow, { userId: req.operatorUserId as never }),
      );
      if (!row) return { recorded: false };
      await logOperatorAction(
        { userID: req.operatorUserId, displayName: row.name || "Operator" },
        null,
        req.action,
        `${req.body.trim()} (run by the schedule this operator set)`,
        req.key ? { key: req.key } : undefined,
      );
      return { recorded: true };
    }),
);

/** The ways an operator may confirm it's them (never the emailed code), as the trail words them. */
const STEP_UP_WAYS: Readonly<Record<string, string>> = {
  totp: "an authenticator code",
  backup_code: "a backup code",
  passkey: "a passkey",
};

/**
 * ACA-2769: an operator confirmed it's them ("Confirm it's you" in Ops, or unlocking it): one
 * `operator.step_up` row in the operator trail, platform-wide (an Ops session has no academy), with
 * the way only. Called by identity right after the factor was proved, with the operator's own
 * AuthData. Asks the roster, not the operator authority: the request that unlocks an idle-locked
 * Ops session still carries the locked state it came in with. Anyone off the roster, an
 * Impersonation Session or an unknown way records nothing.
 */
export const recordOperatorStepUp = api(
  { expose: false, auth: true, method: "POST", path: "/internal/support/trail/step-up" },
  async (req: { factor: string }): Promise<{ recorded: boolean }> =>
    guard(async () => {
      const a = caller();
      const way = STEP_UP_WAYS[req.factor];
      if (!way || a.actingFor) return { recorded: false };
      const roster = await isOperator({ userId: a.userID });
      if (!roster.operator) return { recorded: false };
      await logOperatorAction(a, null, "operator.step_up", `Confirmed it's them with ${way}.`);
      return { recorded: true };
    }),
);

/** A well-formed `usr_…` id as the rows hold it, or null. */
function userIdOf(raw: string) {
  try {
    return toPublicId("user", fromPublicId("user", raw));
  } catch {
    return null;
  }
}

/** ACA-2772: an operator's own account changes, as the trail words them (identity account-events.ts). */
export const ACCOUNT_CHANGE_WORDS: Readonly<Record<string, string>> = {
  "password.changed": "changed their password",
  "sign_in.new_country": "signed in from a new country",
  "totp.enabled": "turned on an authenticator app",
  "totp.disabled": "turned off their authenticator app",
  "passkey.added": "added a passkey",
  "passkey.removed": "removed a passkey",
  "backup_codes.regenerated": "made new backup codes",
  "email.changed": "changed their email address",
  "session.revoked": "signed out a session",
  "recovery.started": "asked for account recovery",
  "recovery.finished": "finished account recovery",
};

/**
 * ACA-2772: a change to an operator's OWN account (a password, a factor, a session, recovery): one
 * `operator.account_change` row in the operator trail, platform-wide, with the change's words only
 * (never a factor, a code, an address, a device or a place). Called by identity's account-change
 * dispatcher, which runs where there is no AuthData (Better Auth's own routes), so like the
 * scheduled trail above it names the operator and asks the roster: anyone off it, or a change not in
 * the list, records nothing. It writes a row ABOUT the named operator's own account, never an action
 * taken on someone else.
 */
export const recordOperatorAccountChange = api(
  { expose: false, method: "POST", path: "/internal/support/trail/account-change" },
  async (req: { operatorUserId: string; event: string }): Promise<{ recorded: boolean }> =>
    guard(async () => {
      const words = Object.hasOwn(ACCOUNT_CHANGE_WORDS, req.event)
        ? ACCOUNT_CHANGE_WORDS[req.event]
        : undefined;
      if (!words) return { recorded: false };
      const userId = userIdOf(req.operatorUserId);
      if (!userId) return { recorded: false };
      const row = await withGlobal(await getOrm(), (em) =>
        em.findOne(OperatorRosterRow, { userId }),
      );
      if (!row) return { recorded: false };
      await logOperatorAction(
        { userID: userId, displayName: row.name || "Operator" },
        null,
        "operator.account_change",
        `Their own account: ${words}.`,
        { key: req.event },
      );
      return { recorded: true };
    }),
);

export const listOperators = api(
  { expose: false, method: "POST", path: "/internal/support/roster/list" },
  async (): Promise<{ operators: { userId: string; name: string; capabilities: string[] }[] }> =>
    guard(async () => {
      const rows = await withGlobal(await getOrm(), (em) =>
        em.find(OperatorRosterRow, {}, { orderBy: { addedAt: "asc" } }),
      );
      return {
        operators: rows.map((r) => ({
          userId: r.userId as string,
          name: r.name,
          capabilities: r.capabilities,
        })),
      };
    }),
);

/**
 * `POST /dev/support/roster` — LOCAL ONLY (lib/dev-only.ts; `not_found` anywhere but Encore's
 * local cloud). Puts a user on the roster with `support` so the operator step-up gate can be
 * exercised end to end (apps/e2e/src/__tests__/api/scenarios/support.test.ts). No caller session on purpose:
 * identity caches the Operator Flag per user for a minute, so the user joins before making any
 * authenticated call (the id comes from `POST /dev/sign-in`). Grants no second factor: the
 * operator still has to sign in with TOTP, a backup code or a passkey.
 */
export const devAddOperator = api(
  // Public on purpose (local tooling, like /dev/sign-in). Outside local it is a 404.
  { expose: true, sensitive: true, auth: false, method: "POST", path: "/dev/support/roster" },
  async (req: {
    userId: string;
    /** Default `support`; tests of other operator surfaces ask for theirs (verification_review). */
    capabilities?: string[];
  }): Promise<{ userId: string; capabilities: string[] }> =>
    guard(async () => {
      if (!localDevOnly(appMeta().environment))
        throw coded.notFound("support_not_found", "not found");
      fromPublicId("user", req.userId);
      const capabilities = validCapabilities(req.capabilities);
      await withGlobal(await getOrm(), async (em) => {
        if (await em.findOne(OperatorRosterRow, { userId: req.userId as never })) return;
        const now = new Date();
        em.create(OperatorRosterRow, {
          userId: req.userId as never,
          name: "",
          capabilities,
          addedBy: null,
          addedAt: now,
          // Local only: the dev operator may enrol a factor (or use POST /dev/sign-in's).
          enrolUntil: new Date(now.getTime() + OPERATOR_ENROL_WINDOW_MS),
        });
        em.create(OperatorRosterChangeRow, {
          id: newPublicId("event") as never,
          userId: req.userId as never,
          change: "added",
          capabilities,
          changedBy: null,
          reason: "local e2e operator (POST /dev/support/roster)",
          changedAt: now,
        });
        await em.flush();
      });
      return { userId: req.userId, capabilities };
    }),
);

// --- Expiry sweep (criterion 2.1) --------------------------------------------------------------

export const expirySweep = api(
  { expose: false, method: "POST", path: "/internal/support/expiry-sweep" },
  async (): Promise<{ expired: number }> =>
    guard(async () => {
      const now = new Date();
      const orm = await getOrm();
      const accounts = await withGlobal(orm, (em) =>
        em.find(AccountGrantRow, { status: "active", expiresAt: { $lte: now } }, { limit: 500 }),
      );
      const academies = await withPrivileged((em) =>
        em.find(
          SupportGrantRow,
          { status: "active", expiresAt: { $lte: now } },
          { limit: 500, filters: { tenant: false } },
        ),
      );
      let expired = 0;
      for (const g of [...accounts.map(fromAccount), ...academies.map(fromAcademy)])
        if (await endGrant(g, "expired", null)) expired++;
      return { expired };
    }),
);
