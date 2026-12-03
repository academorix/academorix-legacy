// Academorix file contract:
// Purpose: proves the video worker target fails closed (ACA-3996, CTO ruling 3 Dec 2026): no target until the Milan video lane lands; a stale Doha or GCP config value never becomes a dispatch target and nothing reaches the Cloud Run client; a request whose gates passed waits for processing capacity instead of erroring; a waiting run costs nothing and holds no video; the operator lines say "Milan, waiting for capacity" and name no Doha.
// Boundary: pure functions and committed source / catalogue text only; no Encore runtime, no database, no network (a fetch spy records any call), so plain vitest runs it.
// Runtime: vitest
// Governing contract: ACA-3996; apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  checkCloudRunTargets,
  FAKE_CLOUD_RUN_TARGET,
  FAKE_GPU_EU_TARGET,
  FAKE_GPU_US_TARGET,
  RestCloudRunClient,
  type CloudRunTarget,
  type FetchLike,
} from "../functions/cloudrun-client.function";
import {
  cloudRunDispatchTarget,
  isRetiredVideoPlace,
  isWaitingRunner,
  VIDEO_WORKER_TARGET,
  videoWorkerTarget,
  WAITING_RUNNER,
  waitsForCapacity,
  type VideoWorkerTarget,
} from "../functions/worker-target.function";
import {
  choiceWaitsForCapacity,
  CLOUDRUN,
  CLOUDRUN_GPU,
} from "../../match_analysis/functions/runner-choice.function";
import {
  academyRow,
  runCostMicros,
  runnerMicrosPerHour,
} from "../../match_analysis/functions/operator-runs-rules.function";

/** The repo root, from this file (src/modules/cloudrun/__tests__ under services/vision/video-analysis). */
const ROOT = join(import.meta.dirname, "../../../../../../..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

/** A stale production entry of the retired Doha CPU job, as a config map once held it. */
const STALE_DOHA: CloudRunTarget = {
  project: "academorix-prod-doha",
  projectNumber: "123456789012",
  region: "me-central1",
  job: "academorix-video-worker",
};

/**
 * The dispatcher as the service runs it: a runtime (and so a client) is built only from what
 * `cloudRunDispatchTarget` answers. Every call the client would make goes through `fetch`.
 */
function dispatch(
  configured: CloudRunTarget | null,
  fetchSpy: FetchLike,
): RestCloudRunClient | null {
  const target = cloudRunDispatchTarget(configured);
  if (!target) return null;
  return new RestCloudRunClient(configured!, async () => "token", fetchSpy);
}

describe("the video worker target (ACA-3996)", () => {
  it("is none until the Milan video lane lands", () => {
    expect(VIDEO_WORKER_TARGET).toBeNull();
    expect(videoWorkerTarget()).toBeNull();
    expect(videoWorkerTarget(undefined)).toBeNull();
    expect(videoWorkerTarget(null)).toBeNull();
  });

  it("never falls back to a default: only an explicit Milan https endpoint naming no retired place", () => {
    const milan: VideoWorkerTarget = { place: "milan", endpoint: "https://video.example.invalid" };
    expect(videoWorkerTarget(milan)).toBe(milan);
    for (const endpoint of [
      "",
      "   ",
      "http://video.example.invalid",
      "https://run.googleapis.com/v2/projects/x/locations/me-central1/jobs/y",
      "https://academorix-video-abc123.a.run.app",
      "https://video.doha.example.invalid",
      "https://europe-west4-video.example.invalid",
    ])
      expect(videoWorkerTarget({ place: "milan", endpoint }), endpoint).toBeNull();
    // Any other place, typed or not, is no target.
    const doha = { place: "doha", endpoint: "https://video.example.invalid" };
    expect(videoWorkerTarget(doha as unknown as VideoWorkerTarget)).toBeNull();
  });

  it("names Doha and every Google Cloud region family or host as retired, never an AWS region", () => {
    for (const v of [
      "me-central1",
      "me-central2",
      "europe-west4",
      "europe-west1",
      "us-central1",
      "asia-southeast1",
      "ME-CENTRAL1",
      "Doha",
      "Qatar",
      "https://run.googleapis.com/v2",
      "x.a.run.app",
      "gcp",
      "projects/academorix-prod-doha/locations/me-central1/jobs/j",
    ])
      expect(isRetiredVideoPlace(v), v).toBe(true);
    for (const v of ["eu-south-1", "us-east-1", "https://video.example.invalid", "", null])
      expect(isRetiredVideoPlace(v), String(v)).toBe(false);
  });
});

describe("no outbound call to a Doha or GCP endpoint", () => {
  it("with no target configured, nothing is dispatched", () => {
    const calls: string[] = [];
    const spy: FetchLike = (input) => {
      calls.push(input);
      return Promise.reject(new Error("no call may be made"));
    };
    expect(dispatch(null, spy)).toBeNull();
    expect(calls).toEqual([]);
  });

  it("a stale Doha or GCP config value is refused: no client is built, fetch is never called", () => {
    const calls: string[] = [];
    const spy: FetchLike = (input) => {
      calls.push(input);
      return Promise.reject(new Error("no call may be made"));
    };
    // Every one is a valid Cloud Run target (the config check passes) and still never a dispatch target.
    expect(checkCloudRunTargets({ production: STALE_DOHA })).toBeTruthy();
    for (const stale of [
      STALE_DOHA,
      FAKE_CLOUD_RUN_TARGET,
      FAKE_GPU_EU_TARGET,
      FAKE_GPU_US_TARGET,
    ]) {
      expect(cloudRunDispatchTarget(stale), stale.region).toBeNull();
      expect(dispatch(stale, spy), stale.region).toBeNull();
    }
    expect(calls).toEqual([]);
  });

  it("the service never builds a Cloud Run client or token from config (source)", () => {
    const config = read(
      "services/vision/video-analysis/src/modules/cloudrun/services/cloudrun-config.service.ts",
    );
    expect(config).not.toMatch(/new RestCloudRunClient\(/);
    expect(config).not.toMatch(/metadataToken\(/);
    expect(config).toMatch(/cloudRunDispatchTarget\(cloudRunTargetFor\(/);
    expect(config).toMatch(/cloudRunDispatchTarget\(gpuTargetFor\(/);
    // The CPU job map holds nothing.
    expect(config).toMatch(/VIDEO_CLOUD_RUN_JOB_BY_ENV_NAME[^=]*=\s*checkCloudRunTargets\(\{\}\)/);
  });

  it("the GPU job map is empty in every environment (no staging-gcp entry)", () => {
    const env = read("services/platform/service-kit/env-config.ts");
    expect(env).toMatch(
      /export const VIDEO_GPU_JOBS_BY_ENV_NAME: Readonly<Record<string, VideoGpuJobIds>> = \{\};/,
    );
  });
});

describe("a request whose gates passed waits for processing capacity", () => {
  const signed = { kind: "match" as const, assessmentSigned: true, gpuTransferAssessed: false };

  it("queues while nothing can be dispatched, runs once something can", () => {
    expect(choiceWaitsForCapacity({ ...signed, value: CLOUDRUN }, false)).toBe(true);
    expect(choiceWaitsForCapacity({ ...signed, value: ` ${CLOUDRUN} ` }, false)).toBe(true);
    expect(choiceWaitsForCapacity({ ...signed, value: CLOUDRUN }, true)).toBe(false);
    expect(
      choiceWaitsForCapacity({ ...signed, value: CLOUDRUN_GPU, gpuTransferAssessed: true }, false),
    ).toBe(true);
  });

  it("a gate that fails is still a refusal, never a wait", () => {
    expect(
      choiceWaitsForCapacity({ ...signed, value: CLOUDRUN, assessmentSigned: false }, false),
    ).toBe(false);
    // The GPU without the transfer assessment is refused, not queued.
    expect(choiceWaitsForCapacity({ ...signed, value: CLOUDRUN_GPU }, false)).toBe(false);
  });

  it("the fake, the local worker and batch never wait", () => {
    for (const value of ["fake", "rfdetr", "batch", "", "gpu-cloud"])
      expect(choiceWaitsForCapacity({ ...signed, value }, false), value).toBe(false);
    expect(waitsForCapacity({ remote: false, gatesPassed: true, dispatchReady: false })).toBe(
      false,
    );
    expect(waitsForCapacity({ remote: true, gatesPassed: false, dispatchReady: false })).toBe(
      false,
    );
    expect(waitsForCapacity({ remote: true, gatesPassed: true, dispatchReady: true })).toBe(false);
    expect(waitsForCapacity({ remote: true, gatesPassed: true, dispatchReady: false })).toBe(true);
  });

  it("the waiting runner is named exactly", () => {
    expect(WAITING_RUNNER).toBe("waiting");
    expect(isWaitingRunner("waiting")).toBe(true);
    expect(isWaitingRunner(" waiting ")).toBe(true);
    for (const r of ["cloudrun", "cloudrun-gpu", "fake", "", null, undefined])
      expect(isWaitingRunner(r), String(r)).toBe(false);
  });
});

describe("a waiting run on the operator's view", () => {
  it("costs nothing and holds no video", () => {
    expect(runnerMicrosPerHour(WAITING_RUNNER, 2_000_000, 500_000)).toBe(0);
    expect(runCostMicros(WAITING_RUNNER, 3600, 2_000_000, 500_000)).toBe(0);
    const row = academyRow(
      "acd_1",
      [
        {
          status: "queued",
          runner: WAITING_RUNNER,
          error_code: null,
          runs: "2",
          gpu_seconds: "0",
          credits: "0",
          kind: "match",
          footage_minutes: "0",
        },
      ],
      2_000_000,
    );
    expect(row).toMatchObject({ runs: 2, open: 2, videosHeld: 0, videosUsed: 0 });
    expect(row?.estimatedCostMicros).toBe(0);
    expect(row?.unpricedRuns).toBe(0);
  });
});

describe("the operator lines (ops console strings)", () => {
  const ops = (lang: string) =>
    JSON.parse(read(`apps/academorix/ops/assets/lang/${lang}/video.ops.json`)) as {
      runs: { kind: { blur: string }; runner: { waiting: string }; workerNote: string };
    };
  const metering = (lang: string) =>
    (
      JSON.parse(read(`apps/academorix/console/assets/lang/${lang}/settings.video.json`)) as {
        cloudRunMicrosPerHour: { description: string };
      }
    ).cloudRunMicrosPerHour.description;
  const flat = (lang: string) =>
    JSON.parse(read(`packages/figentra/i18n/assets/lang/${lang}.json`)) as Record<string, string>;

  it('say "Milan, waiting for capacity" and name no Doha', () => {
    const en = ops("en");
    expect(en.runs.runner.waiting).toBe("Milan, waiting for capacity");
    expect(en.runs.workerNote).toContain("Milan, waiting for capacity");
    expect(en.runs.kind.blur).toBe("Face blur");
    expect(metering("en")).toContain("Milan, waiting for capacity");
    for (const lang of ["en", "ar", "de", "fr", "ru"]) {
      expect(ops(lang).runs.kind.blur, lang).not.toMatch(/Doha|الدوحة|Доха/);
      expect(metering(lang), lang).not.toMatch(/Doha|الدوحة|Доха|me-central1/);
    }
  });

  it("the moved keys left the flat catalogues", () => {
    for (const lang of ["en", "ar"]) {
      const c = flat(lang);
      expect(c["ops.video.runs.kind.blur"], lang).toBeUndefined();
      expect(c["setting.video.metering.cloudRunMicrosPerHour.description"], lang).toBeUndefined();
    }
  });
});
