import { fakeSkillResult, type SkillChallengeDef } from "@academorix/domain";
import { APIError } from "encore.dev/api";

import type { AuthData } from "#lib/auth-data";
import {
  VIDEO_ALLOWANCE_MISSING,
  videoAllowanceRegistered,
} from "../../match_analysis/services/allowance.service";
import {
  cloudRunnerOf,
  cloudRunSelection,
  type CloudRunRuntime,
} from "../../cloudrun/services/cloudrun-config.service";
import { CloudRunJobRunner } from "../../cloudrun/services/cloudrun-runner.service";
import { submitCloudRunKindJob } from "../../kind/services/kind-jobs.service";
import { RUNNER_NOT_CONFIGURED } from "../../match_analysis/services/runner.service";
import {
  cloudRunRefusal,
  isCloudRunRunner,
} from "../../match_analysis/functions/runner-choice.function";

/*
 * The skills scoring runner seam (the match runner's twin, runner.ts): a short clip goes to the
 * worker (`workers/academorix/vision-worker/src/worker/skills/run.py`) and a `SkillResultV1` comes back,
 * validated against the shared schema in `skills-pipeline.ts`.
 *
 * - `LocalFakeSkillRunner` is the only runner that runs: it answers at once with the domain's
 *   deterministic fake result for the challenge (`fakeSkillResult`), so upload → scoring →
 *   progress → leaderboard runs end to end without a GPU, a model or a frame.
 * - `CloudRunSkillRunner` ("cloudrun", ADR 0073 decision 13): the Doha CPU job scores the clip
 *   (kind `skills`, kind-jobs.ts). It answers `submitted`: the attempt stays `processing` until the
 *   job's result is loaded (kind-loaders.ts) or the job fails. The worker reads the attempt's own
 *   clip through a short-lived URL and asks for the pose source "rtmpose"; until those weights are
 *   on the worker image it answers the stable code `engine_not_configured` and the attempt fails
 *   with it (never a made-up score).
 * - `BatchSkillRunner` is the superseded AWS Batch seam (ADR 0045); it refuses everywhere.
 *
 * Its own global flag picks it (`video.skills.runner`, "fake" everywhere; ADR 0073,
 * runner-choice.ts). "cloudrun" is refused unless the server read the video privacy assessment as
 * signed, this environment has its Cloud Run job, and a Video Analytics allowance is registered.
 */

/** What a runner is given: never an athlete id or a name; the object key is private. */
export interface SkillJobSpec {
  attemptId: string;
  objectKey: string;
  challenge: Pick<SkillChallengeDef, "counter" | "windowS">;
}

export type SkillRunOutcome =
  | { kind: "done"; result: unknown }
  | { kind: "submitted"; externalId: string };

/** What a remote runner needs to submit a clip: who, and how long the clip is. */
export interface SkillRunContext {
  a: AuthData & { tenantID: string };
  durationS: number | null;
}

export interface SkillJobRunner {
  readonly name: "fake" | "batch" | "cloudrun" | "cloudrun-gpu";
  run(spec: SkillJobSpec, def: SkillChallengeDef, ctx?: SkillRunContext): Promise<SkillRunOutcome>;
}

export class LocalFakeSkillRunner implements SkillJobRunner {
  readonly name = "fake" as const;
  run(_spec: SkillJobSpec, def: SkillChallengeDef): Promise<SkillRunOutcome> {
    return Promise.resolve({ kind: "done", result: fakeSkillResult(def) });
  }
}

export class CloudRunSkillRunner implements SkillJobRunner {
  /** "cloudrun" (the Doha CPU job) or "cloudrun-gpu" (the EU GPU job), from the job's region. */
  readonly name: "cloudrun" | "cloudrun-gpu";

  constructor(
    private readonly rt: CloudRunRuntime,
    private readonly fallback: CloudRunRuntime | null = null,
  ) {
    this.name = cloudRunnerOf(rt);
  }

  async run(
    spec: SkillJobSpec,
    def: SkillChallengeDef,
    ctx?: SkillRunContext,
  ): Promise<SkillRunOutcome> {
    if (!ctx) throw APIError.internal("the CPU job's skills scoring needs its job context");
    const jobId = await submitCloudRunKindJob(
      ctx.a,
      {
        kind: "skills",
        ownerId: spec.attemptId,
        matchId: null,
        footageS: ctx.durationS,
        // The worker's `SkillJobSpec` (worker/skills/run.py): the attempt, the clip's private key,
        // the real pose source and the challenge's counter and window; never a person.
        workerSpec: {
          attemptId: spec.attemptId,
          objectKey: spec.objectKey,
          source: "rtmpose",
          challenge: { counter: def.counter, windowS: def.windowS },
        },
      },
      this.rt,
      new CloudRunJobRunner(this.rt, this.fallback),
    );
    return { kind: "submitted", externalId: jobId };
  }
}

export class BatchSkillRunner implements SkillJobRunner {
  readonly name = "batch" as const;
  run(): Promise<SkillRunOutcome> {
    return Promise.reject(
      APIError.failedPrecondition(`Skills scoring runner ${RUNNER_NOT_CONFIGURED}`),
    );
  }
}

/**
 * The runner for the flag's value: "fake", or "cloudrun" with a signed video privacy assessment,
 * this environment's Cloud Run job and a registered allowance; "cloudrun-gpu" the same with the
 * transfer assessment and the GPU job; anything else is refused up front.
 */
export function skillRunnerFor(
  value: string,
  opts: {
    assessmentSigned?: boolean;
    gpuTransferAssessed?: boolean;
    usFallback?: boolean;
    /** Tests: the Cloud Run runtime to use (else this environment's). */
    cloudRun?: CloudRunRuntime | null;
  } = {},
): SkillJobRunner {
  const v = value.trim();
  // The runtime is read only when a Cloud Run runner is asked for.
  const sel = !isCloudRunRunner(v)
    ? null
    : opts.cloudRun !== undefined
      ? { primary: opts.cloudRun, fallback: null }
      : cloudRunSelection(v, opts.usFallback ?? false);
  const cloud = cloudRunRefusal(
    {
      kind: "skills",
      value: v,
      assessmentSigned: opts.assessmentSigned ?? false,
      gpuTransferAssessed: opts.gpuTransferAssessed ?? false,
    },
    !!sel?.primary,
  );
  if (cloud) throw APIError.failedPrecondition(cloud);
  if (sel?.primary) {
    // Compute time costs money: no allowance wired, no job (allowance.ts, fail closed).
    if (!videoAllowanceRegistered()) throw APIError.failedPrecondition(VIDEO_ALLOWANCE_MISSING);
    return new CloudRunSkillRunner(sel.primary, sel.fallback);
  }
  if (v === "fake") return new LocalFakeSkillRunner();
  if (v === "batch")
    throw APIError.failedPrecondition(`Skills scoring runner "batch" is ${RUNNER_NOT_CONFIGURED}`);
  throw APIError.failedPrecondition(
    `Skills scoring runner "${v.slice(0, 20)}" is not a runner: only "fake" runs before the video DPIA is signed`,
  );
}
