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
  type ProcessorKey,
} from "../data-regions";

/*
 * Interim EU hosting (ACA-3137, owner via the CTO, FIG-88, 3 Dec 2026): AWS EU (Paris, eu-west-3) serves
 * the `uae` region meanwhile. The cell reports its TRUE place (never me-central-1, Doha or the UAE as
 * where data is), keeps the academy's region id, and allows nothing the `uae` policy does not. The
 * default path (no host region) is unchanged, object for object.
 */
const paris = interimRegion("eu-interim")!;
const uae = dataRegion("uae")!;

describe("the interim entry", () => {
  it("is AWS eu-west-3, Paris, France, interim, serving uae", () => {
    expect(INTERIM_REGION_REGISTRY.map((r) => r.key)).toEqual(["eu-interim"]);
    expect(paris).toMatchObject({
      key: "eu-interim",
      interim: true,
      cloud: "aws",
      cloudRegion: "eu-west-3",
      serves: "uae",
      flag: "residency.interimEu",
    });
    expect(paris.label.en).toBe("EU (Paris), interim");
    expect(paris.hosting.country).toBe("FR");
    expect(paris.hosting.name).toEqual({
      en: "Paris, France",
      ar: "باريس، فرنسا",
      ru: "Париж, Франция",
    });
    expect(paris.notice).toBe(
      "INTERIM EU HOSTING (eu-west-3): no real academy or child data until the owner signs the interim wording (FIG-88)",
    );
  });

  it("never names Qatar, Doha, the UAE or me-central-1 as where data is", () => {
    const words = JSON.stringify({
      hosting: paris.hosting,
      label: paris.label,
      notice: paris.notice,
    });
    expect(words).not.toMatch(
      /Qatar|Doha|قطر|الدوحة|Катар|Доха|Emirates|UAE|الإمارات|ОАЭ|me-central/,
    );
    expect(paris.hosting.country).not.toBe("QA");
    expect(paris.hosting.country).not.toBe("AE");
  });

  it("copies the uae processor policy use for use (nothing extra), in_region rows inside the cell", () => {
    for (const key of Object.keys(uae.processors) as ProcessorKey[]) {
      const from = uae.processors[key];
      const to = paris.processors[key];
      expect(to.use, key).toBe(from.use);
      expect(to.location, key).toBe(from.use === "in_region" ? "eu-west-3" : from.location);
      expect(to.sendsFrom, key).toBe(from.sendsFrom);
    }
    expect(Object.keys(paris.processors).sort()).toEqual(Object.keys(uae.processors).sort());
    expect(paris.processors.fileScan).toMatchObject({ use: "in_region", location: "eu-west-3" });
    expect(paris.processors.textract.use).toBe("off");
    expect(paris.processors.cloudflareStream.use).toBe("off");
    expect(paris.processors.googleWallet.use).toBe("off");
  });

  it("leaves the region registry as it was", () => {
    expect(dataRegionRegistryProblems(DATA_REGION_REGISTRY)).toEqual([]);
    expect(uae.cloudRegion).toBe("me-central-1");
    expect(uae.hosting?.country).toBe("QA");
    expect(uae.interim).toBeUndefined();
  });
});

describe("regionForEncoreEnv with the host's region", () => {
  it("production-selfhost in eu-west-3 reports Paris under the uae id", () => {
    const r = regionForEncoreEnv("production-selfhost", DATA_REGION_REGISTRY, "eu-west-3");
    expect(r.id).toBe("uae");
    expect(r.status).toBe("live");
    expect(r.cloudRegion).toBe("eu-west-3");
    expect(r.hosting).toBe(paris.hosting);
    expect(r.processors).toBe(paris.processors);
    expect(r.interim).toEqual({ key: "eu-interim", label: paris.label });
    expect(dataRegionHosting(r, "en")).toMatchObject({
      country: "FR",
      name: "Paris, France",
      stored: "Data stored in Paris, France",
      storedIn: "data stored in France",
    });
    expect(dataRegionHosting(r, "ar")?.name).toBe("باريس، فرنسا");
    expect(dataRegionHosting(r, "ru")?.name).toBe("Париж, Франция");
  });

  it("any self-hosted name in eu-west-3 (case and spaces ignored) is interim", () => {
    for (const env of ["production-selfhost", "staging-selfhost", "Prod-Self-Host"]) {
      expect(isSelfhostEnvName(env)).toBe(true);
      expect(regionForEncoreEnv(env, DATA_REGION_REGISTRY, " EU-WEST-3 ").interim?.key).toBe(
        "eu-interim",
      );
    }
  });

  it("is unchanged, the same object, without an interim host region", () => {
    for (const region of [undefined, null, "", "me-central-1", "me-south-1", "eu-west-1"])
      expect(regionForEncoreEnv("production-selfhost", DATA_REGION_REGISTRY, region)).toBe(uae);
    expect(regionForEncoreEnv("production-selfhost")).toBe(uae);
  });

  it("a cell that is not self-hosted ignores the host region (Encore Cloud never sets it)", () => {
    for (const env of ["production-aws", "staging-aws", "staging", "prod", "local", ""]) {
      expect(isSelfhostEnvName(env)).toBe(false);
      expect(interimRegionForEncoreEnv(env, "eu-west-3")).toBeUndefined();
      expect(regionForEncoreEnv(env, DATA_REGION_REGISTRY, "eu-west-3")).toBe(
        regionForEncoreEnv(env),
      );
    }
  });

  it("an interim entry for another region leaves a region as it is", () => {
    const ksa = dataRegion("ksa")!;
    expect(withInterimHosting(ksa, paris)).toBe(ksa);
  });
});

describe("hostedDataRegion (the landing's /trust build)", () => {
  it("is dataRegion itself when the build names no interim entry", () => {
    for (const id of ["uae", "ksa", "bhr", "nope"])
      for (const key of [undefined, null, "", "eu", "EU-INTERIM"])
        expect(hostedDataRegion(id, key)).toBe(dataRegion(id));
  });

  it("shows the true place for the served region when the build names eu-interim", () => {
    const r = hostedDataRegion("uae", "eu-interim")!;
    expect(r.cloudRegion).toBe("eu-west-3");
    expect(r.hosting?.country).toBe("FR");
    expect(r.interim?.key).toBe("eu-interim");
    expect(hostedDataRegion("ksa", "eu-interim")).toBe(dataRegion("ksa"));
  });
});

describe("residency.json (residencyList)", () => {
  it("the default list carries no hostedIn", () => {
    expect("hostedIn" in residencyList()).toBe(false);
  });

  it("the interim list adds the true place and keeps every row", () => {
    const base = residencyList();
    const list = residencyList(undefined, { interim: paris });
    expect(list.leaves).toEqual(base.leaves);
    expect(list.stays).toEqual(base.stays);
    expect(list.hostedIn).toEqual({
      key: "eu-interim",
      interim: true,
      label: "EU (Paris), interim",
      cloud: "aws",
      cloudRegion: "eu-west-3",
      country: "FR",
      place: "Paris, France",
      serves: "uae",
    });
  });
});
