import type { HttpRoutes } from "./routes";

/*
 * The website's offers (`SiteOffersApi`, src/core/comms/site-offers.ts) over `marketing`. Spread into
 * `HTTP_ROUTES` (routes.ts); its own file so parallel lanes don't edit the same table.
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const SITE_OFFERS_ROUTES: HttpRoutes = {
  siteOfferChoices: {
    service: "marketing",
    endpoint: "GET /marketing/site/offers",
    impl: (c) => () => wire(c.enc.marketing.siteOfferChoices()),
  },
};
