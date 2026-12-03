import { describe, expect, it } from "vitest";

import {
  ACTIVE_REGION_UNKNOWN,
  DATA_REGION_REGISTRY,
  activeCloudRegion,
  dataRegion,
  regionForEncoreEnv,
  withActiveCloudRegion,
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
    // the hosting words are not the runtime region's (display stays the honest-region lane's)
    expect(cell.hosting).toBe(uae.hosting);
  });

  it("the GCC default pair still resolves while it is the active region", () => {
    expect(activeCloudRegion("production-selfhost", "me-central-1")).toBe("me-central-1");
    expect(activeCloudRegion("production-selfhost", "me-south-1")).toBe("me-south-1");
    expect(regionForEncoreEnv("production-selfhost", DATA_REGION_REGISTRY, "me-central-1")).toBe(
      uae,
    );
    const bahrain = regionForEncoreEnv("production-selfhost", DATA_REGION_REGISTRY, "me-south-1");
    expect(bahrain.cloudRegion).toBe("me-south-1");
    expect(bahrain.processors.fileScan.location).toBe("me-south-1");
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
    expect(moved.hosting).toBe(uae.hosting);
    expect(ACTIVE_REGION_UNKNOWN).toBe("region_unknown");
  });
});
