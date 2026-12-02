import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { LockMode } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { error as logError } from "encore.dev/log";
import { support } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { caller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { requireOperatorStepUp } from "#lib/operator-authority";
import { OPERATOR_FACTOR_REQUIRED, operatorFactorSatisfied } from "#lib/support-access";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  isReviewAction,
  isTerminal,
  REVIEWABLE,
  reviewOutcome,
  type CaseStatus,
  type Reason,
  type ReviewAction,
} from "../functions/domain.function";
import {
  VerificationAttemptRow,
  VerificationCaseRow,
  VerificationReviewRow,
  type VerificationCaseEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { publishChanges, reaggregateParents } from "./webhook.action";

/*
 * Manual review console API (backlog 17.5) — platform operators only:
 *
 *   GET  /verification/review/queue               cases awaiting review, all academies, oldest first
 *   GET  /verification/review/cases/:id           case, attempts, decision history (the read is audited)
 *   POST /verification/review/cases/:id/decision  approve | reject | request_resubmission | escalate |
 *                                                 provider_issue, with a reason code (audited)
 *   GET  /verification/review/usage               provider sessions per month × provider × KYC / KYB
 *                                                 (17.7 cost view; counts only, no academy or person)
 *
 * Least privilege: the Operator Flag, a second factor on this sign-in (TOTP / backup code /
 * passkey) AND the roster capability `verification_review` — `support` does not imply it.
 * Anyone else gets `not_found`, as if the routes did not exist. Responses carry ids, statuses
 * and codes only: never a name, document number, image or provider payload.
 *
 * The queue is the one cross-academy read (`withPrivileged`); a decision is written through
 * `withTenant` in the case's own academy.
 */

/** The reviewer gate; the requirement register (requirements.ts) uses the same one. */
export async function requireReviewOperator(): Promise<AuthData> {
  const a = caller();
  if (a.operator !== true || a.actingFor)
    throw coded.notFound("verification_not_found", "not found");
  if (!operatorFactorSatisfied(a))
    throw coded.permissionDenied("verification_operator_factor_required", OPERATOR_FACTOR_REQUIRED);
  const { capabilities } = await support.operatorCapabilities({ userId: a.userID });
  if (!capabilities.includes("verification_review"))
    throw coded.notFound("verification_not_found", "not found");
  return a;
}

/**
 * Cross-academy access for the reviewer queues and item lookups only (bypass clause): cases here,
 * requirements in requirements.ts.
 */
export async function withPrivileged<T>(fn: (em: EntityManager) => Promise<T>): Promise<T> {
  return withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return fn(em);
  });
}

const NO_TENANT_FILTER = { filters: { tenant: false } } as const;

function caseId(id: string): string {
  try {
    fromPublicId("verificationCase", id);
  } catch {
    throw coded.invalidArgument(
      "verification_not_verification_case_id",
      "not a verification case id",
    );
  }
  return id;
}

export interface ReviewQueueItem {
  id: string;
  tenantId: string;
  purpose: string;
  country: string | null;
  status: CaseStatus;
  reason: Reason | null;
  policyVersion: string;
  attempts: number;
  escalated: boolean;
  createdAt: string;
  updatedAt: string;
}

interface QueueRequest {
  cursor?: string;
  limit?: number;
  purpose?: string;
  /** ISO 3166-1 alpha-2. */
  country?: string;
  /** Only escalated cases. */
  escalated?: boolean;
}

const queueItem = (c: VerificationCaseEntity, attempts: number): ReviewQueueItem => ({
  id: c.id as string,
  tenantId: c.tenantId as string,
  purpose: c.purpose,
  country: c.country ?? null,
  status: c.status as CaseStatus,
  reason: (c.reason as Reason | null) ?? null,
  policyVersion: c.policyVersion,
  attempts,
  escalated: c.escalatedAt !== null,
  createdAt: c.createdAt.toISOString(),
  updatedAt: c.updatedAt.toISOString(),
});

export const reviewQueue = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/verification/review/queue" },
  async (req: QueueRequest): Promise<{ items: ReviewQueueItem[]; nextCursor: string | null }> =>
    guard(async () => {
      await requireReviewOperator();
      const limit = Math.min(Math.max(req.limit ?? 50, 1), 100);
      if (req.cursor) caseId(req.cursor);
      if (req.country !== undefined && !/^[A-Z]{2}$/.test(req.country))
        throw coded.invalidArgument(
          "verification_country_must_be_iso_3166_1",
          "country must be an ISO 3166-1 alpha-2 code",
        );
      return withPrivileged(async (em) => {
        // UUIDv7 ids sort by creation: id order is "oldest first" (the SLA order).
        const rows = await em.find(
          VerificationCaseRow,
          {
            status: { $in: [...REVIEWABLE] },
            ...(req.cursor ? { id: { $gt: req.cursor as never } } : {}),
            ...(req.purpose ? { purpose: req.purpose } : {}),
            ...(req.country ? { country: req.country } : {}),
            ...(req.escalated ? { escalatedAt: { $ne: null } } : {}),
          },
          { ...NO_TENANT_FILTER, orderBy: { id: "asc" }, limit: limit + 1 },
        );
        const page = rows.slice(0, limit);
        const attempts = page.length
          ? await em.find(
              VerificationAttemptRow,
              { caseId: { $in: page.map((c) => c.id) as never } },
              { ...NO_TENANT_FILTER, fields: ["caseId"] },
            )
          : [];
        const count = (id: string) => attempts.filter((t) => (t.caseId as string) === id).length;
        return {
          items: page.map((c) => queueItem(c, count(c.id as string))),
          nextCursor: rows.length > limit ? (page[page.length - 1]!.id as string) : null,
        };
      });
    }),
);

export interface UsageRow {
  /** YYYY-MM (UTC). */
  month: string;
  provider: string;
  /** individual = KYC, organization = KYB. */
  kind: "individual" | "organization";
  /** Provider sessions started (each one is a billable check on the provider's rate card). */
  sessions: number;
}

/** The last USAGE_MONTHS calendar months including this one. */
export const USAGE_MONTHS = 6;

export const reviewUsage = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/verification/review/usage" },
  async (): Promise<{ items: UsageRow[] }> =>
    guard(async () => {
      await requireReviewOperator();
      return withPrivileged(async (em) => {
        const rows = await em.execute<
          { month: string; provider: string; kind: string; sessions: number }[]
        >(
          `SELECT to_char(date_trunc('month', a.created_at, 'UTC') AT TIME ZONE 'UTC', 'YYYY-MM') AS month,
                  a.provider, c.subject_kind AS kind, count(*)::int AS sessions
             FROM verification_attempts a
             JOIN verification_cases c ON c.id = a.case_id
            WHERE a.created_at >= date_trunc('month', now(), 'UTC') - make_interval(months => ?)
            GROUP BY 1, 2, 3
            ORDER BY 1 DESC, 2, 3`,
          [USAGE_MONTHS - 1],
        );
        return {
          items: rows.map((r) => ({
            month: r.month,
            provider: r.provider,
            kind: r.kind === "organization" ? "organization" : "individual",
            sessions: Number(r.sessions),
          })),
        };
      });
    }),
);

export interface ReviewAttemptWire {
  attemptNo: number;
  provider: string;
  result: CaseStatus | null;
  reason: Reason | null;
  createdAt: string;
  completedAt: string | null;
}

export interface ReviewDecisionWire {
  id: string;
  actorUserId: string;
  actorKind: "reviewer" | "subject";
  action: ReviewAction | "appeal";
  reasonCode: string | null;
  /** Reviewer notes: visible to reviewers only. */
  notes: string | null;
  statusBefore: CaseStatus;
  statusAfter: CaseStatus;
  policyVersion: string;
  decidedAt: string;
}

export interface ReviewCaseWire extends ReviewQueueItem {
  attemptAllowance: number;
  verifiedAt: string | null;
  attemptList: ReviewAttemptWire[];
  decisions: ReviewDecisionWire[];
}

async function loadReviewCase(
  em: EntityManager,
  id: string,
): Promise<{ wire: ReviewCaseWire; rootPath: string }> {
  const c = await em.findOne(VerificationCaseRow, { id: id as never }, NO_TENANT_FILTER);
  if (!c) throw coded.notFound("verification_case_not_found", "verification case not found");
  const [attempts, reviews] = await Promise.all([
    em.find(
      VerificationAttemptRow,
      { caseId: c.id as never },
      { ...NO_TENANT_FILTER, orderBy: { attemptNo: "asc" } },
    ),
    em.find(
      VerificationReviewRow,
      { caseId: c.id as never },
      { ...NO_TENANT_FILTER, orderBy: { decidedAt: "asc" } },
    ),
  ]);
  const wire: ReviewCaseWire = {
    ...queueItem(c, attempts.length),
    attemptAllowance: c.attemptAllowance,
    verifiedAt: c.verifiedAt?.toISOString() ?? null,
    attemptList: attempts.map((t) => ({
      attemptNo: t.attemptNo,
      provider: t.provider,
      result: (t.result as CaseStatus | null) ?? null,
      reason: (t.reason as Reason | null) ?? null,
      createdAt: t.createdAt.toISOString(),
      completedAt: t.completedAt?.toISOString() ?? null,
    })),
    decisions: reviews.map((r) => ({
      id: r.id as string,
      actorUserId: r.actorUserId as string,
      actorKind: r.actorKind as "reviewer" | "subject",
      action: r.action as ReviewAction | "appeal",
      reasonCode: r.reasonCode ?? null,
      notes: r.notes ?? null,
      statusBefore: r.statusBefore as CaseStatus,
      statusAfter: r.statusAfter as CaseStatus,
      policyVersion: r.policyVersion,
      decidedAt: r.decidedAt.toISOString(),
    })),
  };
  return { wire, rootPath: c.rootPath };
}

export const reviewCase = api(
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/verification/review/cases/:id",
    sensitive: true,
  },
  async (req: { id: string }): Promise<ReviewCaseWire> =>
    guard(async () => {
      const a = await requireReviewOperator();
      const out = await withPrivileged((em) => loadReviewCase(em, caseId(req.id)));
      // Logged access to a sensitive result (plan §4.3), in the academy's own audit log.
      await recordAudit(a, out.wire.tenantId, {
        action: "verification_case.review_viewed",
        scopePath: out.rootPath,
        target: { type: "verification_case", id: out.wire.id },
      });
      return out.wire;
    }),
);

interface DecisionRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  action: string;
  reasonCode: string;
  /** Reviewer-only context, ≤ 500 characters. Never sent to the subject or the audit log. */
  notes?: string;
}

export const decideCase = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/verification/review/cases/:id/decision",
  },
  async (req: DecisionRequest): Promise<ReviewCaseWire> =>
    guard(async () => {
      const a = await requireReviewOperator();
      // A decision changes someone's verified status: a second factor proved in the last few
      // minutes (`operator_step_up_required`; the Ops app confirms and sends the same request
      // again with the same Idempotency-Key). Asked after the capability, before anything is read.
      requireOperatorStepUp(a);
      const id = caseId(req.id);
      if (!isReviewAction(req.action))
        throw coded.invalidArgument("verification_unknown_review_action", "unknown review action");
      const action = req.action;
      const notes = req.notes?.trim() || null;
      if (notes && notes.length > 500)
        throw coded.invalidArgument(
          "verification_notes_must_be_at_most_500",
          "notes must be at most 500 characters",
        );
      // Authorise before the helper (C-37): a replay never runs the callback. A reviewer never
      // decides their own case (the subject of a case never changes).
      const target = await withPrivileged((em) =>
        em.findOne(VerificationCaseRow, { id: id as never }, NO_TENANT_FILTER),
      );
      if (!target)
        throw coded.notFound("verification_case_not_found", "verification case not found");
      if ((target.subjectUserId as string | null) === a.userID)
        throw coded.permissionDenied(
          "verification_reviewer_cannot_decide_their_own_case",
          "a reviewer cannot decide their own case",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `review:${id}:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const tenantId = target.tenantId as string;
          const done = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
            // Locked: two reviewers deciding at once cannot both apply.
            const c = await em.findOneOrFail(
              VerificationCaseRow,
              { id: id as never },
              { lockMode: LockMode.PESSIMISTIC_WRITE },
            );
            const from = c.status as CaseStatus;
            const outcome = reviewOutcome(from, action, req.reasonCode);
            if (!outcome)
              throw coded.failedPrecondition(
                "verification_this_case_is_not_awaiting_review",
                "this case is not awaiting review, or the reason code does not fit the action",
              );
            const now = new Date();
            em.create(VerificationReviewRow, {
              id: newPublicId("verificationReview") as never,
              tenantId: tenantId as never,
              caseId: c.id as never,
              actorUserId: a.userID as never,
              actorKind: "reviewer",
              action,
              reasonCode: req.reasonCode,
              notes,
              statusBefore: from,
              statusAfter: outcome.status,
              policyVersion: c.policyVersion,
              decidedAt: now,
            });
            c.status = outcome.status;
            c.reason = outcome.reason;
            c.updatedAt = now;
            if (outcome.status === "verified") c.verifiedAt = now;
            if (outcome.extraAttempt) c.attemptAllowance += 1;
            if (outcome.escalated) c.escalatedAt = now;
            await em.flush();
            // A linked KYB person decided by hand: the business cases waiting on them move too.
            const parents =
              c.subjectKind === "individual" && isTerminal(outcome.status)
                ? await reaggregateParents(em, id, now, now)
                : [];
            return { from, to: outcome.status, rootPath: c.rootPath, parents };
          });
          await recordAudit(a, tenantId, {
            action: `verification_case.review_${action}`,
            scopePath: done.rootPath,
            target: { type: "verification_case", id },
            changes: [
              { field: "status", before: done.from, after: done.to, class: "public" },
              // The code may be anti-fraud detail (suspected_fraud): internal, never the notes.
              { field: "reason_code", after: req.reasonCode, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          // The operator trail too (ids, statuses and the reason code; never the notes). The
          // decision and its audit record are committed, so a trail failure is logged, not thrown.
          await support
            .recordOperatorAction(
              {
                tenantId,
                action: `verification_case.review_${action}`,
                body: `Case ${id}: ${done.from} → ${done.to} (${req.reasonCode})`,
                key: "verification_case.status",
                before: done.from,
                after: done.to,
              },
              { authData: a },
            )
            .catch((e: unknown) =>
              logError("verification: review decision not in the operator trail", {
                case: id,
                operator: a.userID,
                error: e instanceof Error ? e.name : "unknown",
              }),
            );
          await publishChanges(
            tenantId,
            done.parents,
            new Date(),
            (parentId) => `verification:review:${id}:${req.idempotencyKey}:${parentId}`,
          );
          return (await withPrivileged((em) => loadReviewCase(em, id))).wire;
        },
      );
    }),
);
