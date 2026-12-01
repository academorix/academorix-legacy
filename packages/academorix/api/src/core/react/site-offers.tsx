import { endpointKeys } from "../generated/query-keys";

/*
 * The website's offers (sites revamp wave 3g), over `SiteOffersApi` (src/core/comms/site-offers.ts). The
 * server decides who may change offers (`allowed`); this hook never does.
 *
 *   useSiteOfferChoices   the Choose offers drawer: the sibling rule, promotions and early-bird
 *                         offers of Finance (ended ones marked) and the camps an offer can name
 *
 * Generated (ACA-183): the read comes from `generated/hooks/marketing.ts` (`pnpm gen:hooks`;
 * resource "marketing" in services/endpoints.json, the "marketing" domain of hooks.config.json).
 * `enabled` is false until the drawer or panel opens; a failure is an answer, so it is not retried
 * and a focus never refetches it. Nothing here is hand-written.
 */

export const siteOfferKeys = { choices: endpointKeys.marketing.siteOfferChoices() };

export { useSiteOfferChoices } from "../generated/hooks/marketing";
