import { describe, expect, it } from "vitest";

import { CONTRACT_METHODS } from "../core/generated/academorix-client";
import { HTTP_ROUTES } from "../core/http/routes";

/*
 * The Teams page (SiteTeamsApi, wave 3h): one read and a staged write over marketing, linked to the
 * Encore client; every write carries an idempotency key.
 */

describe("SiteTeamsApi", () => {
  it("is served by marketing's /marketing/site/teams routes", () => {
    const want = {
      siteTeams: ["GET /marketing/site/teams", false],
      stageSiteTeams: ["PUT /marketing/site/teams", true],
      discardSiteTeams: ["POST /marketing/site/teams/discard", true],
      publishSiteTeams: ["POST /marketing/site/teams/publish", true],
    } as const;
    for (const [name, [endpoint, idempotent]] of Object.entries(want)) {
      expect(HTTP_ROUTES[name as keyof typeof want]).toMatchObject({
        service: "marketing",
        endpoint,
      });
      expect(CONTRACT_METHODS[name as keyof typeof want]).toMatchObject({
        part: "SiteTeamsApi",
        service: "marketing",
        endpoint,
        encore: [`marketing.${name}`],
        idempotent,
      });
    }
  });

  it("owns exactly these four methods", () => {
    expect(
      Object.entries(CONTRACT_METHODS)
        .filter(([, m]) => m.part === "SiteTeamsApi")
        .map(([n]) => n)
        .sort(),
    ).toEqual(["discardSiteTeams", "publishSiteTeams", "siteTeams", "stageSiteTeams"]);
  });
});
