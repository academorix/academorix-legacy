import {
  decodeCursor,
  encodeCursor,
  fromPublicId,
  newPublicId,
  pageLimit,
  withTenant,
} from "@academorix/db";
import { api, APIError, type Header, type Query } from "encore.dev/api";

import type { AuthData } from "../../lib/auth-data";
import { tenantCaller } from "../../lib/authz";
import { envConfig } from "../../lib/env-config";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { idempotencyStore } from "./cache";
import {
  canTransition,
  isTerminal,
  isPurpose,
  PURPOSE_SUBJECT,
  safeReasons,
  type BusinessVerificationProvider,
  type CaseStatus,
  type IndividualVerificationProvider,
  type Locale,
  type Purpose,
  type Reason,
} from "./domain";
import {
  VerificationAttemptRow,
  VerificationCaseRow,
  VerificationConsentRow,
  VerificationPartyRow,
  type VerificationCaseEntity,
} from "./entities";
import { flushSoon, rememberTenant } from "./outbox";
import { getOrm } from "./orm";
import { evaluatePolicy, policyAt, policyHash } from "./policy";
import { kybProvider, kycProvider } from "./providers/registry";
import { addRoute, auditCase, emitCase, moveCase, scheduleEvidence, type Em } from "./store";

/*
 * Verification, the subject's side (backlog 17.4). Tenant, subject and academy root come from
 * AuthData only; a case id of another academy (or of someone else, for a non-admin) is not_found.
 *
 *   POST /verification/cases                          open (or reuse) a case for a purpose
 *   GET  /verification/cases                          my cases (owner / admin: the academy's)
 *   GET  /verification/cases/:id                      status, safe reasons, next step
 *   POST /verification/cases/:id/consent              record the notice accepted (before a session)
 *   POST /verification/cases/:id/consent/withdraw     withdraw: cancels an open case, deletes evidence
 *   POST /verification/cases/:id/sessions             start / resume / retry a provider session
 *   POST /verification/cases/:id/cancel               stop an open case
 *   POST /verification/cases/:id/deletion-request     delete the provider-held evidence now
 *
 * Individual cases (KYC) are the caller's own. The business case (KYB, `business_payouts`) is the
 * academy's legal entity, opened and driven by an owner. Results arrive through the signed webhook
 * (webhook.ts) or reconciliation (jobs.ts), never from a client. A result is a fact, not a
 * permission: a verified business grants nobody an admin right (17.6 decides what it allows).
 */

const LOCALES: readonly Locale[] = ["en", "ar", "ru"];
const NOTICE_VERSION = /^[A-Za-z0-9._-]{1,40}$/;
const COUNTRY = /^[A-Z]{2}$/;

/** The academy's root ltree label from any granted path. */
export const rootPathOf = (paths: readonly string[]): string | null =>
  [...new Set(paths.map((p) => p.split(".")[0]!).filter(Boolean))].sort()[0] ?? null;

const roleKeys = (a: Pick<AuthData, "grants">): string[] =>
  a.grants.map((g) => g.role).filter((r): r is string => !!r);

const hasRole = (a: Pick<AuthData, "grants">, ...roles: string[]): boolean =>
  roleKeys(a).some((r) => roles.includes(r));

/** Owner / admin read every case of the academy (status + safe reasons; never restricted data). */
const seesAll = (a: AuthData): boolean => hasRole(a, "owner", "admin");

/** Who drives a case: the person themself; for the business, an owner. */
function drives(a: AuthData, c: VerificationCaseEntity): boolean {
  if (c.parentCaseId) return false; // key people verify in the provider's flow, not through us
  if (c.subjectKind === "organization") return hasRole(a, "owner");
  return (c.subjectUserId as string | null) === a.userID;
}

/* ---- wire ----------------------------------------------------------------------------------- */

export interface VerificationPartyWire {
  id: string;
  entityType: string;
  roles: string[];
  /** Basis points (35 % = 3500); null when not disclosed. */
  ownershipBp: number | null;
  /** registry | declared — where the provider got this person from. */
  source: string;
  requiresVerification: boolean;
  skipped: boolean;
  status: string | null;
}

export interface VerificationFactsWire {
  documentCountry: string | null;
  documentType: string | null;
  documentExpiry: string | null;
  legalName: string | null;
  registrationLast4: string | null;
  registryCountry: string | null;
  registryStatus: string | null;
  fromRegistry: boolean | null;
  ownershipComplete: boolean | null;
}

export interface VerificationCaseWire {
  id: string;
  purpose: string;
  subjectKind: string;
  /** True when the caller is the one who drives this case (the person, or an owner for the business). */
  mine: boolean;
  status: CaseStatus;
  /** Safe reason codes only (never anti-fraud detail). */
  reasons: Reason[];
  policyVersion: string;
  attempts: number;
  attemptsLeft: number;
  consented: boolean;
  /** What the client can do next (for the caller). */
  nextStep: "consent" | "start" | "continue" | "wait" | "retry" | "none";
  createdAt: string;
  verifiedAt: string | null;
  expiresAt: string | null;
  deletionRequested: boolean;
  /** The subject's own minimized facts (the person; an owner for the business); else null. */
  facts: VerificationFactsWire | null;
  /** Business key people (owner / admin only), no names. */
  parties: VerificationPartyWire[];
}

async function wire(em: Em, a: AuthData, c: VerificationCaseEntity): Promise<VerificationCaseWire> {
  const policy = policyAt(c.purpose as Purpose, c.policyVersion);
  const attempts = await em.count(VerificationAttemptRow, { caseId: c.id as never });
  const consented =
    (await em.count(VerificationConsentRow, { caseId: c.id as never, withdrawnAt: null })) > 0;
  const mine = drives(a, c);
  const status = c.status as CaseStatus;
  const left = Math.max(0, policy.maxAttempts - attempts);
  const nextStep: VerificationCaseWire["nextStep"] = !mine
    ? "none"
    : status === "verified" || ((status === "rejected" || status === "expired" || status === "cancelled") && left === 0)
      ? "none"
      : !consented
        ? "consent"
        : status === "not_started"
          ? "start"
          : status === "session_created" || status === "in_progress" || status === "awaiting_user"
            ? "continue"
            : status === "rejected" || status === "expired" || status === "cancelled" || status === "provider_error"
              ? "retry"
              : "wait";
  const f = c.facts ?? {};
  const showFacts = mine;
  const parties =
    c.subjectKind === "organization" && seesAll(a)
      ? await em.find(VerificationPartyRow, { caseId: c.id as never }, { orderBy: { id: "asc" } })
      : [];
  return {
    id: c.id as string,
    purpose: c.purpose,
    subjectKind: c.subjectKind,
    mine,
    status,
    reasons: safeReasons(c.reasons),
    policyVersion: c.policyVersion,
    attempts,
    attemptsLeft: left,
    consented,
    nextStep,
    createdAt: c.createdAt.toISOString(),
    verifiedAt: c.verifiedAt?.toISOString() ?? null,
    expiresAt: c.expiresAt?.toISOString() ?? null,
    deletionRequested: !!c.deletionRequestedAt,
    facts: showFacts
      ? {
          documentCountry: f.documentCountry ?? null,
          documentType: f.documentType ?? null,
          documentExpiry: f.documentExpiry ?? null,
          legalName: f.legalName ?? null,
          registrationLast4: f.registrationLast4 ?? null,
          registryCountry: f.registryCountry ?? null,
          registryStatus: f.registryStatus ?? null,
          fromRegistry: f.fromRegistry ?? null,
          ownershipComplete: f.ownershipComplete ?? null,
        }
      : null,
    parties: parties.map((p) => ({
      id: p.id as string,
      entityType: p.entityType,
      roles: p.roles,
      ownershipBp: p.ownershipBp ?? null,
      source: p.source,
      requiresVerification: p.requiresVerification,
      skipped: p.skipped,
      status: p.status ?? null,
    })),
  };
}

/** A case the caller may see: their own, the business for an owner / admin, any for owner / admin. */
async function loadCase(em: Em, a: AuthData, id: string): Promise<VerificationCaseEntity> {
  try {
    fromPublicId("verificationCase", id);
  } catch {
    throw APIError.invalidArgument("not a verification case id");
  }
  const c = await em.findOne(VerificationCaseRow, { id: id as never });
  if (!c || (!seesAll(a) && !drives(a, c))) throw APIError.notFound("verification case not found");
  return c;
}

function mustDrive(a: AuthData, c: VerificationCaseEntity): void {
  // An identity check is the person's own act (consent, document, selfie): support access, where an
  // operator acts as the member, never starts or changes one.
  if (a.actingFor)
    throw APIError.permissionDenied("an identity check can't be started or changed under support access");
  if (!drives(a, c))
    throw APIError.permissionDenied(
      c.subjectKind === "organization"
        ? "only an owner can act on the academy's business verification"
        : "only the person being verified can do this",
    );
}

/* ---- open + list + read --------------------------------------------------------------------- */

interface OpenCaseRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** staff_onboarding | guardian_step_up | tenant_admin | business_payouts */
  purpose: string;
  /** ISO 3166-1 alpha-2 country of the document (KYC) or the registry (KYB), as claimed. */
  country?: string;
}

export const openCase = api(
  { expose: true, auth: true, method: "POST", path: "/verification/cases" },
  async (req: OpenCaseRequest): Promise<VerificationCaseWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (a.actingFor)
        throw APIError.permissionDenied("an identity check can't be started or changed under support access");
      if (!isPurpose(req.purpose)) throw APIError.invalidArgument("unknown purpose");
      if (req.country !== undefined && !COUNTRY.test(req.country))
        throw APIError.invalidArgument("country must be an ISO 3166-1 alpha-2 code");
      const rootPath = rootPathOf(a.grantedPaths);
      if (!rootPath) throw APIError.failedPrecondition("the academy has no root scope");
      const purpose = req.purpose;
      const decision = evaluatePolicy({ purpose, roles: roleKeys(a), country: req.country ?? null });
      if (!decision.allowed)
        throw APIError.failedPrecondition(
          decision.code === "country"
            ? "verification is not available for that country yet"
            : decision.code === "minor_subject"
              ? "athletes are verified through their guardian, never directly"
              : "your role does not need this verification",
        );
      const organization = PURPOSE_SUBJECT[purpose] === "organization";
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: `openCase:${a.userID}`, key: req.idempotencyKey },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
            // Reuse: an open case, or a still-valid verified one, for the same subject + purpose.
            const existing = await em.findOne(
              VerificationCaseRow,
              {
                purpose,
                parentCaseId: null,
                ...(organization
                  ? { subjectKind: "organization" }
                  : { subjectKind: "individual", subjectUserId: a.userID as never }),
                status: { $nin: ["rejected", "expired", "cancelled"] },
              },
              { orderBy: { createdAt: "desc" } },
            );
            if (existing) return wire(em, a, existing);
            const now = new Date();
            const c = em.create(VerificationCaseRow, {
              id: newPublicId("verificationCase") as never,
              tenantId: a.tenantID as never,
              subjectKind: organization ? "organization" : "individual",
              subjectUserId: organization ? null : (a.userID as never),
              purpose,
              country: req.country ?? null,
              rootPath,
              policyVersion: String(decision.policy.version),
              policyHash: policyHash(decision.policy),
              status: "not_started",
              reasons: [],
              facts: {},
              parentCaseId: null,
              requestedBy: a.userID as never,
              createdAt: now,
              updatedAt: now,
              verifiedAt: null,
              expiresAt: null,
              closedAt: null,
              deletionRequestedAt: null,
            });
            await em.flush();
            await rememberTenant(em, a.tenantID);
            await auditCase(em, c, { kind: "user", a }, {
              action: "verification_case.opened",
              changes: [
                { field: "purpose", after: purpose, class: "public" },
                { field: "policy_version", after: c.policyVersion, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await emitCase(em, c, "verification.case-created", null, now);
            return wire(em, a, c);
          });
          await flushSoon(a.tenantID);
          return out;
        },
      );
    }),
);

interface ListRequest {
  /** Owner / admin: every case of the academy; otherwise ignored (your own cases). */
  all?: Query<"all">;
  cursor?: Query<"cursor">;
  limit?: Query<"limit">;
}

export interface VerificationCaseList {
  items: VerificationCaseWire[];
  nextCursor: string | null;
}

export const listCases = api(
  { expose: true, auth: true, method: "GET", path: "/verification/cases" },
  async (req: ListRequest): Promise<VerificationCaseList> =>
    guard(async () => {
      const a = tenantCaller();
      const limit = pageLimit(req.limit === undefined ? undefined : Number(req.limit), 20);
      let cursor: { k: string | number; id: string } | null;
      try {
        cursor = decodeCursor(req.cursor);
      } catch {
        throw APIError.invalidArgument("invalid cursor");
      }
      const everything = String(req.all) === "true" && seesAll(a);
      return withTenant(await getOrm(), a, async (em) => {
        const where: Record<string, unknown> = { parentCaseId: null };
        if (!everything)
          Object.assign(
            where,
            hasRole(a, "owner")
              ? { $or: [{ subjectUserId: a.userID }, { subjectKind: "organization" }] }
              : { subjectUserId: a.userID },
          );
        if (cursor)
          Object.assign(where, {
            $and: [
              {
                $or: [
                  { createdAt: { $lt: new Date(String(cursor.k)) } },
                  { createdAt: new Date(String(cursor.k)), id: { $lt: cursor.id } },
                ],
              },
            ],
          });
        const rows = await em.find(VerificationCaseRow, where as never, {
          orderBy: { createdAt: "desc", id: "desc" },
          limit: limit + 1,
        });
        const page = rows.slice(0, limit);
        const last = page[page.length - 1];
        return {
          items: await Promise.all(page.map((c) => wire(em, a, c))),
          nextCursor:
            rows.length > limit && last
              ? encodeCursor({ k: last.createdAt.toISOString(), id: last.id as string })
              : null,
        };
      });
    }),
);

export const getCase = api(
  { expose: true, auth: true, method: "GET", path: "/verification/cases/:id" },
  async (req: { id: string }): Promise<VerificationCaseWire> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => wire(em, a, await loadCase(em, a, req.id)));
    }),
);

/* ---- consent -------------------------------------------------------------------------------- */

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
      if (!LOCALES.includes(req.locale as Locale)) throw APIError.invalidArgument("unsupported locale");
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: `consent:${req.id}`, key: req.idempotencyKey },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
            const c = await loadCase(em, a, req.id);
            mustDrive(a, c);
            if (c.status === "verified") throw APIError.failedPrecondition("this check is already complete");
            const now = new Date();
            em.create(VerificationConsentRow, {
              id: newPublicId("verificationConsent") as never,
              tenantId: a.tenantID as never,
              caseId: c.id,
              subjectUserId: a.userID as never,
              purpose: c.purpose,
              noticeVersion: req.noticeVersion,
              locale: req.locale,
              recordedAt: now,
              withdrawnAt: null,
            });
            await em.flush();
            await auditCase(em, c, { kind: "user", a }, {
              action: "verification_case.consented",
              changes: [
                { field: "notice_version", after: req.noticeVersion, class: "public" },
                { field: "locale", after: req.locale, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await emitCase(em, c, "verification.consent-recorded", null, now);
            return wire(em, a, c);
          });
          await flushSoon(a.tenantID);
          return out;
        },
      );
    }),
);

/** Withdrawal: cancels an open case and asks the provider to erase what it holds. */
export const withdrawConsent = api(
  { expose: true, auth: true, method: "POST", path: "/verification/cases/:id/consent/withdraw" },
  async (req: { id: string; idempotencyKey: Header<"Idempotency-Key"> }): Promise<VerificationCaseWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: `withdraw:${req.id}`, key: req.idempotencyKey },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
            const c = await loadCase(em, a, req.id);
            mustDrive(a, c);
            const now = new Date();
            const active = await em.find(VerificationConsentRow, { caseId: c.id, withdrawnAt: null });
            if (!active.length) throw APIError.failedPrecondition("there is no consent to withdraw");
            for (const k of active) k.withdrawnAt = now;
            c.deletionRequestedAt = c.deletionRequestedAt ?? now;
            const actor = { kind: "user" as const, a };
            await auditCase(em, c, actor, {
              action: "verification_case.consent_withdrawn",
              changes: [{ field: "consents", after: active.length, class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
            if (!isTerminal(c.status as CaseStatus) && canTransition(c.status as CaseStatus, "cancelled"))
              await moveCase(em, c, "cancelled", ["consent_withdrawn"], now, actor, {
                action: "verification_case.cancelled",
              });
            // Whatever the status, the provider-held evidence goes now (erasure for a person).
            await scheduleEvidence(em, c, now, c.subjectKind === "individual", now);
            await emitCase(em, c, "verification.consent-withdrawn", null, now);
            await em.flush();
            return wire(em, a, c);
          });
          await flushSoon(a.tenantID);
          return out;
        },
      );
    }),
);

/* ---- sessions ------------------------------------------------------------------------------- */

interface SessionRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  locale: string;
  /** Where the provider sends the person afterwards: the console, or the app's own scheme. */
  returnUrl?: string;
  /** Business case only: pre-fills the registry search. Passed to the provider, never stored. */
  business?: { legalName?: string; registrationNumber?: string };
}

export interface SessionWire {
  attemptId: string;
  /** Short-lived hosted-flow URL the client opens; never stored. */
  launchUrl: string;
  case: VerificationCaseWire;
}

/** Return URLs we hand to the provider: our console origin or the mobile app scheme only. */
export function allowedReturnUrl(url: string, consoleUrl: string): boolean {
  if (url.length > 500) return false;
  if (url.startsWith("academorix://")) return true;
  return url === consoleUrl || url.startsWith(`${consoleUrl}/`);
}

const STARTABLE: readonly CaseStatus[] = ["not_started", "rejected", "expired", "cancelled", "provider_error"];
const RESUMABLE: readonly CaseStatus[] = ["session_created", "in_progress", "awaiting_user"];

/**
 * Start (or resume, or retry) the provider session of a case. Exported with the providers as
 * parameters so the tests run it against a fake; the endpoint passes the registered adapters.
 */
export async function startSession(
  a: AuthData & { tenantID: string },
  req: Omit<SessionRequest, "idempotencyKey"> & { idempotencyKey?: string },
  providers: { kyc: IndividualVerificationProvider; kyb: BusinessVerificationProvider },
  consoleUrl: string,
): Promise<SessionWire> {
  if (!LOCALES.includes(req.locale as Locale)) throw APIError.invalidArgument("unsupported locale");
  if (req.returnUrl !== undefined && !allowedReturnUrl(req.returnUrl, consoleUrl))
    throw APIError.invalidArgument("returnUrl must be the console or the app");
  const b = req.business;
  if (b?.legalName !== undefined && (b.legalName.trim().length < 2 || b.legalName.length > 200))
    throw APIError.invalidArgument("legalName must be 2–200 characters");
  if (b?.registrationNumber !== undefined && !/^[A-Za-z0-9/ .-]{2,100}$/.test(b.registrationNumber))
    throw APIError.invalidArgument("registrationNumber is malformed");

  const orm = await getOrm();
  const plan = await withTenant(orm, a, async (em) => {
    const c = await loadCase(em, a, req.id);
    mustDrive(a, c);
    const status = c.status as CaseStatus;
    if (status === "verified") throw APIError.failedPrecondition("this check is already complete");
    if (!STARTABLE.includes(status) && !RESUMABLE.includes(status))
      throw APIError.failedPrecondition("this check is being reviewed; wait for the result");
    const consented =
      (await em.count(VerificationConsentRow, { caseId: c.id, withdrawnAt: null })) > 0;
    if (!consented) throw APIError.failedPrecondition("accept the verification notice first");
    const policy = policyAt(c.purpose as Purpose, c.policyVersion);
    const latest = await em.findOne(VerificationAttemptRow, { caseId: c.id }, { orderBy: { attemptNo: "desc" } });
    const n = latest?.attemptNo ?? 0;
    if (STARTABLE.includes(status) && n >= policy.maxAttempts)
      throw APIError.failedPrecondition("attempt limit reached; ask for a review");
    return {
      caseId: c.id as string,
      organization: c.subjectKind === "organization",
      country: c.country ?? undefined,
    };
  });

  // Provider call outside any transaction. The provider reuses an unfinished session for the same
  // subject (that is how "continue" works); a new attempt row is only written for a new session.
  const attemptId = newPublicId("verificationAttempt");
  const correlation = { tenantId: a.tenantID, caseId: plan.caseId, attemptId };
  const locale = req.locale as Locale;
  const returnUrl = req.returnUrl ?? null;
  const provider = plan.organization ? providers.kyb : providers.kyc;
  const session = await (plan.organization
    ? providers.kyb.createBusinessSession({
        subjectRef: a.tenantID,
        correlation,
        locale,
        returnUrl,
        expected: {
          legalName: b?.legalName?.trim(),
          registrationNumber: b?.registrationNumber?.trim(),
          registryCountry: plan.country,
        },
      })
    : providers.kyc.createSession({ subjectRef: a.userID, correlation, locale, returnUrl })
  ).catch((e: unknown) => {
    throw APIError.unavailable(
      e instanceof Error && e.name === "DiditNotConfiguredError"
        ? "identity verification is not set up yet"
        : "the verification provider is unavailable; try again later",
    );
  });

  const out = await withTenant(orm, a, async (em) => {
    const c = await em.findOneOrFail(VerificationCaseRow, { id: plan.caseId as never });
    const now = new Date();
    const same = await em.findOne(VerificationAttemptRow, {
      provider: provider.key,
      providerSessionId: session.sessionId,
    });
    if (same && (same.caseId as string) === plan.caseId)
      return { attemptId: same.id as string, launchUrl: session.launchUrl, case: await wire(em, a, c) };
    if (same)
      throw APIError.aborted(
        "you have another identity check in progress; finish or cancel it first, then try again",
      );
    const prev = await em.findOne(VerificationAttemptRow, { caseId: c.id }, { orderBy: { attemptNo: "desc" } });
    const attemptNo = (prev?.attemptNo ?? 0) + 1;
    em.create(VerificationAttemptRow, {
      id: attemptId as never,
      tenantId: a.tenantID as never,
      caseId: c.id,
      attemptNo,
      kind: plan.organization ? "business" : "individual",
      provider: provider.key,
      providerSessionId: session.sessionId,
      result: "session_created",
      reasons: [],
      createdAt: now,
      completedAt: null,
      lastEventAt: null,
      lastPolledAt: null,
    });
    await em.flush();
    await addRoute(em, {
      provider: provider.key,
      sessionId: session.sessionId,
      tenantId: a.tenantID,
      caseId: c.id as string,
      attemptId,
    });
    const actor = { kind: "user" as const, a };
    const from = c.status as CaseStatus;
    if (from !== "session_created") {
      // A fresh provider session: the case starts over (a retry clears the previous reasons).
      if (canTransition(from, "session_created")) await moveCase(em, c, "session_created", [], now, actor);
    }
    await auditCase(em, c, actor, {
      action: "verification_case.session_started",
      changes: [
        { field: "attempt", after: attemptNo, class: "public" },
        { field: "provider", after: provider.key, class: "public" },
      ],
      idempotencyKey: req.idempotencyKey ?? null,
    });
    await em.flush();
    return { attemptId, launchUrl: session.launchUrl, case: await wire(em, a, c) };
  });
  await flushSoon(a.tenantID);
  return out;
}

export const createSession = api(
  { expose: true, auth: true, method: "POST", path: "/verification/cases/:id/sessions" },
  async (req: SessionRequest): Promise<SessionWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: `session:${req.id}`, key: req.idempotencyKey },
        () =>
          startSession(a, req, { kyc: kycProvider(), kyb: kybProvider() }, envConfig().consoleUrl),
      );
    }),
);

/* ---- cancel + deletion ---------------------------------------------------------------------- */

export const cancelCase = api(
  { expose: true, auth: true, method: "POST", path: "/verification/cases/:id/cancel" },
  async (req: { id: string; idempotencyKey: Header<"Idempotency-Key"> }): Promise<VerificationCaseWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: `cancel:${req.id}`, key: req.idempotencyKey },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
            const c = await loadCase(em, a, req.id);
            mustDrive(a, c);
            const from = c.status as CaseStatus;
            if (from === "needs_review" || from === "submitted" || from === "pending_provider")
              throw APIError.failedPrecondition("this check is being reviewed and cannot be stopped");
            if (!canTransition(from, "cancelled"))
              throw APIError.failedPrecondition("this check is already closed");
            await moveCase(em, c, "cancelled", [], new Date(), { kind: "user", a }, {
              action: "verification_case.cancelled",
              idempotencyKey: req.idempotencyKey,
            });
            await em.flush();
            return wire(em, a, c);
          });
          await flushSoon(a.tenantID);
          return out;
        },
      );
    }),
);

/**
 * Delete the provider-held evidence of a case now (right to erasure). The result itself — status,
 * policy version, dates — stays as the record of what was checked; the deletion job (jobs.ts)
 * calls the provider and records a tombstone in the audit log. An open case is cancelled first.
 */
export const requestDeletion = api(
  { expose: true, auth: true, method: "POST", path: "/verification/cases/:id/deletion-request" },
  async (req: { id: string; idempotencyKey: Header<"Idempotency-Key"> }): Promise<VerificationCaseWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: `delete:${req.id}`, key: req.idempotencyKey },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
            const c = await loadCase(em, a, req.id);
            mustDrive(a, c);
            const from = c.status as CaseStatus;
            if (from === "needs_review" || from === "submitted" || from === "pending_provider")
              throw APIError.failedPrecondition(
                "this check is being reviewed; ask for deletion once it is decided",
              );
            const now = new Date();
            const actor = { kind: "user" as const, a };
            c.deletionRequestedAt = c.deletionRequestedAt ?? now;
            await auditCase(em, c, actor, {
              action: "verification_case.deletion_requested",
              changes: [{ field: "erasure", after: c.subjectKind === "individual", class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
            if (!isTerminal(from) && canTransition(from, "cancelled"))
              await moveCase(em, c, "cancelled", [], now, actor, { action: "verification_case.cancelled" });
            // Linked key-person sessions of a business are deleted by the provider with the parent.
            await scheduleEvidence(em, c, now, c.subjectKind === "individual", now);
            await emitCase(em, c, "verification.evidence-deletion-requested", null, now);
            await em.flush();
            return wire(em, a, c);
          });
          await flushSoon(a.tenantID);
          return out;
        },
      );
    }),
);
