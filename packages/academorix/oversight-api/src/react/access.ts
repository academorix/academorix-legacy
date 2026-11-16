import { useOversightRead, useOversightWrite } from "./hooks";

/** Officials, their roles and reach, and the matrix of what each role may do. */
export const useAccess = (enabled = true) =>
  useOversightRead("access", "getAccess", undefined, { enabled });

/** The approval chains, people with more than one role, recent approvals and covering. */
export const useApprovals = (enabled = true) =>
  useOversightRead("access", "getApprovals", undefined, { enabled });

/** Every change of officials is also a line of the audit log. */
const CHANGED = ["access", "audit"] as const;

export const useInviteOfficial = () => useOversightWrite("inviteOfficial", CHANGED);
export const useRemindOfficial = () => useOversightWrite("remindOfficial", CHANGED);
export const useUpdateOfficial = () => useOversightWrite("updateOfficial", CHANGED);
export const useRemoveOfficial = () => useOversightWrite("removeOfficial", CHANGED);
export const useDelegateApprovals = () => useOversightWrite("delegateApprovals", CHANGED);
