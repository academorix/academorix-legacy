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

/** Consent to the notice shown, then get the provider's launch URL for a case the caller acts for. */
export const useStartVerificationCheck = () =>
  usePageWrite("startVerificationCheck", ["verification"]);
