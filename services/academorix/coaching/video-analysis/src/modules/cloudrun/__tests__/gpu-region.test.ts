// Academorix file contract:
// Purpose: ties the GPU regions in code to the infrastructure's, so they cannot drift: GPU_REGIONS (the GPU Cloud Run jobs' regions, which VIDEO_GPU_REGION follows) equal infra/gcp-vision's gpu_region and gpu_fallback_region in both tfvars and the only values variables.tf allows; storage stays in me-central1.
// Boundary: reads repository files only (infra/gcp-vision); no Encore, no database, no network, no cloud call.
// Runtime: vitest
// Governing contract: apps/academorix/help/src/internal/adr/0073-video-analysis-cpu-doha.md (addendum), infra/gcp-vision/README

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { CLOUD_RUN_REGION, GPU_REGIONS } from "../functions/cloudrun-client.function";

const infra = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../../../../../infra/gcp-vision",
);
const read = (rel: string) => readFileSync(join(infra, rel), "utf8");

/** The one value a tfvars file gives this variable (null when it gives none). */
function tfvar(text: string, name: string): string | null {
  const m = new RegExp(`^${name}\\s*=\\s*"([^"]*)"\\s*$`, "m").exec(text);
  return m?.[1] ?? null;
}

/** The one value variables.tf's validation allows for this variable (null when none). */
function allowedBy(text: string, name: string): string | null {
  const m = new RegExp(`condition\\s*=\\s*var\\.${name}\\s*==\\s*"([^"]*)"`).exec(text);
  return m?.[1] ?? null;
}

describe("the GPU regions in code are the infrastructure's", () => {
  it("the EU GPU job: GPU_REGIONS.eu is gpu_region in both tfvars and the only value allowed", () => {
    for (const env of ["staging", "production"])
      expect([env, tfvar(read(`envs/${env}.tfvars`), "gpu_region")]).toEqual([env, GPU_REGIONS.eu]);
    expect(allowedBy(read("variables.tf"), "gpu_region")).toBe(GPU_REGIONS.eu);
    expect(GPU_REGIONS.eu).toBe("europe-west4");
  });

  it("the declared US fallback: GPU_REGIONS.us is gpu_fallback_region everywhere", () => {
    for (const env of ["staging", "production"])
      expect([env, tfvar(read(`envs/${env}.tfvars`), "gpu_fallback_region")]).toEqual([
        env,
        GPU_REGIONS.us,
      ]);
    expect(allowedBy(read("variables.tf"), "gpu_fallback_region")).toBe(GPU_REGIONS.us);
  });

  it("storage and the CPU job stay in Doha: CLOUD_RUN_REGION is region in both tfvars", () => {
    for (const env of ["staging", "production"])
      expect([env, tfvar(read(`envs/${env}.tfvars`), "region")]).toEqual([env, CLOUD_RUN_REGION]);
    expect(allowedBy(read("variables.tf"), "region")).toBe(CLOUD_RUN_REGION);
  });

  it("reads one value or none", () => {
    expect(tfvar('a = "x"\ngpu_region = "europe-west4"\n', "gpu_region")).toBe("europe-west4");
    expect(tfvar('gpu_region_x = "y"\n', "gpu_region")).toBeNull();
    expect(allowedBy('condition = var.region == "me-central1"', "region")).toBe("me-central1");
  });
});
