import { describe, expect, it } from "vitest";

import {
  DATA_REGION_REGISTRY,
  INTERIM_REGION_REGISTRY,
  STAGING_REGION_REGISTRY,
  STAGING_SELFHOST_ENV_NAME,
  dataRegion,
  hostedDataRegion,
  interimRegion,
  interimRegionForEncoreEnv,
  regionForEncoreEnv,
  residencyList,
  selfhostRegionRefused,
  shownDataRegions,
  stagingRegionForEncoreEnv,
} from "../data-regions";
import { parseResidencyStatus, residencyDisplay, residencyStatus } from "../residency-display";

/*
 * The staging place label (ACA-3137 wave h4, CTO 3 Dec 2026): "EU (Sweden), staging" for the
 * self-hosted staging box in AWS eu-north-1. Test data only. Valid ONLY for the exact staging
 * self-hosted environment name; production (and every other environment) can never pick it, and it is
 * in no production list, /trust answer or residency.json.
 */
const sweden = STAGING_REGION_REGISTRY[0]!;
const uae = dataRegion("uae")!;

/** Every environment name that is not the staging self-hosted one. */
const OTHER_ENVS = [
  "production-selfhost",
  "production-aws",
  "production",
  "prod",
  "staging-aws",
  "staging",
  "Staging-Selfhost",
  "staging-selfhost-2",
  "my-staging-selfhost",
  "staging-self-host",
  " staging-selfhost",
  "local",
  "",
];

describe("the staging place entry", () => {
  it("is one entry: EU (Sweden), staging, AWS eu-north-1, for staging-selfhost only, test data", () => {
    expect(STAGING_SELFHOST_ENV_NAME).toBe("staging-selfhost");
    expect(STAGING_REGION_REGISTRY).toHaveLength(1);
    expect(sweden).toEqual({
      key: "eu-sweden-staging",
      label: {
        en: "EU (Sweden), staging",
        ar: "الاتحاد الأوروبي (السويد)، بيئة الاختبار",
        ru: "ЕС (Швеция), тестовая среда",
      },
      cloud: "aws",
      cloudRegion: "eu-north-1",
      envName: "staging-selfhost",
      stage: "staging",
      testDataOnly: true,
    });
  });

  it("is in no production list: not a data region, not an interim entry, not shown", () => {
    const keys = (xs: readonly object[]) => JSON.stringify(xs);
    for (const list of [DATA_REGION_REGISTRY, INTERIM_REGION_REGISTRY, shownDataRegions()]) {
      expect(keys(list)).not.toMatch(/eu-sweden-staging|Sweden|eu_sweden/);
      expect(list.map((r) => ("cloudRegion" in r ? r.cloudRegion : null))).not.toContain(
        "eu-north-1",
      );
    }
    expect(interimRegion("eu-sweden-staging")).toBeUndefined();
    expect(hostedDataRegion("uae", "eu-sweden-staging")).toBe(uae);
    expect(JSON.stringify(residencyList())).not.toMatch(/eu-sweden-staging|Sweden|eu_sweden/);
  });
});

describe("staging-selfhost + eu-north-1: the staging place is active", () => {
  it("answers the entry for the exact env name, any case or spacing of the region", () => {
    for (const r of ["eu-north-1", " EU-NORTH-1 ", "Eu-North-1"])
      expect(stagingRegionForEncoreEnv("staging-selfhost", r)).toBe(sweden);
    expect(selfhostRegionRefused("staging-selfhost", "eu-north-1")).toBe(false);
  });

  it("the public answer names it active (not temporary, its cloud region, nothing paused)", () => {
    const s = residencyStatus(
      null,
      uae,
      stagingRegionForEncoreEnv("staging-selfhost", "eu-north-1"),
    );
    expect(s).toEqual({
      active: {
        key: "eu-sweden-staging",
        labelKey: "region.eu_sweden_staging",
        providerRegion: "eu-north-1",
        temporary: false,
      },
      paused: [],
    });
  });

  it("never becomes an interim entry, the platform flag rule or the region a cell reports", () => {
    expect(interimRegionForEncoreEnv("staging-selfhost", "eu-north-1")).toBeUndefined();
    // ACA-3982: the cell's runtime region is its active one (eu-north-1); id and interim stay, and
    // (wave r6) it reports no hosting words: the served region's words are never borrowed.
    const cell = regionForEncoreEnv("staging-selfhost", DATA_REGION_REGISTRY, "eu-north-1");
    expect(cell.id).toBe("uae");
    expect(cell.interim).toBeUndefined();
    expect(cell.hosting).toBeNull();
    expect(cell.cloudRegion).toBe("eu-north-1");
  });

  it("is not active for staging-selfhost in any other region", () => {
    for (const r of [
      undefined,
      null,
      "",
      "me-central-1",
      "me-south-1",
      "eu-south-1",
      "eu-west-3",
    ]) {
      expect(stagingRegionForEncoreEnv("staging-selfhost", r)).toBeUndefined();
      expect(selfhostRegionRefused("staging-selfhost", r)).toBe(false);
    }
  });
});

describe("production (and every other env) + eu-north-1: refused, never active", () => {
  it("production-selfhost in eu-north-1 never gets the staging place, and the region is refused", () => {
    expect(stagingRegionForEncoreEnv("production-selfhost", "eu-north-1")).toBeUndefined();
    expect(selfhostRegionRefused("production-selfhost", "eu-north-1")).toBe(true);
    expect(selfhostRegionRefused("production-selfhost", " EU-NORTH-1 ")).toBe(true);
  });

  it("every environment that is not exactly staging-selfhost is refused eu-north-1", () => {
    for (const env of OTHER_ENVS) {
      expect(stagingRegionForEncoreEnv(env, "eu-north-1"), env).toBeUndefined();
      expect(selfhostRegionRefused(env, "eu-north-1"), env).toBe(true);
    }
  });

  it("a production cell never reports Sweden or eu-north-1 as where data is", () => {
    for (const env of ["production-selfhost", "production-aws", "prod"]) {
      const region = regionForEncoreEnv(env, DATA_REGION_REGISTRY, "eu-north-1");
      expect(region.cloudRegion, env).not.toBe("eu-north-1");
      expect(JSON.stringify(region.hosting), env).not.toMatch(/Sweden|Stockholm/);
      expect(region.interim, env).toBeUndefined();
    }
  });

  it("other regions are not refused by this rule (the GCC and interim regions keep their own rules)", () => {
    for (const r of [undefined, null, "", "me-central-1", "me-south-1", "eu-south-1", "eu-west-3"])
      expect(selfhostRegionRefused("production-selfhost", r)).toBe(false);
  });
});

describe("pages never show the staging place", () => {
  it("is never a row of the interim region display", () => {
    for (const interim of INTERIM_REGION_REGISTRY)
      expect(residencyDisplay(interim)?.map((r) => r.key) ?? []).not.toContain("eu-sweden-staging");
  });

  it("the page's strict reader refuses a staging answer (/trust then shows its fallback words)", () => {
    const s = residencyStatus(null, uae, sweden);
    expect(parseResidencyStatus(JSON.parse(JSON.stringify(s)))).toBeNull();
    expect(
      parseResidencyStatus({
        active: {
          key: "eu-sweden-staging",
          labelKey: "region.eu_sweden_staging",
          providerRegion: "eu-north-1",
          temporary: true,
        },
        paused: [],
      }),
    ).toBeNull();
  });

  it("an interim entry wins over the staging place (they never meet: different regions)", () => {
    const milan = interimRegion("eu-milan")!;
    expect(residencyStatus(milan, uae, sweden).active.key).toBe("eu-milan");
  });
});
