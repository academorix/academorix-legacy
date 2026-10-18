import type { EndpointSpec } from "../endpoint-registry";
import { useEndpointQuery } from "./endpoint-hooks";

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
