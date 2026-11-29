import { useWebsiteCatalogue, useWebsitePromotions } from "@academorix/api/react";

/*
 * How many Website changes wait for THIS operator to decide (the sidebar's count, board
 * OpsNavWebsite): promotions in `submitted` and price catalogue versions in `submitted` that the
 * server says this viewer may approve (`canApprove`: holds `website`, and did not submit it).
 *
 * The count is a convenience: while either read has not answered (or failed), it is `null` and
 * the sidebar shows no number, never a wrong one. The reads are open to every operator; the
 * server decides `canApprove`, nothing is worked out here (AGENTS.md rule 5).
 */
export function useWaitingChanges(): number | null {
  const promotions = useWebsitePromotions({ state: "submitted" });
  const catalogue = useWebsiteCatalogue();
  if (!promotions.data || !catalogue.data) return null;
  const promos = promotions.data.promotions.filter((p) => p.canApprove).length;
  const prices = catalogue.data.versions.filter(
    (v) => v.state === "submitted" && v.canApprove,
  ).length;
  return promos + prices;
}
