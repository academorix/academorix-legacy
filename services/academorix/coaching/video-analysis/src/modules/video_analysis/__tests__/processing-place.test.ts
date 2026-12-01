// Academorix file contract:
// Purpose: proves `processedIn`, the server's answer to "where was this video analysed?": nothing for the CPU job in Doha, the EU or the US for the GPU job from its execution's own region, nothing for the demo engine, the developer machine or the superseded batch seam, only from the succeeded job whose result is shown, and per kind (match, highlight reel, skills attempt, trial session and clips).
// Boundary: pure; plain vitest, no Encore.
// Runtime: vitest
// Governing contract: apps/academorix/help/src/internal/adr/0073-video-analysis-cpu-doha.md (Addendum: EU GPU processing)

import { describe, expect, it } from "vitest";

import {
  farthestProcessedIn,
  jobRecords,
  processedIn,
  recordProcessedIn,
  resultProcessedIn,
  type PlacedKindJob,
} from "../functions/processing-place.function";

const exec = (region: string, project = "academorix-prod") =>
  `projects/${project}/locations/${region}/jobs/academorix-vision-gpu/executions/academorix-vision-gpu-abc12`;

describe("processedIn (ADR 0073 EU GPU addendum: always disclosed)", () => {
  it("the CPU job in Doha discloses nothing, with or without its execution yet (D2)", () => {
    expect(processedIn("cloudrun", exec("me-central1"))).toBeNull();
    expect(processedIn("cloudrun", null)).toBeNull();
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
    // The CPU job never names a place, even from an execution name elsewhere.
    expect(processedIn("cloudrun", exec("europe-west4"))).toBeNull();
  });

  it("the demo engine, the developer machine and the batch seam disclose nothing", () => {
    for (const runner of ["fake", "rfdetr", "batch", "", null, undefined])
      expect(processedIn(runner, exec("europe-west4")), String(runner)).toBeNull();
  });
});

const at = (minute: number) => new Date(Date.UTC(2026, 10, 28, 10, minute));
const run = (status: string, runner: string, region: string | null, minute: number) => ({
  status,
  runner,
  externalId: region ? exec(region) : null,
  createdAt: at(minute),
});

describe("resultProcessedIn: only the succeeded run whose result is shown (D2)", () => {
  it("a GPU run that is queued, running or failed discloses nothing", () => {
    for (const status of ["queued", "running", "failed"])
      expect(
        resultProcessedIn([run(status, "cloudrun-gpu", "europe-west4", 1)]),
        status,
      ).toBeNull();
    expect(resultProcessedIn([])).toBeNull();
  });

  it("a succeeded run in the EU is the EU; a succeeded run in Doha discloses nothing", () => {
    expect(resultProcessedIn([run("succeeded", "cloudrun-gpu", "europe-west4", 1)])).toBe("eu");
    expect(resultProcessedIn([run("succeeded", "cloudrun", "me-central1", 1)])).toBeNull();
    expect(resultProcessedIn([run("succeeded", "cloudrun-gpu", "us-central1", 1)])).toBe("us");
  });

  it("a newer retry still running or failed never replaces the shown result's place", () => {
    const shown = run("succeeded", "cloudrun-gpu", "europe-west4", 1);
    expect(resultProcessedIn([run("running", "cloudrun-gpu", "us-central1", 5), shown])).toBe("eu");
    expect(resultProcessedIn([shown, run("failed", "cloudrun-gpu", "us-central1", 9)])).toBe("eu");
    const inDoha = run("succeeded", "cloudrun", "me-central1", 1);
    expect(
      resultProcessedIn([inDoha, run("running", "cloudrun-gpu", "europe-west4", 5)]),
    ).toBeNull();
  });

  it("the newest succeeded run wins, in any order (a retry replaces every result)", () => {
    const older = run("succeeded", "cloudrun-gpu", "europe-west4", 1);
    const newer = run("succeeded", "cloudrun", "me-central1", 7);
    // A Doha retry replaced the EU result: nothing shown was processed abroad.
    expect(resultProcessedIn([older, newer])).toBeNull();
    expect(resultProcessedIn([newer, older])).toBeNull();
    const newest = run("succeeded", "cloudrun-gpu", "us-central1", 8);
    expect(resultProcessedIn([newer, newest, older])).toBe("us");
    // A demo-engine retry that succeeded last: the shown result is the fake's, so nothing.
    expect(resultProcessedIn([older, run("succeeded", "fake", null, 9)])).toBeNull();
  });
});

describe("farthestProcessedIn: one place for a result made by several jobs", () => {
  it("a step abroad is never hidden behind Doha; the US before the EU", () => {
    expect(farthestProcessedIn(["doha", "eu"])).toBe("eu");
    expect(farthestProcessedIn(["eu", null, "us", "doha"])).toBe("us");
    expect(farthestProcessedIn(["doha", null])).toBe("doha");
    expect(farthestProcessedIn([null, null])).toBeNull();
    expect(farthestProcessedIn([])).toBeNull();
  });
});

/** A kind job row as `video_jobs` stores it. */
const kindJob = (
  kind: PlacedKindJob["kind"],
  ownerId: string,
  status: string,
  region: string,
  workerSpec: unknown = null,
  runner = region === "me-central1" ? "cloudrun" : "cloudrun-gpu",
): PlacedKindJob => ({
  kind,
  ownerId,
  status,
  runner,
  externalId: exec(region),
  createdAt: at(3),
  workerSpec,
});
/** A clip job's stored spec naming its reels (highlight reels or trial assessments) and clips. */
const cutSpec = (...reels: string[]) => ({
  cut: { reels: reels.map((reelId, i) => ({ reelId, clips: [{ clipId: `hlc_clip0000${i}` }] })) },
});

describe("recordProcessedIn: every GPU-capable kind (D1)", () => {
  it("a highlight reel: the cut that names it in its spec, not another reel's", () => {
    const jobs = [
      kindJob(
        "highlights",
        "hlr_reelAAAA01",
        "succeeded",
        "europe-west4",
        cutSpec("hlr_reelAAAA01", "hlr_reelBBBB02"),
      ),
      kindJob(
        "highlights",
        "hlr_reelCCCC03",
        "succeeded",
        "us-central1",
        cutSpec("hlr_reelCCCC03"),
      ),
    ];
    expect(jobRecords(jobs[0]!)).toEqual([
      "hlr_reelAAAA01",
      "hlc_clip00000",
      "hlr_reelBBBB02",
      "hlc_clip00001",
    ]);
    // The second reel of a cut is named only in the spec, never as the owner.
    expect(recordProcessedIn(jobs, { id: "hlr_reelBBBB02", runner: "cloudrun-gpu" })).toBe("eu");
    expect(recordProcessedIn(jobs, { id: "hlr_reelCCCC03", runner: "cloudrun-gpu" })).toBe("us");
    expect(recordProcessedIn(jobs, { id: "hlr_reelDDDD04", runner: "cloudrun-gpu" })).toBeNull();
  });

  it("a skills attempt: the job that works for it; running or failed says nothing", () => {
    const id = "ska_attempt0001";
    expect(
      recordProcessedIn([kindJob("skills", id, "succeeded", "europe-west4")], {
        id,
        runner: "cloudrun-gpu",
      }),
    ).toBe("eu");
    expect(
      recordProcessedIn([kindJob("skills", id, "running", "europe-west4")], {
        id,
        runner: "cloudrun-gpu",
      }),
    ).toBeNull();
    expect(
      recordProcessedIn([kindJob("skills", id, "failed", "us-central1")], {
        id,
        runner: "cloudrun-gpu",
      }),
    ).toBeNull();
    expect(
      recordProcessedIn([kindJob("skills", id, "succeeded", "me-central1")], {
        id,
        runner: "cloudrun",
      }),
    ).toBeNull();
  });

  it("a trial session's analysis and a trialist's clips", () => {
    const session = "vts_session0001";
    const analysis = kindJob("trial_analysis", session, "succeeded", "europe-west4");
    expect(recordProcessedIn([analysis], { id: session, runner: "cloudrun-gpu" })).toBe("eu");
    const clips = kindJob("trial_clips", "vta_assess00001", "succeeded", "europe-west4", {
      sessionId: session,
      ...cutSpec("vta_assess00001", "vta_assess00002"),
    });
    expect(recordProcessedIn([clips], { id: "vta_assess00002", runner: "cloudrun-gpu" })).toBe(
      "eu",
    );
    expect(
      recordProcessedIn([{ ...clips, status: "failed" }], {
        id: "vta_assess00002",
        runner: "cloudrun-gpu",
      }),
    ).toBeNull();
  });

  it("a record the demo engine made says nothing, whatever jobs exist", () => {
    const id = "ska_attempt0002";
    const jobs = [kindJob("skills", id, "succeeded", "europe-west4")];
    for (const runner of ["fake", null, undefined, "rfdetr", "batch"])
      expect(recordProcessedIn(jobs, { id, runner }), String(runner)).toBeNull();
  });
});
