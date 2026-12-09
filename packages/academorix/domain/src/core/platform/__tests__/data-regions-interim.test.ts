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
  PRODUCTION_SELFHOST_ENV_NAME,
  regionForEncoreEnv,
  residencyList,
  SELFHOST_ENV_NAMES,
  STAGING_SELFHOST_ENV_NAME,
  withInterimHosting,
  isSignedInterimRegion,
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
// ACA-3982 wave r6: the unsigned entry, read from the registry (interimRegion never answers it).
const paris = INTERIM_REGION_REGISTRY.find((e) => e.key === "eu-paris")!;
// ACA-4070 (owner, 9 Dec 2026): Hetzner Helsinki, Finland, signed for data; region code eu-hel-1.
const helsinki = interimRegion("fi-helsinki")!;
const uae = dataRegion("uae")!;
const both: readonly [InterimRegion, string, string, string][] = [
  [milan, "eu-south-1", "IT", "Milan, Italy"],
  [paris, "eu-west-3", "FR", "Paris, France"],
];

describe("the interim entries", () => {
  it("are Milan first (the owner's choice), then Helsinki (Hetzner), then Paris (the fallback), all serving uae", () => {
    expect(INTERIM_REGION_REGISTRY.map((r) => r.key)).toEqual([
      "eu-milan",
      "fi-helsinki",
      "eu-paris",
    ]);
    expect(INTERIM_REGION_REGISTRY.map((r) => r.cloudRegion)).toEqual([
      "eu-south-1",
      "eu-hel-1",
      "eu-west-3",
    ]);
    expect(helsinki).toMatchObject({
      interim: true,
      cloud: "hetzner",
      cloudRegion: "eu-hel-1",
      serves: "uae",
      flag: "residency.interimEu",
      signed: true,
    });
    expect(helsinki.hosting.country).toBe("FI");
    expect(helsinki.label.en).toBe("EU (Finland)");
    expect(helsinki.hosting.name).toEqual({
      en: "Helsinki, Finland",
      ar: "هلسنكي، فنلندا",
      ru: "Хельсинки, Финляндия",
    });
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
    // the registry hosts the UAE cell in Helsinki, Finland, for now (legal v1.0.6, Hetzner pack W2, ACA-4070)
    expect(uae.hosting?.country).toBe("FI");
    expect(uae.interim).toBeUndefined();
  });
});

describe("regionForEncoreEnv with the host's region", () => {
  it("production-selfhost in eu-south-1 reports Milan under the uae id", () => {
    for (const [entry, cloudRegion, country, place] of both.filter(([e]) => e.signed)) {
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

  it("both exact self-hosted names in an interim region (the region's case and spaces ignored) are interim", () => {
    for (const env of ["production-selfhost", "staging-selfhost"]) {
      expect(isSelfhostEnvName(env)).toBe(true);
      expect(regionForEncoreEnv(env, DATA_REGION_REGISTRY, " EU-SOUTH-1 ").interim?.key).toBe(
        "eu-milan",
      );
      // ACA-3982 wave r6: the unsigned entry's region is refused, no interim place, no words
      const p = regionForEncoreEnv(env, DATA_REGION_REGISTRY, " EU-WEST-3 ");
      expect(p.interim).toBeUndefined();
      expect(p.cloudRegion).toBeNull();
      expect(p.hosting).toBeNull();
    }
  });

  it("is unchanged, the same object, in the registry's own region (me-central-1)", () => {
    expect(regionForEncoreEnv("production-selfhost", DATA_REGION_REGISTRY, "me-central-1")).toBe(
      uae,
    );
  });

  it("ACA-3982: off interim hosting it reports its active region, none when the host says nothing known", () => {
    // wave r6: me-south-1 (planned bhr, no words of its own) is refused, never given uae's words
    for (const region of [
      undefined,
      null,
      "",
      "eu-west-1",
      "eu-north-1",
      "me-south-1",
      "eu-west-3",
    ]) {
      const cell = regionForEncoreEnv("production-selfhost", DATA_REGION_REGISTRY, region);
      expect(cell.id).toBe("uae");
      expect(cell.cloudRegion).toBeNull();
      expect(cell.hosting).toBeNull();
      expect(cell.interim).toBeUndefined();
      expect(cell.processors.fileScan.location).toBeNull();
    }
    expect(regionForEncoreEnv("production-selfhost").cloudRegion).toBeNull();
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

/*
 * ACA-3982 wave r6 (Lukas security review, 3 Dec): eu-west-3 needs a NEW owner signature (runway.yaml
 * regions.data does not list it). Until then its entry is refused everywhere, fail closed.
 */
describe("wave r6: the unsigned interim entry (eu-west-3) is refused everywhere", () => {
  it("only the entries whose region runway.yaml lists are signed", () => {
    expect(INTERIM_REGION_REGISTRY.filter((e) => e.signed).map((e) => e.cloudRegion)).toEqual([
      "eu-south-1",
      "eu-hel-1",
    ]);
    expect(isSignedInterimRegion(milan)).toBe(true);
    expect(isSignedInterimRegion(helsinki)).toBe(true);
    expect(isSignedInterimRegion(paris)).toBe(false);
    expect(isSignedInterimRegion(null)).toBe(false);
    expect(isSignedInterimRegion(undefined)).toBe(false);
  });

  it("interimRegion and interimRegionForEncoreEnv never answer it", () => {
    expect(interimRegion("eu-paris")).toBeUndefined();
    for (const env of SELFHOST_ENV_NAMES)
      for (const region of ["eu-west-3", " EU-WEST-3 "])
        expect(interimRegionForEncoreEnv(env, region), `${env} ${region}`).toBeUndefined();
  });

  it("withInterimHosting, hostedDataRegion and residencyList ignore it", () => {
    expect(withInterimHosting(uae, paris)).toBe(uae);
    expect(hostedDataRegion("uae", "eu-paris")).toBe(uae);
    expect("hostedIn" in residencyList(undefined, { interim: paris })).toBe(false);
  });
});

/*
 * Wave h5 (CTO, 3 Dec): the self-hosted names are EXACT, `production-selfhost` (the production image's
 * env_name, RUNBOOK-PROD.md section 12) and `staging-selfhost` (gen-infra-config.mjs's default, the name
 * up.sh and docker-compose.yml run under). A lookalike never reads the host region, so it is never
 * interim and never forces residency.interimEu on.
 */
describe("isSelfhostEnvName: the exact names only", () => {
  const LOOKALIKES: readonly (string | null | undefined)[] = [
    "selfhost-dev",
    "my-selfhost",
    "production-selfhost-x",
    "PRODUCTION-SELFHOST",
    "Production-Selfhost",
    "STAGING-SELFHOST",
    "staging-selfhost-2",
    "my-staging-selfhost",
    " production-selfhost",
    "production-selfhost ",
    "production-self-host",
    "Prod-Self-Host",
    "selfhost",
    "self-host",
    "",
    undefined,
    null,
  ];

  it("matches production-selfhost and staging-selfhost, and the list is exactly those two", () => {
    expect(isSelfhostEnvName("production-selfhost")).toBe(true);
    expect(isSelfhostEnvName("staging-selfhost")).toBe(true);
    expect(PRODUCTION_SELFHOST_ENV_NAME).toBe("production-selfhost");
    expect(STAGING_SELFHOST_ENV_NAME).toBe("staging-selfhost");
    expect([...SELFHOST_ENV_NAMES]).toEqual(["production-selfhost", "staging-selfhost"]);
    for (const env of SELFHOST_ENV_NAMES) expect(isSelfhostEnvName(env)).toBe(true);
  });

  it("refuses every lookalike, an empty name and an unset one", () => {
    for (const env of LOOKALIKES) expect(isSelfhostEnvName(env), JSON.stringify(env)).toBe(false);
  });

  it("a lookalike in an interim region is never interim and reports the default region", () => {
    for (const env of LOOKALIKES) {
      if (typeof env !== "string") continue;
      for (const region of ["eu-south-1", "eu-west-3", " EU-SOUTH-1 "]) {
        expect(interimRegionForEncoreEnv(env, region), `${env} ${region}`).toBeUndefined();
        const r = regionForEncoreEnv(env, DATA_REGION_REGISTRY, region);
        expect(r.interim, `${env} ${region}`).toBeUndefined();
        expect(r).toBe(regionForEncoreEnv(env));
      }
    }
  });
});

describe("hostedDataRegion (the landing's /trust build)", () => {
  it("is dataRegion itself when the build names no interim entry", () => {
    for (const id of ["uae", "ksa", "bhr", "nope"])
      for (const key of [undefined, null, "", "eu", "eu-interim", "EU-MILAN"])
        expect(hostedDataRegion(id, key)).toBe(dataRegion(id));
  });

  it("shows the true place for the served region when the build names eu-milan (signed)", () => {
    for (const [entry, cloudRegion, country] of both.filter(([e]) => e.signed)) {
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
    // ACA-3982 wave r6: the unsigned entry is never a place the list names
    expect(residencyList(undefined, { interim: paris }).hostedIn).toBeUndefined();
  });
});
