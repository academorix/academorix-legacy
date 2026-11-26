import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { appMeta } from "encore.dev";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";

import type { AuthData } from "../../lib/auth-data";
import { tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { iam, identity } from "~encore/clients";

import {
  badgeOf,
  appealRefusal,
  evaluatePolicy,
  isPurpose,
  isTerminal,
  MAX_ATTEMPTS,
  REQUESTABLE_PURPOSES,
  returnUrlAllowed,
  type CaseStatus,
  type Purpose,
  type Reason,
} from "./domain";
import {
  VerificationAttemptRow,
  VerificationCaseRow,
  VerificationConsentRow,
  VerificationReviewRow,
  type VerificationCaseEntity,
} from "./entities";
import { getOrm } from "./orm";
import { ProviderSetupError } from "./providers/didit";
import { activeKybProvider, activeKycProvider } from "./providers/registry";

/*
 * Verification, the subject's side (backlog 17.4). Tenant and subject come from AuthData only:
 *
 *   POST /verification/cases               open (or reuse) my case for a purpose, under the policy
 *   GET  /verification/cases/:id           status + safe next step (subject, or owner / admin)
 *   POST /verification/cases/:id/consent   record the notice I accepted (required before a session)
 *   POST /verification/cases/:id/sessions  start a provider session; returns the launch URL
 *   POST /verification/cases/:id/appeal    ask a reviewer to look again at a rejection (once, 30 days)
 *
 * The reviewer's side (platform operators) is review.ts.
 *
 * Provider results arrive through the signed webhook (webhook.ts). 17.6 adds:
 *
 *   POST /verification/requests            owner / admin asks a member to verify
 *   GET  /verification/badges              verified yes / no for members (display only)
 *   GET  /verification/mine                my own checks in this academy (to consent and start)
 */

export interface VerificationCaseWire {
  id: string;
  purpose: string;
  status: CaseStatus;
  /** A safe reason code, never provider detail. */
  reason: Reason | null;
  policyVersion: string;
  attempts: number;
  attemptsLeft: number;
  consented: boolean;
  createdAt: string;
  verifiedAt: string | null;
}

const LOCALES = ["en", "ar", "ru"];
const NOTICE_VERSION = /^[A-Za-z0-9._-]{1,40}$/;

/** The academy's root ltree label from any granted path. */
export const rootPathOf = (paths: readonly string[]): string | null =>
  [...new Set(paths.map((p) => p.split(".")[0]!).filter(Boolean))].sort()[0] ?? null;

export const roleKeys = (a: Pick<AuthData, "grants">): string[] =>
  a.grants.map((g) => g.role).filter((r): r is string => !!r);

export const seesAll = (a: Pick<AuthData, "grants">): boolean =>
  roleKeys(a).some((r) => r === "owner" || r === "admin");

/** Who consents, starts and appeals: the person themself; for a business (KYB) case an owner / admin. */
const actsFor = (a: AuthData, c: VerificationCaseEntity): boolean =>
  c.subjectKind === "organization" ? seesAll(a) : (c.subjectUserId as string | null) === a.userID;

export async function wire(
  em: Parameters<Parameters<typeof withTenant>[2]>[0],
  c: VerificationCaseEntity,
): Promise<VerificationCaseWire> {
  const attempts = await em.count(VerificationAttemptRow, { caseId: c.id as never });
  const consented =
    (await em.count(VerificationConsentRow, { caseId: c.id as never, withdrawnAt: null })) > 0;
  return {
    id: c.id as string,
    purpose: c.purpose,
    status: c.status as CaseStatus,
    reason: (c.reason as Reason | null) ?? null,
    policyVersion: c.policyVersion,
    attempts,
    attemptsLeft: Math.max(0, c.attemptAllowance - attempts),
    consented,
    createdAt: c.createdAt.toISOString(),
    verifiedAt: c.verifiedAt?.toISOString() ?? null,
  };
}

/** A case the caller may see: their own, or any in the academy for an owner / admin; else not_found. */
/**
 * Authorise a subject's write before the idempotency helper (C-37): a replay never runs the
 * callback. The case must be one the caller sees, and they must be the person being verified
 * (the subject of a case never changes).
 */
async function asSubject(
  a: AuthData & { tenantID: string },
  id: string,
  code:
    | "verification_only_person_being_verified_can_consent"
    | "verification_only_person_being_verified_can_start"
    | "verification_only_person_being_verified_can_appeal",
  message: string,
): Promise<void> {
  const c = await withTenant(await getOrm(), a, (em) => loadCase(em, a, id));
  if (!actsFor(a, c)) throw coded.permissionDenied(code, message);
}

async function loadCase(
  em: Parameters<Parameters<typeof withTenant>[2]>[0],
  a: AuthData,
  id: string,
): Promise<VerificationCaseEntity> {
  try {
    fromPublicId("verificationCase", id);
  } catch {
    throw coded.invalidArgument(
      "verification_not_verification_case_id",
      "not a verification case id",
    );
  }
  const c = await em.findOne(VerificationCaseRow, { id: id as never });
  if (!c || (!seesAll(a) && (c.subjectUserId as string | null) !== a.userID))
    throw coded.notFound("verification_case_not_found", "verification case not found");
  return c;
}

interface OpenCaseRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** staff_onboarding | guardian_step_up | tenant_admin */
  purpose: string;
  /** ISO 3166-1 alpha-2 country of the document, as claimed. */
  country?: string;
}

export const openCase = api(
  { expose: true, auth: true, method: "POST", path: "/verification/cases" },
  async (req: OpenCaseRequest): Promise<VerificationCaseWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isPurpose(req.purpose))
        throw coded.invalidArgument("verification_unknown_purpose", "unknown purpose");
      if (req.country !== undefined && !/^[A-Z]{2}$/.test(req.country))
        throw coded.invalidArgument(
          "verification_country_must_be_iso_3166_1",
          "country must be an ISO 3166-1 alpha-2 code",
        );
      const rootPath = rootPathOf(a.grantedPaths);
      if (!rootPath)
        throw coded.failedPrecondition(
          "verification_academy_has_no_root_scope",
          "the academy has no root scope",
        );
      // The caller is a signed-in adult; a minor never holds a session (guardian-led flow, 17.6).
      const decision = evaluatePolicy({
        purpose: req.purpose,
        roles: roleKeys(a),
        subjectIsMinor: false,
        country: req.country ?? null,
      });
      if (!decision.allowed)
        throw coded.failedPrecondition(
          "verification_is_not_available",
          `verification is not available (${decision.code})`,
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `openCase:${a.userID}`,
          key: req.idempotencyKey,
        },
        () =>
          openOrReuse(a, {
            subjectUserId: a.userID,
            purpose: req.purpose as Purpose,
            country: req.country ?? null,
            policyVersion: decision.version,
            rootPath,
            idempotencyKey: req.idempotencyKey,
          }),
      );
    }),
);

/** Reuse the subject's open case for the purpose, or open one (audited). */
export async function openOrReuse(
  a: AuthData & { tenantID: string },
  o: {
    subjectUserId: string;
    purpose: Purpose;
    country: string | null;
    policyVersion: string;
    rootPath: string;
    idempotencyKey: string;
  },
): Promise<VerificationCaseWire> {
  const result = await withTenant(await getOrm(), a, async (em) => {
    const open = await em.findOne(VerificationCaseRow, {
      subjectUserId: o.subjectUserId as never,
      purpose: o.purpose,
      status: { $nin: ["verified", "rejected", "expired", "cancelled"] },
    });
    if (open) return { c: open, created: false };
    const now = new Date();
    const c = em.create(VerificationCaseRow, {
      id: newPublicId("verificationCase") as never,
      tenantId: a.tenantID as never,
      subjectKind: "individual",
      subjectUserId: o.subjectUserId as never,
      purpose: o.purpose,
      country: o.country,
      rootPath: o.rootPath,
      policyVersion: o.policyVersion,
      status: "not_started",
      reason: null,
      requestedBy: a.userID as never,
      createdAt: now,
      updatedAt: now,
      verifiedAt: null,
      expiresAt: null,
      attemptAllowance: MAX_ATTEMPTS,
      escalatedAt: null,
    });
    await em.flush();
    return { c, created: true };
  });
  if (result.created)
    await recordAudit(a, a.tenantID, {
      action: "verification_case.opened",
      scopePath: o.rootPath,
      target: { type: "verification_case", id: result.c.id as string },
      changes: [
        { field: "purpose", after: o.purpose, class: "public" },
        { field: "policy_version", after: o.policyVersion, class: "public" },
        ...(o.subjectUserId !== a.userID
          ? [{ field: "subject_user_id", after: o.subjectUserId, class: "public" as const }]
          : []),
      ],
      idempotencyKey: o.idempotencyKey,
    });
  return withTenant(await getOrm(), a, (em) => wire(em, result.c));
}

interface RequestCheckRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The member asked to verify (usr_…). */
  subjectUserId: string;
  /** staff_onboarding | guardian_step_up */
  purpose: string;
}

/**
 * An owner / admin asks a member to verify (17.6: staff onboarding check, guardian step-up). The
 * policy runs on the member's own grants from iam, never on client input; the member still
 * consents and starts the session themselves.
 */
export const requestCheck = api(
  { expose: true, auth: true, method: "POST", path: "/verification/requests" },
  async (req: RequestCheckRequest): Promise<VerificationCaseWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!seesAll(a))
        throw coded.permissionDenied(
          "verification_only_owner_or_admin_can_request",
          "only an owner or admin can request a check",
        );
      if (!REQUESTABLE_PURPOSES.includes(req.purpose as Purpose))
        throw coded.invalidArgument(
          "verification_this_purpose_cannot_be_requested",
          "this purpose cannot be requested for someone else",
        );
      try {
        fromPublicId("user", req.subjectUserId);
      } catch {
        throw coded.invalidArgument("verification_not_user_id", "not a user id");
      }
      const rootPath = rootPathOf(a.grantedPaths);
      if (!rootPath)
        throw coded.failedPrecondition(
          "verification_academy_has_no_root_scope",
          "the academy has no root scope",
        );
      const subject = await iam.resolve({ userID: req.subjectUserId, tenantID: a.tenantID });
      // No grant here = not a member of this academy: not_found, no existence leak.
      if (subject.grants.length === 0)
        throw coded.notFound("verification_member_not_found", "member not found");
      const decision = evaluatePolicy({
        purpose: req.purpose as Purpose,
        roles: roleKeys(subject),
        // shortcut: minors hold no staff grants and are not account holders today; check the
        // person's DOB here once guardian-led flows (athlete subject) exist.
        subjectIsMinor: false,
        country: null,
      });
      if (!decision.allowed)
        throw coded.failedPrecondition(
          "verification_is_not_available",
          `verification is not available (${decision.code})`,
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `requestCheck:${req.subjectUserId}`,
          key: req.idempotencyKey,
        },
        () =>
          openOrReuse(a, {
            subjectUserId: req.subjectUserId,
            purpose: req.purpose as Purpose,
            country: null,
            policyVersion: decision.version,
            rootPath,
            idempotencyKey: req.idempotencyKey,
          }),
      );
    }),
);

interface BadgesRequest {
  /** Comma-separated user ids (usr_…), at most 100. */
  userIds: Query<"userIds">;
}

export interface VerificationBadgeWire {
  userId: string;
  verified: boolean;
  verifiedAt: string | null;
}

/**
 * Verified badges for members of the caller's academy (17.6; 16.6 adds UAE PASS SOP2/3, whose
 * `verifiedAt` is null). Only yes / no + when: no purpose,
 * reason or provider detail. Display only — a badge never grants access.
 */
export const badges = api(
  { expose: true, auth: true, method: "GET", path: "/verification/badges" },
  async (req: BadgesRequest): Promise<{ items: VerificationBadgeWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [
        ...new Set(
          req.userIds
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      ];
      if (ids.length > 100)
        throw coded.invalidArgument("verification_at_most_100_user_ids", "at most 100 user ids");
      for (const id of ids)
        try {
          fromPublicId("user", id);
        } catch {
          throw coded.invalidArgument("verification_not_user_id", "not a user id");
        }
      if (ids.length === 0) return { items: [] };
      // 16.6: a UAE PASS-verified identity (SOP2/3) earns the same badge; ids only, never the idn.
      const uaePass = new Set(
        (await identity.verifiedUsers({ userIds: ids, tenantId: a.tenantID })).verifiedUserIds,
      );
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(VerificationCaseRow, {
          subjectKind: "individual",
          subjectUserId: { $in: ids as never[] },
          status: "verified",
        });
        const now = new Date();
        return {
          items: ids.map((userId) => {
            const at = badgeOf(
              rows.filter((r) => (r.subjectUserId as string | null) === userId),
              now,
            );
            return {
              userId,
              verified: at !== null || uaePass.has(userId),
              verifiedAt: at?.toISOString() ?? null,
            };
          }),
        };
      });
    }),
);

/**
 * `GET /verification/mine` (17.6): the caller's own identity checks in the active academy —
 * what an admin asked of them (staff onboarding, guardian step-up) and their part in the
 * academy's business check — newest first, so they can consent and start each one.
 */
export const myCases = api(
  { expose: true, auth: true, method: "GET", path: "/verification/mine" },
  async (): Promise<{ items: VerificationCaseWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(
          VerificationCaseRow,
          { subjectKind: "individual", subjectUserId: a.userID as never },
          { orderBy: { createdAt: "desc" }, limit: 20 },
        );
        return { items: await Promise.all(rows.map((c) => wire(em, c))) };
      });
    }),
);

export const getCase = api(
  { expose: true, auth: true, method: "GET", path: "/verification/cases/:id" },
  async (req: { id: string }): Promise<VerificationCaseWire> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => wire(em, await loadCase(em, a, req.id)));
    }),
);

interface ConsentRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  /** The notice text version the person saw (from the client's i18n bundle). */
  noticeVersion: string;
  locale: string;
}

export const recordConsent = api(
  { expose: true, auth: true, method: "POST", path: "/verification/cases/:id/consent" },
  async (req: ConsentRequest): Promise<VerificationCaseWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!NOTICE_VERSION.test(req.noticeVersion))
        throw coded.invalidArgument(
          "verification_noticeversion_is_malformed",
          "noticeVersion is malformed",
        );
      if (!LOCALES.includes(req.locale))
        throw coded.invalidArgument("verification_unsupported_locale", "unsupported locale");
      await asSubject(
        a,
        req.id,
        "verification_only_person_being_verified_can_consent",
        "only the person being verified can consent",
      );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `consent:${req.id}`,
          key: req.idempotencyKey,
        },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            // Only the subject consents to their own check (authorised above).
            const c = await loadCase(em, a, req.id);
            if (isTerminal(c.status as CaseStatus))
              throw coded.failedPrecondition(
                "verification_this_case_is_closed",
                "this case is closed",
              );
            em.create(VerificationConsentRow, {
              id: newPublicId("verificationConsent") as never,
              tenantId: a.tenantID as never,
              caseId: c.id as never,
              subjectUserId: a.userID as never,
              purpose: c.purpose,
              noticeVersion: req.noticeVersion,
              locale: req.locale,
              recordedAt: new Date(),
              withdrawnAt: null,
            });
            await em.flush();
            return wire(em, c);
          }),
      );
    }),
);

interface SessionRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  locale: string;
  /** Where the provider sends the person afterwards (https; loopback http outside production). */
  returnUrl?: string;
}

export interface SessionWire {
  attemptId: string;
  /** Short-lived URL the client opens; never stored beyond this response. */
  launchUrl: string;
}

/**
 * What the person is told when the provider can't start a session (exported for tests): a set-up
 * fault is `failed_precondition` with a sentence the console shows as is; anything else is a
 * transient `unavailable`.
 */
export function sessionFailure(e: unknown): APIError {
  if (e instanceof ProviderSetupError)
    return coded.failedPrecondition(
      "verification_identity_checks_are_not_set_up_on",
      "Identity checks aren't set up on this environment yet. Ask Academorix support to finish the set-up.",
    );
  return APIError.unavailable(
    "The verification service didn't answer. Try again in a few minutes.",
  );
}

export const createSession = api(
  { expose: true, auth: true, method: "POST", path: "/verification/cases/:id/sessions" },
  async (req: SessionRequest): Promise<SessionWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!LOCALES.includes(req.locale))
        throw coded.invalidArgument("verification_unsupported_locale", "unsupported locale");
      const production = appMeta().environment.type === "production";
      if (req.returnUrl !== undefined && !returnUrlAllowed(req.returnUrl, production))
        throw coded.invalidArgument(
          "verification_returnurl_must_be_https_or_http",
          "returnUrl must be https (or http://localhost outside production)",
        );
      await asSubject(
        a,
        req.id,
        "verification_only_person_being_verified_can_start",
        "only the person being verified can start the check",
      );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `session:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const c = await withTenant(orm, a, async (em) => {
            const row = await loadCase(em, a, req.id);
            if (isTerminal(row.status as CaseStatus))
              throw coded.failedPrecondition(
                "verification_this_case_is_closed",
                "this case is closed",
              );
            const consented =
              (await em.count(VerificationConsentRow, {
                caseId: row.id as never,
                withdrawnAt: null,
              })) > 0;
            if (!consented)
              throw coded.failedPrecondition(
                "verification_consent_is_required_first",
                "consent is required first",
              );
            const n = await em.count(VerificationAttemptRow, { caseId: row.id as never });
            if (n >= row.attemptAllowance)
              throw coded.failedPrecondition(
                "verification_attempt_limit_reached_ask_reviewer",
                "attempt limit reached; ask a reviewer to reopen",
              );
            return {
              id: row.id as string,
              attemptNo: n + 1,
              org: row.subjectKind === "organization",
            };
          });
          // Per-provider kill switch (17.7): checked before any provider call.
          const provider = c.org ? await activeKybProvider() : await activeKycProvider();
          if (!provider)
            throw coded.failedPrecondition(
              "verification_identity_verification_is_switched_off",
              "identity verification is switched off for now; try again later",
            );
          // Provider call outside the DB transaction (no network inside a tx). The correlation
          // carries our ids only; the webhook uses it to find the tenant, then checks the attempt.
          const session = await provider
            .createSession({
              correlation: `${a.tenantID}:${c.id}`,
              locale: req.locale,
              returnUrl: req.returnUrl ?? null,
            })
            .catch((e: unknown) => {
              // Backlog S8: the cause was swallowed (an `unavailable` answer is never logged) and
              // the console read the code as "couldn't reach the server". Log the reason (no
              // personal data: our case id and the provider's status only) and tell a set-up
              // fault from an outage.
              const reason = e instanceof Error ? e.message : "unknown";
              warn("verification: provider session failed", { caseId: c.id, org: c.org, reason });
              throw sessionFailure(e);
            });
          return withTenant(orm, a, async (em) => {
            const now = new Date();
            const attemptId = newPublicId("verificationAttempt");
            em.create(VerificationAttemptRow, {
              id: attemptId as never,
              tenantId: a.tenantID as never,
              caseId: c.id as never,
              attemptNo: c.attemptNo,
              provider: provider.key,
              providerSessionId: session.sessionId,
              result: null,
              reason: null,
              createdAt: now,
              completedAt: null,
            });
            const row = await em.findOneOrFail(VerificationCaseRow, { id: c.id as never });
            if (row.status === "not_started") row.status = "session_created";
            row.updatedAt = now;
            await em.flush();
            return { attemptId, launchUrl: session.launchUrl };
          });
        },
      );
    }),
);

/**
 * The subject asks a reviewer to look again at a rejection: once per case, within
 * APPEAL_WINDOW_DAYS. No free text (it would be unreviewed personal data); the case goes back to
 * `needs_review` and into the reviewer queue.
 */
export const appealCase = api(
  { expose: true, auth: true, method: "POST", path: "/verification/cases/:id/appeal" },
  async (req: {
    id: string;
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<VerificationCaseWire> =>
    guard(async () => {
      const a = tenantCaller();
      await asSubject(
        a,
        req.id,
        "verification_only_person_being_verified_can_appeal",
        "only the person being verified can appeal",
      );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `appeal:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
            const c = await loadCase(em, a, req.id);
            const appeals = await em.count(VerificationReviewRow, {
              caseId: c.id as never,
              action: "appeal",
            });
            const refusal = appealRefusal(c.status as CaseStatus, c.updatedAt, appeals);
            if (refusal)
              throw coded.failedPrecondition(
                "verification_appeal_not_available",
                `appeal not available (${refusal})`,
              );
            const now = new Date();
            em.create(VerificationReviewRow, {
              id: newPublicId("verificationReview") as never,
              tenantId: a.tenantID as never,
              caseId: c.id as never,
              actorUserId: a.userID as never,
              actorKind: "subject",
              action: "appeal",
              reasonCode: null,
              notes: null,
              statusBefore: c.status,
              statusAfter: "needs_review",
              policyVersion: c.policyVersion,
              decidedAt: now,
            });
            c.status = "needs_review";
            c.reason = "manual_review_required";
            c.updatedAt = now;
            await em.flush();
            return { c, wire: await wire(em, c) };
          });
          await recordAudit(a, a.tenantID, {
            action: "verification_case.appealed",
            scopePath: out.c.rootPath,
            target: { type: "verification_case", id: out.c.id as string },
            changes: [
              { field: "status", before: "rejected", after: "needs_review", class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return out.wire;
        },
      );
    }),
);
