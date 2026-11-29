import { useOversightRead, useOversightWrite } from "./hooks";

/*
 * The approval chains and connections an authority added (boards CcApprovalChain and
 * CcConnections). Adding one is also a line of the audit log, so the audit reads are asked again.
 */

export const useApprovalChains = (enabled = true) =>
  useOversightRead("access", "listApprovalChains", undefined, { enabled });
export const useAddApprovalChain = () => useOversightWrite("addApprovalChain", ["access", "audit"]);

/** The connections the authority added. Polls while one waits for the other system (`asked`, `testing`). */
export const useCustomConnections = (enabled = true, waiting = false) =>
  useOversightRead("settings", "listCustomConnections", undefined, {
    enabled,
    refetchInterval: waiting ? 3000 : undefined,
  });
export const useAddConnection = () => useOversightWrite("addConnection", ["settings", "audit"]);
/** Asks the other system to renew an expired connection; it is `asked` again until it answers. */
export const useReconnectConnection = () =>
  useOversightWrite("reconnectConnection", ["settings", "audit"]);
/** Disconnects and forgets an added connection (it frees a place under the limit). */
export const useDisconnectConnection = () =>
  useOversightWrite("disconnectConnection", ["settings", "audit"]);
/** Checks an added connection now; it is `testing` until the server's clock brings the result. */
export const useTestConnection = () => useOversightWrite("testConnection", ["settings", "audit"]);
