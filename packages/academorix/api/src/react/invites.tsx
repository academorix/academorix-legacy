import { useQuery } from "@tanstack/react-query";

import { useApi } from "./api-context";
import { usePageWrite } from "./page-write";

/* Family invites, staff side: "Families to chase" and its row actions. */

export const inviteKeys = { toChase: ["invites", "to-chase"] as const };

export const useFamiliesToChase = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: inviteKeys.toChase,
    queryFn: () => api.familiesToChase(),
    enabled,
  });
};
export const useResendFamilyInvite = () => usePageWrite("resendFamilyInvite", ["invites"]);
export const useRevokeFamilyInvite = () => usePageWrite("revokeFamilyInvite", ["invites"]);
export const useConfirmFamilyInviteOnPaper = () =>
  usePageWrite("confirmFamilyInviteOnPaper", ["invites", "athletes"]);
