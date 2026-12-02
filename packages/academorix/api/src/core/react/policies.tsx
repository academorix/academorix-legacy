import type { EndpointSpec } from "../endpoint-registry";
import type { PolicyKind } from "../platform/policies";
import { useEndpointQuery } from "./endpoint-hooks";
import { usePageWrite } from "./page-write";

/*
 * Settings → Policies (terms, refund, privacy): drafts, published versions and the starter text.
 * Every write refreshes "policies" (the list and each kind's versions share the root).
 */

const LIST: EndpointSpec = { resource: "policies", op: "list", method: "GET" };
const VERSIONS: EndpointSpec = {
  resource: "policies",
  op: "list",
  method: "GET",
  params: ["kind"],
};

/** Every policy kind's draft and latest published version (`GET /policies`). */
export const usePolicies = (enabled = true) =>
  useEndpointQuery(LIST, { list: true }, (api) => api.policies(), { enabled });

/** Published versions of one kind, newest first (`GET /policies/:kind/versions`). */
export const usePolicyVersions = (kind: PolicyKind, enabled = true) =>
  useEndpointQuery(VERSIONS, { kind }, (api) => api.policyVersions(kind), { enabled });

export const useSavePolicyDraft = () => usePageWrite("savePolicyDraft", ["policies"]);
export const useDiscardPolicyDraft = () => usePageWrite("discardPolicyDraft", ["policies"]);
export const useStartPolicyFromStarter = () => usePageWrite("startPolicyFromStarter", ["policies"]);
export const usePublishPolicy = () => usePageWrite("publishPolicy", ["policies"]);
