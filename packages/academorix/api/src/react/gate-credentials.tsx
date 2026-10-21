import type { EndpointSpec } from "../endpoint-registry";
import { useEndpointMutation, useEndpointQuery } from "./endpoint-hooks";

/*
 * Gate check-in credentials (row 2.42), on the generator's runtime half (keys
 * `["gateCredentials", op, params]`; a lost / revoke move refreshes every list).
 */

const accessCredentials: EndpointSpec = {
  resource: "gateCredentials",
  op: "list",
  method: "GET",
  params: ["holderId"],
};
const moveCredential: EndpointSpec = {
  resource: "gateCredentials",
  op: "action",
  method: "PUT",
  invalidates: ["gateCredentials"],
};

export const useAccessCredentials = (holderId?: string, enabled = true) =>
  useEndpointQuery(
    accessCredentials,
    { holderId: holderId ?? null },
    (api, p) => api.accessCredentials(p.holderId ? { holderId: p.holderId } : undefined),
    { enabled },
  );

export const useReportAccessCredentialLost = () =>
  useEndpointMutation(
    moveCredential,
    (api, input: Parameters<typeof api.reportAccessCredentialLost>[0]) =>
      api.reportAccessCredentialLost(input),
  );

export const useRevokeAccessCredential = () =>
  useEndpointMutation(
    moveCredential,
    (api, input: Parameters<typeof api.revokeAccessCredential>[0]) =>
      api.revokeAccessCredential(input),
  );
