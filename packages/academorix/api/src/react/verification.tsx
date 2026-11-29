import type { EndpointSpec } from "../endpoint-registry";
import { useEndpointQuery } from "./endpoint-hooks";
import { usePageWrite } from "./page-write";

/*
 * Identity verification (rows 16.6, 17.5–17.7). Generated (row 14.4): the hooks come from
 * `generated/hooks/verification.ts` (`pnpm academorix gen hooks`); this file keeps the names screens import.
 *
 *   useRequestVerification          an owner / admin asks a member to verify (the person still
 *                                   consents themselves)
 *   useMyVerificationChecks         my own checks in the active academy
 *   useBusinessVerification         the academy's business check (KYB) — owner / admin only
 *   useOpenBusinessVerification     open (or reuse) it; useAddBusinessVerificationParty links a member
 *   useStartVerificationCheck       consent to the notice, then the provider's launch URL
 *   useAppealVerificationCase       ask a reviewer to look again at my rejected check
 *
 * Manual review console (row 17.5): platform operators with `verification_review` + MFA.
 * `useVerificationReviewQueue` (oldest first; `not_found` = not a reviewer), `useVerificationUsage`
 * (17.7 cost view), `useVerificationReviewCase` (never kept once the panel closes; the server
 * audits the read) and `useDecideVerificationCase` (approve / reject / request_resubmission /
 * escalate / provider_issue with a reason code).
 *
 * The academy requirement register (ACA-2444): `useAcademyRequirements` / `useSubmitRequirement`
 * (owner / admin), and for the Ops requirement reviews board `useRequirementQueue`,
 * `useRequirementReview` (audited read), `useOpenRequirementDocument` (a 5-minute signed link:
 * open it at once, never keep it), `useRequirementOpenings`, `useRevealRequirementReference`
 * (step-up + reason; keep the value in component state only) and `useDecideRequirement`,
 * `useDecidedRequirements`, `useAskRequirement` (ask an academy for a document: step-up + reason).
 */

export {
  useAcademyRequirements,
  useAskRequirementMutation as useAskRequirement,
  useAddBusinessVerificationPartyMutation as useAddBusinessVerificationParty,
  useAppealVerificationCaseMutation as useAppealVerificationCase,
  useBusinessVerification,
  useDecideRequirementMutation as useDecideRequirement,
  useDecidedRequirements,
  useDecideVerificationCaseMutation as useDecideVerificationCase,
  useOpenRequirementDocumentMutation as useOpenRequirementDocument,
  useRequirementOpenings,
  useRequirementQueue,
  useRequirementReview,
  useRevealRequirementReferenceMutation as useRevealRequirementReference,
  useSubmitRequirementMutation as useSubmitRequirement,
  useInfiniteVerificationReviewQueue,
  useMyVerificationChecks,
  useOpenBusinessVerificationMutation as useOpenBusinessVerification,
  useRequestVerificationMutation as useRequestVerification,
  useStartVerificationCheckMutation as useStartVerificationCheck,
  useVerificationReviewCase,
  useVerificationReviewQueue,
  useVerificationUsage,
} from "../generated/hooks/verification";

const BADGES: EndpointSpec = {
  resource: "verification",
  op: "list",
  method: "GET",
  params: ["userIds"],
};

/** Whether this member's identity is verified (16.6). Display only — never gates anything. */
export const useVerifiedBadge = (userId: string | null | undefined) =>
  useEndpointQuery(
    BADGES,
    { userIds: userId ? [userId] : [] },
    async (api, p) => (await api.verificationBadges(p.userIds)).items[0]?.verified === true,
    { enabled: !!userId },
  );

/** Link a person the provider's registry / document result named to a member (owner / admin). */
export const useLinkBusinessVerificationParty = () =>
  usePageWrite("linkBusinessVerificationParty", ["verification"]);
