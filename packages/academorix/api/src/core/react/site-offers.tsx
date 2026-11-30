import { useQuery } from "@tanstack/react-query";

import { useApi } from "./api-context";

/*
 * The website's offers (sites revamp wave 3g), over `SiteOffersApi` (src/core/comms/site-offers.ts). The
 * server decides who may change offers (`allowed`); this hook never does.
 *
 *   useSiteOfferChoices   the Choose offers drawer: the sibling rule, promotions and early-bird
 *                         offers of Finance (ended ones marked) and the camps an offer can name
 */

export const siteOfferKeys = { choices: ["marketing", "site-offers"] as const };

/** What the Choose offers drawer lists; `enabled` false until the drawer or panel opens. */
export function useSiteOfferChoices(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: siteOfferKeys.choices,
    queryFn: () => api.siteOfferChoices(),
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
  });
}
