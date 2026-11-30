import type { ApprovalsQuery } from "../../contracts/approvals";
import { useOversightInfiniteList, useOversightRead, useOversightWrite } from "./hooks";

/*
 * The approvals engine (`contracts/approvals.ts`). A governed write (`useIssueCaseStep`,
 * `useApproveRequest`, `useSaveStandardChange`, `useRequestPackPublication`) answers
 * `pending_approval` with an `approvalId` instead of the record: tell the two apart with
 * `isPendingApproval(answer)`. The approvers' inbox, one approval and the decisions are here.
 */

/** The rules (which action which chain governs, who decides) and whether governing is on. */
export const useApprovalRules = (enabled = true) =>
  useOversightRead("access", "listApprovalRules", undefined, { enabled });

/**
 * One page of approvals: `scope` `mine` (waiting for the caller: the inbox), `requested` or `all`,
 * with the counts of the tabs. Use `useApprovalInboxPages` for a list that loads more.
 */
export const useApprovalInbox = (query: ApprovalsQuery = {}, enabled = true) =>
  useOversightRead("access", "listApprovals", query, { enabled, keepPrevious: true });

/** The same list, a cursor page at a time. */
export const useApprovalInboxPages = (query: Omit<ApprovalsQuery, "cursor"> = {}) =>
  useOversightInfiniteList("access", "listApprovals", query);

/** One approval with its steps; `null` until an id is chosen. */
export const useApproval = (approvalId: string | null) =>
  useOversightRead(
    "access",
    "getApproval",
    { approvalId: approvalId ?? "" },
    { enabled: approvalId !== null },
  );

/**
 * What an approval changes: the inbox, and, when the last step approves, the case, request,
 * standard or pack it was about (and everything that counts them), and the audit log.
 */
const DECIDED = [
  "access",
  "cases",
  "requests",
  "standards",
  "session",
  "overview",
  "academies",
  "entities",
  "map",
  "academySide",
  "audit",
] as const;

/** Approves or declines the current step. A step-up call (`reauth_required` when stale). */
export const useDecideApproval = () => useOversightWrite("decideApproval", DECIDED);

/** The official who asked takes the request back while it waits. */
export const useWithdrawApproval = () =>
  useOversightWrite("withdrawApproval", ["access", "cases", "requests", "standards", "audit"]);
