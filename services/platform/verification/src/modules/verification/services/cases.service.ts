import { fromPublicId, newPublicId, withTenant } from "@academorix/db";

import type { AuthData } from "#lib/auth-data";
import { requirePermission } from "#lib/authz";
import { coded } from "#lib/errors";
import type { ActionContext, ActionResult } from "#lib/kit/action";
import {
  appealRefusal,
  isTerminal,
  type CaseStatus,
  type Reason,
} from "../functions/domain.function";
import {
  VerificationAttemptRow,
  VerificationCaseRow,
  VerificationConsentRow,
  VerificationReviewRow,
  type VerificationCaseEntity,
} from "../../../database/entities/entities";
import { syncBusinessRequirement } from "../actions/register-kyb";
import { getOrm } from "../../../database/orm";
import type { ConsentRequest, VerificationCaseWire } from "./wire.service";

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
 *
 * This file holds what the case endpoints share (the wire mapping, the row rules) and the handlers
 * of the four endpoints the generator writes (myCases, getCase, recordConsent, appealCase). Their
 * wrappers are in the generated api.ts; openCase and requestCheck (open.ts), badges (badges.ts)
 * and createSession (session.ts) are written by hand.
 */

export const LOCALES = ["en", "ar", "ru"];
const NOTICE_VERSION = /^[A-Za-z0-9._-]{1,40}$/;

/** The academy's root ltree label from any granted path. */
export const rootPathOf = (paths: readonly string[]): string | null =>
  [...new Set(paths.map((p) => p.split(".")[0]!).filter(Boolean))].sort()[0] ?? null;

export const roleKeys = (a: Pick<AuthData, "grants">): string[] =>
  a.grants.map((g) => g.role).filter((r): r is string => !!r);

export const seesAll = (a: Pick<AuthData, "grants">): boolean =>
  roleKeys(a).some((r) => r === "owner" || r === "admin");

/** Who consents, starts and appeals an individual case: the person themself. */
const actsForSelf = (a: AuthData, c: VerificationCaseEntity): boolean =>
  c.subjectUserId === a.userID;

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
export async function loadCase(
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

/**
 * Authorise a subject's write before the idempotency helper (C-37, ACA-830): a replay never runs
 * the callback. The case must be one the caller sees, and they must be the person being verified
 * (the subject of a case never changes). A business (KYB) case is the academy's as a legal entity:
 * acting for it (consent, a paid provider session, an appeal) needs the academy-wide settings
 * permission at the academy's root (CTO ruling 28 Nov 2026), so an owner or admin of one branch
 * only is refused. Used by the `prepare` of recordConsent and appealCase and by the hand-written
 * createSession.
 */
export async function asSubject(
  a: AuthData & { tenantID: string },
  id: string,
  code:
    | "verification_only_person_being_verified_can_consent"
    | "verification_only_person_being_verified_can_start"
    | "verification_only_person_being_verified_can_appeal",
  message: string,
): Promise<void> {
  const c = await withTenant(await getOrm(), a, (em) => loadCase(em, a, id));
  if (c.subjectKind === "organization") {
    requirePermission(a, "settings.tenant.edit", rootPathOf(a.grantedPaths));
    return;
  }
  if (!actsForSelf(a, c)) throw coded.permissionDenied(code, message);
}

export async function myCasesHandler({
  a,
  em,
}: ActionContext): Promise<{ items: VerificationCaseWire[] }> {
  const rows = await em.find(
    VerificationCaseRow,
    { subjectKind: "individual", subjectUserId: a.userID as never },
    { orderBy: { createdAt: "desc" }, limit: 20 },
  );
  return { items: await Promise.all(rows.map((c) => wire(em, c))) };
}

/** The case id is checked inside `loadCase`, in the transaction, as it always was: no `prepare`. */
export async function getCaseHandler(
  { a, em }: ActionContext,
  req: { id: string },
): Promise<VerificationCaseWire> {
  return wire(em, await loadCase(em, a, req.id));
}

/**
 * What runs before the replay lookup: the notice version, then the locale, then the subject's own
 * rule (asSubject, C-37 / ACA-830: a replay never runs the handler).
 */
export async function prepareConsent(
  a: AuthData & { tenantID: string },
  req: ConsentRequest,
): Promise<void> {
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
}

/** appealCase's `prepare`: only the subject appeals, checked in front of the replay (C-37, ACA-830). */
export async function authoriseAppeal(
  a: AuthData & { tenantID: string },
  req: { id: string },
): Promise<void> {
  await asSubject(
    a,
    req.id,
    "verification_only_person_being_verified_can_appeal",
    "only the person being verified can appeal",
  );
}

/** Records no audit line (none today, none invented): the handler answers the response itself. */
export async function recordConsentHandler(
  { a, em }: ActionContext,
  req: ConsentRequest,
  _checked?: void,
): Promise<VerificationCaseWire> {
  // idem-sweep: checked. Only the subject consents to their own check (prepareConsent, in front
  // of the replay); the not-found is the case's own existence.
  const c = await loadCase(em, a, req.id);
  if (isTerminal(c.status as CaseStatus))
    throw coded.failedPrecondition("verification_this_case_is_closed", "this case is closed");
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
}

export async function appealCaseHandler(
  { a, em }: ActionContext,
  req: { id: string },
  _authorised?: void,
): Promise<ActionResult<VerificationCaseWire>> {
  // idem-sweep: checked. Only the subject appeals (authoriseAppeal, in front of the replay); the
  // not-found is the case's own existence.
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
  // An appealed business check is a row of the requirements register too (ACA-2586).
  await syncBusinessRequirement(em, a.tenantID);
  return {
    out: await wire(em, c),
    audit: {
      scopePath: c.rootPath,
      target: { type: "verification_case", id: c.id as string },
      changes: [{ field: "status", before: "rejected", after: "needs_review", class: "public" }],
    },
  };
}
