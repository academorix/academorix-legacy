/** The landing's reads of the website endpoints (`services/platform/website`). Server only. */
export {
  reportFallback,
  websiteOrigin,
  type FallbackKind,
  type WebsiteRead,
} from "./client.function";
export {
  addOnOf,
  applyCatalogue,
  foundingOfferOf,
  foundingPlacesLeftOf,
  getCatalogue,
  minorOf,
  planOf,
  withCatalogue,
  withPriceTokens,
  wireText,
  type CatalogueRead,
} from "../../constants/website/catalogue.constant";
export {
  promotionEnded,
  promotionsFor,
  winningPromotion,
  type PromotionsRead,
} from "./promotions.function";
export {
  applyStatuses,
  getProviders,
  getStatusMap,
  providerStatusOf,
  shipStatusFor,
  shipStatusOf,
  withAddOnStatuses,
  type ShipStatus,
  type StatusMap,
} from "./status.function";
