// Academorix file contract:
// Purpose: proves `processedIn`, the server's answer to "where was this video analysed?": Doha for the CPU job, the EU or the US for the GPU job from its execution's own region, and nothing for the demo engine, the developer machine or the superseded batch seam.
// Boundary: pure; plain vitest, no Encore.
// Runtime: vitest
// Governing contract: docs/adr/0073-video-analysis-cpu-doha.md (Addendum: EU GPU processing)

import { describe, expect, it } from "vitest";

import { processedIn } from "./processing-place";

const exec = (region: string, project = "academorix-prod") =>
  `projects/${project}/locations/${region}/jobs/academorix-vision-gpu/executions/academorix-vision-gpu-abc12`;

describe("processedIn (ADR 0073 EU GPU addendum: always disclosed)", () => {
  it("the CPU job is Doha, with or without its execution yet", () => {
    expect(processedIn("cloudrun", exec("me-central1"))).toBe("doha");
    expect(processedIn("cloudrun", null)).toBe("doha");
  });

  it("the GPU job says where its execution ran: the EU, or the US fallback", () => {
    expect(processedIn("cloudrun-gpu", exec("europe-west4"))).toBe("eu");
    expect(processedIn("cloudrun-gpu", exec("us-central1", "123456789012"))).toBe("us");
  });

  it("never guesses: a GPU run without an execution, or in another region, answers null", () => {
    expect(processedIn("cloudrun-gpu", null)).toBeNull();
    expect(processedIn("cloudrun-gpu", "")).toBeNull();
    expect(processedIn("cloudrun-gpu", exec("asia-east1"))).toBeNull();
    expect(processedIn("cloudrun-gpu", "aws-batch-job-1")).toBeNull();
    // A CPU execution outside Doha would be a bug: not called Doha.
    expect(processedIn("cloudrun", exec("europe-west4"))).toBeNull();
  });

  it("the demo engine, the developer machine and the batch seam disclose nothing", () => {
    for (const runner of ["fake", "rfdetr", "batch", "", null, undefined])
      expect(processedIn(runner, exec("europe-west4")), String(runner)).toBeNull();
  });
});
