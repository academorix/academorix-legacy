import { describe, expect, it } from "vitest";

import { CONTRACT_METHODS } from "../core/generated/academorix-client";
import { HTTP_ROUTES } from "../core/http/routes";

/*
 * The website's offers (SiteOffersApi, wave 3g): one read for the Choose offers drawer, over
 * marketing, linked to the Encore client; choosing offers and the announcement's dates and offer
 * travel inside the document the editor already saves.
 */

describe("SiteOffersApi", () => {
  it("is served by marketing's GET /marketing/site/offers", () => {
    expect(HTTP_ROUTES.siteOfferChoices).toMatchObject({
      service: "marketing",
      endpoint: "GET /marketing/site/offers",
    });
    expect(CONTRACT_METHODS.siteOfferChoices).toMatchObject({
      part: "SiteOffersApi",
      service: "marketing",
      endpoint: "GET /marketing/site/offers",
      encore: ["marketing.siteOfferChoices"],
      idempotent: false,
    });
  });

  it("has no write of its own: the offers are part of the saved document", () => {
    const own = Object.entries(CONTRACT_METHODS)
      .filter(([, m]) => m.part === "SiteOffersApi")
      .map(([name]) => name);
    expect(own).toEqual(["siteOfferChoices"]);
  });
});
