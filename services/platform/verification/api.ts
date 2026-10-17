import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";

import type { AuthData } from "../../lib/auth-data";
import { tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import {
  appealRefusal,
  evaluatePolicy,
  isPurpose,
  isTerminal,
  MAX_ATTEMPTS,
  type CaseStatus,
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
import { kycProvider } from "./providers/registry";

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
 * Provider results arrive through the signed webhook (webhook.ts). Starting a check on behalf of
 * another person (staff onboarding by an admin, guardian step-up) is 17.6.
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

const roleKeys = (a: Pick<AuthData, "grants">): string[] =>
  a.grants.map((g) => g.role).filter((r): r is string => !!r);

const seesAll = (a: Pick<AuthData, "grants">): boolean =>
  roleKeys(a).some((r) => r === "owner" || r === "admin");

async function wire(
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
async function loadCase(
  em: Parameters<Parameters<typeof withTenant>[2]>[0],
  a: AuthData,
  id: string,
): Promise<VerificationCaseEntity> {
  try {
    fromPublicId("verificationCase", id);
  } catch {
    throw APIError.invalidArgument("not a verification case id");
  }
  const c = await em.findOne(VerificationCaseRow, { id: id as never });
  if (!c || (!seesAll(a) && (c.subjectUserId as string | null) !== a.userID))
    throw APIError.notFound("verification case not found");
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
      if (!isPurpose(req.purpose)) throw APIError.invalidArgument("unknown purpose");
      if (req.country !== undefined && !/^[A-Z]{2}$/.test(req.country))
        throw APIError.invalidArgument("country must be an ISO 3166-1 alpha-2 code");
      const rootPath = rootPathOf(a.grantedPaths);
      if (!rootPath) throw APIError.failedPrecondition("the academy has no root scope");
      // The caller is a signed-in adult; a minor never holds a session (guardian-led flow, 17.6).
      const decision = evaluatePolicy({
        purpose: req.purpose,
        roles: roleKeys(a),
        subjectIsMinor: false,
        country: req.country ?? null,
      });
      if (!decision.allowed)
        throw APIError.failedPrecondition(`verification is not available (${decision.code})`);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: `openCase:${a.userID}`, key: req.idempotencyKey },
        async () => {
          const result = await withTenant(await getOrm(), a, async (em) => {
            const open = await em.findOne(VerificationCaseRow, {
              subjectUserId: a.userID as never,
              purpose: req.purpose,
              status: { $nin: ["verified", "rejected", "expired", "cancelled"] },
            });
            if (open) return { c: open, created: false };
            const now = new Date();
            const c = em.create(VerificationCaseRow, {
              id: newPublicId("verificationCase") as never,
              tenantId: a.tenantID as never,
              subjectKind: "individual",
              subjectUserId: a.userID as never,
              purpose: req.purpose,
              country: req.country ?? null,
              rootPath,
              policyVersion: decision.version,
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
              scopePath: rootPath,
              target: { type: "verification_case", id: result.c.id as string },
              changes: [
                { field: "purpose", after: req.purpose, class: "public" },
                { field: "policy_version", after: decision.version, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          return withTenant(await getOrm(), a, (em) => wire(em, result.c));
        },
      );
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
        throw APIError.invalidArgument("noticeVersion is malformed");
      if (!LOCALES.includes(req.locale)) throw APIError.invalidArgument("unsupported locale");
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: `consent:${req.id}`, key: req.idempotencyKey },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            const c = await loadCase(em, a, req.id);
            // Only the subject consents to their own check.
            if ((c.subjectUserId as string | null) !== a.userID)
              throw APIError.permissionDenied("only the person being verified can consent");
            if (isTerminal(c.status as CaseStatus))
              throw APIError.failedPrecondition("this case is closed");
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
  /** Where the provider sends the person afterwards (https only). */
  returnUrl?: string;
}

export interface SessionWire {
  attemptId: string;
  /** Short-lived URL the client opens; never stored beyond this response. */
  launchUrl: string;
}

export const createSession = api(
  { expose: true, auth: true, method: "POST", path: "/verification/cases/:id/sessions" },
  async (req: SessionRequest): Promise<SessionWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!LOCALES.includes(req.locale)) throw APIError.invalidArgument("unsupported locale");
      if (req.returnUrl !== undefined && !req.returnUrl.startsWith("https://"))
        throw APIError.invalidArgument("returnUrl must be https");
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: `session:${req.id}`, key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const c = await withTenant(orm, a, async (em) => {
            const row = await loadCase(em, a, req.id);
            if ((row.subjectUserId as string | null) !== a.userID)
              throw APIError.permissionDenied("only the person being verified can start the check");
            if (isTerminal(row.status as CaseStatus))
              throw APIError.failedPrecondition("this case is closed");
            const consented =
              (await em.count(VerificationConsentRow, {
                caseId: row.id as never,
                withdrawnAt: null,
              })) > 0;
            if (!consented) throw APIError.failedPrecondition("consent is required first");
            const n = await em.count(VerificationAttemptRow, { caseId: row.id as never });
            if (n >= row.attemptAllowance)
              throw APIError.failedPrecondition("attempt limit reached; ask a reviewer to reopen");
            return { id: row.id as string, attemptNo: n + 1 };
          });
          // Provider call outside the DB transaction (no network inside a tx). The correlation
          // carries our ids only; the webhook uses it to find the tenant, then checks the attempt.
          const session = await kycProvider()
            .createSession({
              correlation: `${a.tenantID}:${c.id}`,
              locale: req.locale,
              returnUrl: req.returnUrl ?? null,
            })
            .catch(() => {
              throw APIError.unavailable(
                "the verification provider is unavailable; try again later",
              );
            });
          return withTenant(orm, a, async (em) => {
            const now = new Date();
            const attemptId = newPublicId("verificationAttempt");
            em.create(VerificationAttemptRow, {
              id: attemptId as never,
              tenantId: a.tenantID as never,
              caseId: c.id as never,
              attemptNo: c.attemptNo,
              provider: kycProvider().key,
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
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: `appeal:${req.id}`, key: req.idempotencyKey },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
            const c = await loadCase(em, a, req.id);
            if ((c.subjectUserId as string | null) !== a.userID)
              throw APIError.permissionDenied("only the person being verified can appeal");
            const appeals = await em.count(VerificationReviewRow, {
              caseId: c.id as never,
              action: "appeal",
            });
            const refusal = appealRefusal(c.status as CaseStatus, c.updatedAt, appeals);
            if (refusal) throw APIError.failedPrecondition(`appeal not available (${refusal})`);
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
