import type { ListMembersQuery } from "../../contracts/access";
import { useOversightRead, useOversightWrite } from "./hooks";

/** The roles, the matrix, who needs someone and what the invite form offers (the members are `useMembers`). */
export const useAccess = (enabled = true) =>
  useOversightRead("access", "getAccess", undefined, { enabled });

/**
 * One cursor page of the members (the first, or a given `cursor`). A list screen reads them with
 * the app's `useCursorList("access", "listMembers", ...)`; this is for a single look (the edit sheet reads the member it opens).
 */
export const useMembers = (query: ListMembersQuery = {}, enabled = true) =>
  useOversightRead("access", "listMembers", query, { enabled, keepPrevious: true });

/** One member, with the revision an edit sends back. */
export const useMember = (officialId: string | null) =>
  useOversightRead(
    "access",
    "getMember",
    { officialId: officialId ?? "" },
    { enabled: officialId !== null },
  );

/** The offices, areas and sports a reach can be made of, for the invite sheet, the edit sheet and the sign-in groups. */
export const useReachOptions = (enabled = true) =>
  useOversightRead("access", "getReachOptions", undefined, { enabled });

/** The approval chains, people with more than one role, recent approvals and covering. */
export const useApprovals = (enabled = true) =>
  useOversightRead("access", "getApprovals", undefined, { enabled });

/** Every change of officials is also a line of the audit log. */
const CHANGED = ["access", "audit"] as const;

export const useInviteOfficial = () => useOversightWrite("inviteOfficial", CHANGED);
export const useResendInvitation = () => useOversightWrite("resendInvitation", CHANGED);
export const useRemindOfficial = () => useOversightWrite("remindOfficial", CHANGED);
export const useUpdateOfficial = () => useOversightWrite("updateOfficial", CHANGED);
export const useRemoveOfficial = () => useOversightWrite("removeOfficial", CHANGED);
export const useDelegateApprovals = () => useOversightWrite("delegateApprovals", CHANGED);

/** The signed-in member's own official photo standing (ACA-1479). */
export const useMyOfficialPhoto = (enabled = true) =>
  useOversightRead("access", "getMyOfficialPhoto", undefined, { enabled });
/** The official photos waiting for an administrator's decision. */
export const useOfficialPhotoReviews = (enabled = true) =>
  useOversightRead("access", "listOfficialPhotoReviews", undefined, { enabled });
export const useSubmitOfficialPhoto = () => useOversightWrite("submitOfficialPhoto", ["access"]);
export const useDecideOfficialPhoto = () => useOversightWrite("decideOfficialPhoto", ["access"]);
