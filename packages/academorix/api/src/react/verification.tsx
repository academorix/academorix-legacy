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

/** One case with attempts and decision history; the server audits the read. */
export const useVerificationReviewCase = (id: string | null) =>
  useEndpointQuery(REVIEW_CASE, { id: id ?? "" }, (api, p) => api.verificationReviewCase(p.id), {
    enabled: !!id,
  });

/** approve / reject / request_resubmission / escalate / provider_issue with a reason code. */
export const useDecideVerificationCase = () =>
  usePageWrite("decideVerificationCase", ["verification"]);
