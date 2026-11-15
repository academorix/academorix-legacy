import { useOversightRead, useOversightWrite } from "./hooks";

/*
 * The approval chains and connections an authority added (boards CcApprovalChain and
 * CcConnections). Adding one is also a line of the audit log, so the audit reads are asked again.
 */

export const useApprovalChains = (enabled = true) =>
  useOversightRead("access", "listApprovalChains", undefined, { enabled });
export const useAddApprovalChain = () => useOversightWrite("addApprovalChain", ["access", "audit"]);

export const useCustomConnections = (enabled = true) =>
  useOversightRead("settings", "listCustomConnections", undefined, { enabled });
export const useAddConnection = () => useOversightWrite("addConnection", ["settings", "audit"]);
