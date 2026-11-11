import type { EndpointSpec } from "../endpoint-registry";
import type { ReviewQueueFilter } from "../verification";
import { useEndpointQuery } from "./endpoint-hooks";
import { usePageWrite } from "./page-write";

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

/** An owner / admin asks a member to verify (17.6); the person still consents themselves. */
export const useRequestVerification = () => usePageWrite("requestVerification", ["verification"]);

const MINE: EndpointSpec = { resource: "verification", op: "list", method: "GET", params: [] };

/** My own identity checks in the active academy (asked by an admin, or my part of the KYB). */
export const useMyVerificationChecks = () =>
  useEndpointQuery(MINE, { mine: true }, (api) => api.myVerificationChecks());

const BUSINESS: EndpointSpec = {
  resource: "verification",
  op: "get",
  method: "GET",
  params: [],
};

/** The academy's business check (KYB) and the people it needs — owner / admin only (17.6). */
export const useBusinessVerification = (enabled = true) =>
  useEndpointQuery(BUSINESS, {}, (api) => api.businessVerification(), { enabled });

/** Open (or reuse) the academy's business check. */
export const useOpenBusinessVerification = () =>
  usePageWrite("openBusinessVerification", ["verification"]);

/** Link a member to the open business check in a role (owner / admin; the server checks). */
export const useAddBusinessVerificationParty = () =>
  usePageWrite("addBusinessVerificationParty", ["verification"]);

/** Link a person the provider's registry / document result named to a member (owner / admin). */
export const useLinkBusinessVerificationParty = () =>
  usePageWrite("linkBusinessVerificationParty", ["verification"]);

/** Consent to the notice shown, then get the provider's launch URL for a case the caller acts for. */
export const useStartVerificationCheck = () =>
  usePageWrite("startVerificationCheck", ["verification"]);

/** Ask a reviewer to look again at my rejected check (17.5 appeal; the server decides). */
export const useAppealVerificationCase = () =>
  usePageWrite("appealVerificationCase", ["verification"]);

// --- Manual review console (row 17.5): platform operators with `verification_review` + MFA ---

const REVIEW_QUEUE: EndpointSpec = {
  resource: "verification",
  op: "list",
  method: "GET",
  params: ["cursor", "limit", "purpose", "country", "escalated"],
};

const REVIEW_CASE: EndpointSpec = {
  resource: "verification",
  op: "get",
  method: "GET",
  params: ["id"],
  // identity-check results: never kept once the panel closes (each read is audited server-side)
  sensitive: true,
};

/** Cases awaiting review across academies, oldest first. `not_found` = not a reviewer. */
export const useVerificationReviewQueue = (filter: ReviewQueueFilter) =>
  useEndpointQuery(REVIEW_QUEUE, filter, (api, p) => api.verificationReviewQueue(p));

const USAGE: EndpointSpec = { resource: "verification", op: "list", method: "GET", params: [] };

/** Provider sessions per month × provider × KYC / KYB (17.7 cost view). Reviewer only. */
export const useVerificationUsage = () =>
  useEndpointQuery(USAGE, { usage: true }, (api) => api.verificationUsage());

/** One case with attempts and decision history; the server audits the read. */
export const useVerificationReviewCase = (id: string | null) =>
  useEndpointQuery(REVIEW_CASE, { id: id ?? "" }, (api, p) => api.verificationReviewCase(p.id), {
    enabled: !!id,
  });

/** approve / reject / request_resubmission / escalate / provider_issue with a reason code. */
export const useDecideVerificationCase = () =>
  usePageWrite("decideVerificationCase", ["verification"]);
