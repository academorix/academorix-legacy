import type { EndpointSpec } from "../endpoint-registry";
import { useEndpointMutation, useEndpointQuery } from "./endpoint-hooks";

/*
 * Operator recovery (ACA-2707). The server decides everything; these only ask and present.
 *
 *   useMyOperatorRecovery(enabled)    the caller's own latest request and whether this session may
 *                                     enrol a new factor now
 *   useRequestOperatorRecovery()      ask for recovery (asking again returns the open request)
 *   useCancelOperatorRecovery()       withdraw one's own pending request (ACA-2707 wave 0)
 *   useOperatorRecoveryRequests()     Ops: open and recent requests (`platform_config`)
 *   useDecideOperatorRecovery()       Ops: approve or decline one, with a reason
 */

const mine: EndpointSpec = { resource: "operator-recovery", op: "get", method: "GET" };

/** `GET /identity/me/operator-recovery`; never stale (the decision may land at any time). */
export const useMyOperatorRecovery = (enabled = true) =>
  useEndpointQuery(mine, {}, (api) => api.myOperatorRecovery(), { enabled, staleTime: 0 });

const ask: EndpointSpec = {
  resource: "operator-recovery",
  op: "create",
  method: "POST",
  invalidates: ["operator-recovery"],
};

export const useRequestOperatorRecovery = () =>
  useEndpointMutation(ask, (api, input: Parameters<typeof api.requestOperatorRecovery>[0]) =>
    api.requestOperatorRecovery(input),
  );

const withdraw: EndpointSpec = {
  resource: "operator-recovery",
  op: "action",
  method: "POST",
  invalidates: ["operator-recovery"],
};

export const useCancelOperatorRecovery = () =>
  useEndpointMutation(withdraw, (api, input: Parameters<typeof api.cancelMyOperatorRecovery>[0]) =>
    api.cancelMyOperatorRecovery(input),
  );

const list: EndpointSpec = { resource: "operator-recovery-requests", op: "list", method: "GET" };

export const useOperatorRecoveryRequests = (enabled = true) =>
  useEndpointQuery(list, {}, (api) => api.operatorRecoveryRequests(), { enabled, staleTime: 0 });

const decide: EndpointSpec = {
  resource: "operator-recovery-requests",
  op: "action",
  method: "PUT",
  invalidates: ["operator-recovery-requests", "opsTrail"],
};

export const useDecideOperatorRecovery = () =>
  useEndpointMutation(decide, (api, input: Parameters<typeof api.decideOperatorRecovery>[0]) =>
    api.decideOperatorRecovery(input),
  );
