import { describe, expect, it } from "vitest";

import {
  ACTIVE_REGION_UNKNOWN,
  DATA_REGION_REGISTRY,
  INTERIM_REGION_REGISTRY,
  activeCloudRegion,
  dataRegion,
  regionForEncoreEnv,
  withActiveCloudRegion,
  type DataRegion,
} from "../data-regions";

/*
 * The ONE active runtime region (ACA-3982, CTO 3 Dec 2026, cutover-blocking): every runtime region a
 * cell uses derives from `activeCloudRegion` (the environment name + `ACADEMORIX_SELFHOST_REGION`),
 * never a hard-coded me-central-1, and a self-hosted cell whose host region is unset or unknown has
 * none at all (fail closed: its callers refuse email and uploads).
 */
const uae = dataRegion("uae")!;

describe("activeCloudRegion: one active region per cell", () => {
  it("production-selfhost in eu-south-1 is eu-south-1, the cell's cloud region and its file scan too", () => {
    expect(activeCloudRegion("production-selfhost", "eu-south-1")).toBe("eu-south-1");
    expect(activeCloudRegion("production-selfhost", " EU-SOUTH-1 ")).toBe("eu-south-1");
    const cell = regionForEncoreEnv("production-selfhost", DATA_REGION_REGISTRY, "eu-south-1");
    expect(cell.cloudRegion).toBe("eu-south-1");
    expect(cell.processors.fileScan.use).toBe("in_region");
    expect(cell.processors.fileScan.location).toBe("eu-south-1");
    expect(cell.id).toBe("uae");
  });

  it("staging-selfhost in eu-north-1 is eu-north-1, the cell's cloud region and its file scan too", () => {
    expect(activeCloudRegion("staging-selfhost", "eu-north-1")).toBe("eu-north-1");
    const cell = regionForEncoreEnv("staging-selfhost", DATA_REGION_REGISTRY, "eu-north-1");
    expect(cell.cloudRegion).toBe("eu-north-1");
    expect(cell.processors.fileScan.location).toBe("eu-north-1");
    // wave r6: the served region's hosting words are its own cloud region's, never borrowed
    expect(cell.hosting).toBeNull();
  });

  it("the served region's own cloud region still resolves, with its own words", () => {
    expect(activeCloudRegion("production-selfhost", "me-central-1")).toBe("me-central-1");
    expect(regionForEncoreEnv("production-selfhost", DATA_REGION_REGISTRY, "me-central-1")).toBe(
      uae,
    );
    // Off a self-host the served region's own cloud region, from the registry, the host never read.
    for (const name of ["production-aws", "staging-aws", "prod", "staging", "", "local"]) {
      expect(activeCloudRegion(name, undefined)).toBe(uae.cloudRegion);
      expect(activeCloudRegion(name, "eu-south-1")).toBe(uae.cloudRegion);
      expect(regionForEncoreEnv(name, DATA_REGION_REGISTRY, "eu-north-1")).toBe(uae);
    }
  });

  it.each([
    undefined,
    null,
    "",
    "   ",
    "us-east-1",
    "eu-west-1",
    "me-central1",
    "mars",
    "eu-south-1x",
  ])(
    "a self-host with host region %j has NO active region (fail closed, never the UAE default)",
    (host) => {
      for (const name of ["production-selfhost", "staging-selfhost"]) {
        expect(activeCloudRegion(name, host)).toBeNull();
        const cell = regionForEncoreEnv(name, DATA_REGION_REGISTRY, host);
        expect(cell.cloudRegion).toBeNull();
        expect(cell.processors.fileScan.location).toBeNull();
        expect(cell.hosting).toBeNull();
      }
      expect(activeCloudRegion("production-aws", host, { selfHosted: true })).toBeNull();
    },
  );

  it("eu-north-1 is the staging place only: production can never take it", () => {
    expect(activeCloudRegion("production-selfhost", "eu-north-1")).toBeNull();
    expect(activeCloudRegion("production-aws", "eu-north-1", { selfHosted: true })).toBeNull();
    expect(activeCloudRegion("staging-selfhost", "eu-north-1")).toBe("eu-north-1");
  });

  it("the self-host marker makes any name read the host region (a marked production-aws)", () => {
    expect(activeCloudRegion("production-aws", "eu-south-1", { selfHosted: true })).toBe(
      "eu-south-1",
    );
    expect(activeCloudRegion("production-aws", undefined, { selfHosted: true })).toBeNull();
  });

  it("withActiveCloudRegion moves only the cloud region and in-region locations", () => {
    expect(withActiveCloudRegion(uae, uae.cloudRegion)).toBe(uae);
    const moved = withActiveCloudRegion(uae, "eu-west-3");
    expect(moved.cloudRegion).toBe("eu-west-3");
    for (const [key, p] of Object.entries(moved.processors)) {
      const before = uae.processors[key as keyof typeof uae.processors];
      expect(p.use).toBe(before.use);
      expect(p.location).toBe(before.use === "in_region" ? "eu-west-3" : before.location);
    }
    // wave r6: moved away from its own cloud region, a region reports no hosting words at all
    expect(moved.hosting).toBeNull();
    expect(withActiveCloudRegion(uae, null).hosting).toBeNull();
    expect(ACTIVE_REGION_UNKNOWN).toBe("region_unknown");
  });
});

/*
 * ACA-3982 wave r6 (Lukas security review, 3 Dec): a region without its own reviewed hosting words is
 * REFUSED as active, never given another region's words. me-south-1 is the cloud region of `bhr`, a
 * `planned` region with no hosting words, so it is never active; eu-west-3 is the cloud region of an
 * interim entry the owner has not signed (runway.yaml regions.data does not list it), refused everywhere.
 */
describe("wave r6: no borrowed hosting words, unsigned and planned regions refused", () => {
  const SELF_HOSTS = ["production-selfhost", "staging-selfhost"] as const;

  it.each(["me-south-1", " ME-SOUTH-1 ", "eu-west-3", " EU-WEST-3 "])(
    "%j is refused as active on every self-host (fail closed, no words, no region)",
    (host) => {
      for (const name of SELF_HOSTS) {
        expect(activeCloudRegion(name, host)).toBeNull();
        const cell = regionForEncoreEnv(name, DATA_REGION_REGISTRY, host);
        expect(cell.cloudRegion).toBeNull();
        expect(cell.hosting).toBeNull();
        expect(cell.interim).toBeUndefined();
        expect(cell.processors.fileScan.location).toBeNull();
      }
      expect(activeCloudRegion("production-aws", host, { selfHosted: true })).toBeNull();
    },
  );

  it("a planned region (bhr) is never active, whatever its cloud region", () => {
    const bhr = dataRegion("bhr")!;
    expect(bhr.status).toBe("planned");
    expect(bhr.hosting).toBeNull();
    expect(bhr.cloudRegion).toBe("me-south-1");
    expect(activeCloudRegion("production-selfhost", bhr.cloudRegion)).toBeNull();
    // a planned region that had words would still be refused: only a live region is ever active
    const reg: readonly DataRegion[] = DATA_REGION_REGISTRY.map((r) =>
      r.id === "bhr" ? { ...r, hosting: dataRegion("uae")!.hosting } : r,
    );
    expect(activeCloudRegion("production-selfhost", "me-south-1", { registry: reg })).toBeNull();
  });

  it("a live region without hosting words is refused too", () => {
    const reg: readonly DataRegion[] = DATA_REGION_REGISTRY.map((r) =>
      r.id === "bhr" ? { ...r, status: "live" } : r,
    );
    expect(activeCloudRegion("production-selfhost", "me-south-1", { registry: reg })).toBeNull();
  });

  it("no region ever reports another region's hosting words", () => {
    const own = new Map<unknown, string | null>();
    for (const r of DATA_REGION_REGISTRY) if (r.hosting) own.set(r.hosting, r.cloudRegion);
    for (const e of INTERIM_REGION_REGISTRY) own.set(e.hosting, e.cloudRegion);
    const hosts = [
      undefined,
      "",
      "me-central-1",
      "me-south-1",
      "eu-south-1",
      "eu-west-3",
      "eu-north-1",
      "eu-west-1",
      "us-east-1",
    ];
    const names = ["production-selfhost", "staging-selfhost", "production-aws", "staging", "local"];
    for (const name of names)
      for (const host of hosts) {
        const cell = regionForEncoreEnv(name, DATA_REGION_REGISTRY, host);
        if (cell.hosting === null) continue;
        // words are only ever reported together with the cloud region they were written for
        expect(own.has(cell.hosting), `${name} ${host}`).toBe(true);
        expect(cell.cloudRegion, `${name} ${host}`).toBe(own.get(cell.hosting));
      }
  });
});
