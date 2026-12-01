import type {
  AcademyRequirement,
  BusinessVerification,
  DecidedRequirement,
  RequirementQueueItem,
  RequirementReview,
  ReviewCase,
  ReviewQueueItem,
  VerificationUsageRow,
  VerificationCaseSummary,
  VerificationRequestResult,
} from "../platform/verification";
import type { HttpRoutes } from "./routes";

/* Identity verification requests + the academy's business check (services/platform/identity/verification, row 17.6; badges live in routes.ts) — spread into `HTTP_ROUTES`. */

interface CaseWire extends VerificationCaseSummary {
  policyVersion?: string;
  attempts?: number;
  createdAt?: string;
}

// Only the fields the contract names; the wire's policy version and counters stay server-side.
const summary = (c: CaseWire): VerificationCaseSummary => ({
  id: c.id,
  purpose: c.purpose,
  status: c.status,
  reason: c.reason,
  attemptsLeft: c.attemptsLeft,
  consented: c.consented,
  verifiedAt: c.verifiedAt,
});

const business = (b: {
  businessCase: CaseWire | null;
  parties: BusinessVerification["parties"];
  missingRoles: BusinessVerification["missingRoles"];
}): BusinessVerification => ({
  businessCase: b.businessCase ? summary(b.businessCase) : null,
  missingRoles: b.missingRoles,
  parties: b.parties.map((p) => ({
    id: p.id,
    role: p.role,
    userId: p.userId,
    source: p.source,
    required: p.required,
    caseId: p.caseId,
    status: p.status,
  })),
});

export const VERIFICATION_ROUTES: HttpRoutes = {
  requestVerification: {
    service: "verification",
    endpoint: "POST /verification/requests",
    impl: (c) => async (i) =>
      (await c.enc.verification.requestCheck({
        idempotencyKey: i.idempotencyKey,
        subjectUserId: i.subjectUserId,
        purpose: i.purpose,
      })) as VerificationRequestResult,
  },
  myVerificationChecks: {
    service: "verification",
    endpoint: "GET /verification/mine",
    impl: (c) => async () => ({
      items: (await c.enc.verification.myCases()).items.map(summary),
    }),
  },
  businessVerification: {
    service: "verification",
    endpoint: "GET /verification/business",
    impl: (c) => async () => business(await c.enc.verification.getBusinessCase()),
  },
  openBusinessVerification: {
    service: "verification",
    endpoint: "POST /verification/business",
    impl: (c) => async (i) =>
      business(await c.enc.verification.openBusinessCase({ idempotencyKey: i.idempotencyKey })),
  },
  addBusinessVerificationParty: {
    service: "verification",
    endpoint: "POST /verification/business/parties",
    impl: (c) => async (i) =>
      business(
        await c.enc.verification.addBusinessParty({
          idempotencyKey: i.idempotencyKey,
          subjectUserId: i.subjectUserId,
          role: i.role,
        }),
      ),
  },
  linkBusinessVerificationParty: {
    service: "verification",
    endpoint: "POST /verification/business/parties/:partyId/link",
    impl: (c) => async (i) =>
      business(
        await c.enc.verification.linkBusinessParty(i.partyId, {
          idempotencyKey: i.idempotencyKey,
          subjectUserId: i.subjectUserId,
        }),
      ),
  },
  startVerificationCheck: {
    service: "verification",
    endpoint: "POST /verification/cases/:id/consent + POST /verification/cases/:id/sessions",
    impl: (c) => async (i) => {
      // Consent first (the server refuses a session without it); both are idempotent per case.
      await c.enc.verification.recordConsent(i.caseId, {
        idempotencyKey: i.idempotencyKey,
        noticeVersion: i.noticeVersion,
        locale: i.locale,
      });
      const s = await c.enc.verification.createSession(i.caseId, {
        idempotencyKey: i.idempotencyKey,
        locale: i.locale,
        returnUrl: i.returnUrl,
      });
      return { launchUrl: s.launchUrl };
    },
  },
  appealVerificationCase: {
    service: "verification",
    endpoint: "POST /verification/cases/:id/appeal",
    impl: (c) => async (i) =>
      summary(await c.enc.verification.appealCase(i.caseId, { idempotencyKey: i.idempotencyKey })),
  },
  // Manual review console (row 17.5): the server gates every call (operator + MFA + capability).
  verificationReviewQueue: {
    service: "verification",
    endpoint: "GET /verification/review/queue",
    impl: (c) => async (f) => {
      const r = await c.enc.verification.reviewQueue({
        cursor: f.cursor,
        limit: f.limit,
        purpose: f.purpose,
        country: f.country,
        escalated: f.escalated,
      });
      return { items: r.items as ReviewQueueItem[], nextCursor: r.nextCursor };
    },
  },
  verificationUsage: {
    service: "verification",
    endpoint: "GET /verification/review/usage",
    impl: (c) => async () => ({
      items: (await c.enc.verification.reviewUsage()).items as VerificationUsageRow[],
    }),
  },
  verificationReviewCase: {
    service: "verification",
    endpoint: "GET /verification/review/cases/:id",
    impl: (c) => async (id) => (await c.enc.verification.reviewCase(id)) as ReviewCase,
  },
  decideVerificationCase: {
    service: "verification",
    endpoint: "POST /verification/review/cases/:id/decision",
    impl: (c) => async (i) =>
      (await c.enc.verification.decideCase(i.id, {
        idempotencyKey: i.idempotencyKey,
        action: i.action,
        reasonCode: i.reasonCode,
        notes: i.notes,
      })) as ReviewCase,
  },
  // The academy requirement register (ACA-2444): academy side, then the Ops board's reads and
  // writes (the server gates every Ops call: operator + MFA + capability, step-up on reveal and
  // decisions).
  academyRequirements: {
    service: "verification",
    endpoint: "GET /verification/requirements",
    impl: (c) => async () => ({
      items: (await c.enc.verification.listRequirements()).items as AcademyRequirement[],
    }),
  },
  submitRequirement: {
    service: "verification",
    endpoint: "POST /verification/requirements",
    impl: (c) => async (i) =>
      (await c.enc.verification.submitRequirement({
        idempotencyKey: i.idempotencyKey,
        kind: i.kind,
        requester: i.requester,
        fileId: i.fileId,
        reference: i.reference,
        caseId: i.caseId,
      })) as AcademyRequirement,
  },
  requirementQueue: {
    service: "verification",
    endpoint: "GET /verification/review/requirements",
    impl: (c) => async (f) => {
      const r = await c.enc.verification.requirementQueue({
        cursor: f.cursor,
        limit: f.limit,
        escalated: f.escalated,
      });
      return { items: r.items as RequirementQueueItem[], nextCursor: r.nextCursor };
    },
  },
  requirementReview: {
    service: "verification",
    endpoint: "GET /verification/review/requirements/:id",
    impl: (c) => async (id) =>
      (await c.enc.verification.requirementReview(id)) as RequirementReview,
  },
  openRequirementDocument: {
    service: "verification",
    endpoint: "POST /verification/review/requirements/:id/open",
    impl: (c) => async (i) => {
      // The Cache-Control header is the server's; the answer is the link, its end and the count.
      const r = await c.enc.verification.openRequirementDocument(i.id, {
        idempotencyKey: i.idempotencyKey,
        reason: i.reason,
      });
      return { url: r.url, expiresAt: r.expiresAt, openingsToday: r.openingsToday };
    },
  },
  requirementOpenings: {
    service: "verification",
    endpoint: "GET /verification/review/requirement-openings",
    impl: (c) => async () => c.enc.verification.requirementOpenings(),
  },
  revealRequirementReference: {
    service: "verification",
    endpoint: "POST /verification/review/requirements/:id/reveal",
    impl: (c) => async (i) =>
      c.enc.verification.revealRequirementReference(i.id, {
        idempotencyKey: i.idempotencyKey,
        reason: i.reason,
      }),
  },
  decideRequirement: {
    service: "verification",
    endpoint: "POST /verification/review/requirements/:id/decision",
    impl: (c) => async (i) =>
      (await c.enc.verification.decideRequirementReview(i.id, {
        idempotencyKey: i.idempotencyKey,
        action: i.action,
        reason: i.reason,
        academyReason: i.academyReason,
      })) as RequirementReview,
  },
  askRequirement: {
    service: "verification",
    endpoint: "POST /verification/review/academies/:id/requirement-asks",
    impl: (c) => async (i) =>
      (await c.enc.verification.askRequirement(i.academyId, {
        idempotencyKey: i.idempotencyKey,
        kind: i.kind,
        requester: i.requester,
        reason: i.reason,
      })) as RequirementReview,
  },
  decidedRequirements: {
    service: "verification",
    endpoint: "GET /verification/review/requirement-decisions",
    impl: (c) => async (f) => {
      const r = await c.enc.verification.decidedRequirements({
        cursor: f.cursor,
        limit: f.limit,
      });
      return {
        items: r.items as DecidedRequirement[],
        nextCursor: r.nextCursor,
        total: r.total,
      };
    },
  },
};
