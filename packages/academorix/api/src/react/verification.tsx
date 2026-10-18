import type { EndpointSpec } from "../endpoint-registry";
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
