import { DATA_REGION_IDS, DATA_REGION_REGISTRY, dataRegion } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { AUTHORITY_DEFINITIONS } from "../core/fixture/authorities";
import { createFixtureOversightApi } from "../core/fixture/index";

/*
 * An authority's data region is a region of the platform's registry (ADR 0046), typed and never
 * free text. The sample authorities are invented, but their region is not: it is one the registry
 * has, named the way the registry names it.
 */

describe("an authority's data region", () => {
  it("is a region of the registry, with the registry's own names", () => {
    for (const { authority, profile } of AUTHORITY_DEFINITIONS) {
      const region = dataRegion(profile.dataRegion.key);
      expect(region, authority.id).toBeDefined();
      expect(DATA_REGION_IDS, authority.id).toContain(profile.dataRegion.key);
      expect(profile.dataRegion.label.en, authority.id).toBe(region!.name.en);
      expect(profile.dataRegion.label.ar, authority.id).toBe(region!.name.ar);
    }
  });

  it("is a region where an authority's data can live today: one the registry runs", () => {
    for (const { authority, profile } of AUTHORITY_DEFINITIONS) {
      const region = DATA_REGION_REGISTRY.find((r) => r.id === profile.dataRegion.key);
      expect(region?.status, authority.id).toBe("live");
    }
  });

  it("is what the session answers (the public sign-in context does not carry the profile)", async () => {
    for (const { authority, profile } of AUTHORITY_DEFINITIONS) {
      const api = createFixtureOversightApi({ latencyMs: 0, authorityId: authority.id });
      const official = (await api.demo!.listDemoOfficials())[0]!;
      await api.demo!.signInAs({ officialId: official.id, idempotencyKey: "region-session" });
      const context = await api.getSession();
      expect(context.profile.dataRegion).toEqual(profile.dataRegion);
    }
  });
});
