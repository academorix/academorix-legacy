import { Topic } from "encore.dev/pubsub";

/*
 * `verification.case-decided` v1: a case reached a terminal status (verified, rejected, expired,
 * cancelled). Product services (17.6: staff onboarding, guardian step-up, KYB before Pay) subscribe
 * and decide what the result permits. Ids, status and a safe reason code only — never a name,
 * document detail or provider payload.
 */
export interface CaseDecidedV1 {
  version: 1;
  tenantId: string;
  caseId: string;
  subjectUserId: string | null;
  /** staff_onboarding | guardian_step_up | tenant_admin */
  purpose: string;
  /** verified | rejected | expired | cancelled */
  status: string;
  reason: string | null;
  occurredAt: string;
}

export const caseDecided = new Topic<CaseDecidedV1>("verification-case-decided", {
  deliveryGuarantee: "at-least-once",
});
