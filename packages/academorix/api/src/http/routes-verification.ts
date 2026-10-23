import type {
  BusinessVerification,
  VerificationCaseSummary,
  VerificationRequestResult,
} from "../verification";
import type { HttpRoutes } from "./routes";

/* Identity verification requests + the academy's business check (services/platform/verification, row 17.6; badges live in routes.ts) — spread into `HTTP_ROUTES`. */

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
}): BusinessVerification => ({
  businessCase: b.businessCase ? summary(b.businessCase) : null,
  parties: b.parties.map((p) => ({
    id: p.id,
    role: p.role,
    userId: p.userId,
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
};
