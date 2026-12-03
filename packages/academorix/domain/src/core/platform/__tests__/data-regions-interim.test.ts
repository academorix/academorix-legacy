import { describe, expect, it } from "vitest";

import {
  DATA_REGION_REGISTRY,
  INTERIM_REGION_REGISTRY,
  dataRegion,
  dataRegionHosting,
  dataRegionRegistryProblems,
  hostedDataRegion,
  interimRegion,
  interimRegionForEncoreEnv,
  isSelfhostEnvName,
  regionForEncoreEnv,
  residencyList,
  withInterimHosting,
  type InterimRegion,
  type ProcessorKey,
} from "../data-regions";

/*
 * Interim EU hosting (ACA-3137, owner via the CTO, FIG-88, 3 Dec 2026): AWS EU Milan (eu-south-1, the
 * owner's choice) serves the `uae` region meanwhile, Paris (eu-west-3) kept as the fallback. A cell
 * reports its TRUE place (never me-central-1, Doha or the UAE as where data is), keeps the academy's
 * region id, and allows nothing the `uae` policy does not. The default path (no host region) is
 * unchanged, object for object.
 */
const milan = interimRegion("eu-milan")!;
const paris = interimRegion("eu-paris")!;
const uae = dataRegion("uae")!;
const both: readonly [InterimRegion, string, string, string][] = [
  [milan, "eu-south-1", "IT", "Milan, Italy"],
  [paris, "eu-west-3", "FR", "Paris, France"],
];

describe("the interim entries", () => {
  it("are Milan first (the owner's choice), then Paris (the fallback), both serving uae", () => {
    expect(INTERIM_REGION_REGISTRY.map((r) => r.key)).toEqual(["eu-milan", "eu-paris"]);
    expect(INTERIM_REGION_REGISTRY.map((r) => r.cloudRegion)).toEqual(["eu-south-1", "eu-west-3"]);
    for (const [entry, cloudRegion, country, place] of both) {
      expect(entry).toMatchObject({
        interim: true,
        cloud: "aws",
        cloudRegion,
        serves: "uae",
        flag: "residency.interimEu",
      });
      expect(entry.hosting.country).toBe(country);
      expect(entry.hosting.name.en).toBe(place);
    }
    expect(milan.label.en).toBe("EU (Italy)");
    expect(paris.label.en).toBe("EU (France)");
    expect(milan.hosting.name).toEqual({
      en: "Milan, Italy",
      ar: "ميلانو، إيطاليا",
      ru: "Милан, Италия",
    });
    expect(paris.hosting.name).toEqual({
      en: "Paris, France",
      ar: "باريس، فرنسا",
      ru: "Париж, Франция",
    });
  });

  it("the startup notice is neutral and names the actual region (no 'no real data' sentence)", () => {
    expect(milan.notice).toBe("Interim EU hosting (Milan, eu-south-1)");
    expect(paris.notice).toBe("Interim EU hosting (Paris, eu-west-3)");
    for (const e of INTERIM_REGION_REGISTRY)
      expect(e.notice).not.toMatch(/real|child|import|sign|FIG-88|INTERIM EU HOSTING/);
  });

  it("never names Qatar, Doha, the UAE or me-central-1 as where data is", () => {
    for (const e of INTERIM_REGION_REGISTRY) {
      const words = JSON.stringify({ hosting: e.hosting, label: e.label, notice: e.notice });
      expect(words).not.toMatch(
        /Qatar|Doha|قطر|الدوحة|Катар|Доха|Emirates|UAE|الإمارات|ОАЭ|me-central/,
      );
      expect(e.hosting.country).not.toBe("QA");
      expect(e.hosting.country).not.toBe("AE");
    }
  });

  it("each copies the uae processor policy use for use (nothing extra, nothing off), in_region rows inside its cell", () => {
    for (const [entry, cloudRegion] of both) {
      for (const key of Object.keys(uae.processors) as ProcessorKey[]) {
        const from = uae.processors[key];
        const to = entry.processors[key];
        expect(to.use, key).toBe(from.use);
        expect(to.location, key).toBe(from.use === "in_region" ? cloudRegion : from.location);
        expect(to.sendsFrom, key).toBe(from.sendsFrom);
      }
      expect(Object.keys(entry.processors).sort()).toEqual(Object.keys(uae.processors).sort());
      expect(entry.processors.fileScan).toMatchObject({ use: "in_region", location: cloudRegion });
      expect(entry.processors.textract.use).toBe("off");
    }
  });

  it("leaves the region registry as it was", () => {
    expect(dataRegionRegistryProblems(DATA_REGION_REGISTRY)).toEqual([]);
    expect(uae.cloudRegion).toBe("me-central-1");
    expect(uae.hosting?.country).toBe("QA");
    expect(uae.interim).toBeUndefined();
  });
});

describe("regionForEncoreEnv with the host's region", () => {
  it("production-selfhost in eu-south-1 reports Milan under the uae id, in eu-west-3 Paris", () => {
    for (const [entry, cloudRegion, country, place] of both) {
      const r = regionForEncoreEnv("production-selfhost", DATA_REGION_REGISTRY, cloudRegion);
      expect(r.id).toBe("uae");
      expect(r.status).toBe("live");
      expect(r.cloudRegion).toBe(cloudRegion);
      expect(r.hosting).toBe(entry.hosting);
      expect(r.processors).toBe(entry.processors);
      expect(r.interim).toEqual({ key: entry.key, label: entry.label });
      expect(dataRegionHosting(r, "en")).toMatchObject({ country, name: place });
    }
    const m = regionForEncoreEnv("production-selfhost", DATA_REGION_REGISTRY, "eu-south-1");
    expect(dataRegionHosting(m, "en")).toMatchObject({
      stored: "Data stored in Milan, Italy",
      storedIn: "data stored in Italy",
    });
    expect(dataRegionHosting(m, "ar")?.name).toBe("ميلانو، إيطاليا");
    expect(dataRegionHosting(m, "ru")?.name).toBe("Милан, Италия");
  });

  it("any self-hosted name in an interim region (case and spaces ignored) is interim", () => {
    for (const env of ["production-selfhost", "staging-selfhost", "Prod-Self-Host"]) {
      expect(isSelfhostEnvName(env)).toBe(true);
      expect(regionForEncoreEnv(env, DATA_REGION_REGISTRY, " EU-SOUTH-1 ").interim?.key).toBe(
        "eu-milan",
      );
      expect(regionForEncoreEnv(env, DATA_REGION_REGISTRY, " EU-WEST-3 ").interim?.key).toBe(
        "eu-paris",
      );
    }
  });

  it("is unchanged, the same object, without an interim host region", () => {
    for (const region of [
      undefined,
      null,
      "",
      "me-central-1",
      "me-south-1",
      "eu-west-1",
      "eu-north-1",
    ])
      expect(regionForEncoreEnv("production-selfhost", DATA_REGION_REGISTRY, region)).toBe(uae);
    expect(regionForEncoreEnv("production-selfhost")).toBe(uae);
  });

  it("a cell that is not self-hosted ignores the host region (Encore Cloud never sets it)", () => {
    for (const env of ["production-aws", "staging-aws", "staging", "prod", "local", ""]) {
      expect(isSelfhostEnvName(env)).toBe(false);
      for (const region of ["eu-south-1", "eu-west-3"]) {
        expect(interimRegionForEncoreEnv(env, region)).toBeUndefined();
        expect(regionForEncoreEnv(env, DATA_REGION_REGISTRY, region)).toBe(regionForEncoreEnv(env));
      }
    }
  });

  it("an interim entry for another region leaves a region as it is", () => {
    const ksa = dataRegion("ksa")!;
    expect(withInterimHosting(ksa, milan)).toBe(ksa);
    expect(withInterimHosting(ksa, paris)).toBe(ksa);
  });
});

describe("hostedDataRegion (the landing's /trust build)", () => {
  it("is dataRegion itself when the build names no interim entry", () => {
    for (const id of ["uae", "ksa", "bhr", "nope"])
      for (const key of [undefined, null, "", "eu", "eu-interim", "EU-MILAN"])
        expect(hostedDataRegion(id, key)).toBe(dataRegion(id));
  });

  it("shows the true place for the served region when the build names eu-milan or eu-paris", () => {
    for (const [entry, cloudRegion, country] of both) {
      const r = hostedDataRegion("uae", entry.key)!;
      expect(r.cloudRegion).toBe(cloudRegion);
      expect(r.hosting?.country).toBe(country);
      expect(r.interim?.key).toBe(entry.key);
      expect(hostedDataRegion("ksa", entry.key)).toBe(dataRegion("ksa"));
    }
  });
});

describe("residency.json (residencyList)", () => {
  it("the default list carries no hostedIn", () => {
    expect("hostedIn" in residencyList()).toBe(false);
  });

  it("the interim list adds the true place and keeps every row", () => {
    const base = residencyList();
    const list = residencyList(undefined, { interim: milan });
    expect(list.leaves).toEqual(base.leaves);
    expect(list.stays).toEqual(base.stays);
    expect(list.hostedIn).toEqual({
      key: "eu-milan",
      interim: true,
      label: "EU (Italy)",
      cloud: "aws",
      cloudRegion: "eu-south-1",
      country: "IT",
      place: "Milan, Italy",
      serves: "uae",
    });
    expect(residencyList(undefined, { interim: paris }).hostedIn?.cloudRegion).toBe("eu-west-3");
  });
});
