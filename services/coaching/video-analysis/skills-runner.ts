import { fakeSkillResult, type SkillChallengeDef } from "@academorix/domain";
import { APIError } from "encore.dev/api";

import { RUNNER_NOT_CONFIGURED } from "./runner";
import { cloudRunRefusal } from "./runner-choice";

/*
 * The skills scoring runner seam (the match runner's twin, runner.ts): a short clip goes to the
 * worker (`workers/video-analysis/worker/skills/run.py`) and a `SkillResultV1` comes back,
 * validated against the shared schema in `skills-pipeline.ts`.
 *
 * - `LocalFakeSkillRunner` is the only runner that runs: it answers at once with the domain's
 *   deterministic fake result for the challenge (`fakeSkillResult`), so upload → scoring →
 *   progress → leaderboard runs end to end without a GPU, a model or a frame.
 * - `BatchSkillRunner` is the seam for the AWS Batch GPU job in me-central-1 (RTMPose + the
 *   Apache-2.0 ball detector, weights under ~/.cache/academorix on the worker image; credentials
 *   through `readAppSecret`). It refuses until the video DPIA is signed.
 *
 * Its own global flag picks it (`video.skills.runner`, "fake" everywhere; ADR 0073,
 * runner-choice.ts). "cloudrun" is refused unless the server read the video privacy assessment as
 * signed (and while no Cloud Run job is wired).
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

export interface SkillJobRunner {
  readonly name: "fake" | "batch";
  run(spec: SkillJobSpec, def: SkillChallengeDef): Promise<SkillRunOutcome>;
}

export class LocalFakeSkillRunner implements SkillJobRunner {
  readonly name = "fake" as const;
  run(_spec: SkillJobSpec, def: SkillChallengeDef): Promise<SkillRunOutcome> {
    return Promise.resolve({ kind: "done", result: fakeSkillResult(def) });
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

/** The runner for the flag's value: only "fake" runs; anything else is refused up front. */
export function skillRunnerFor(
  value: string,
  opts: { assessmentSigned?: boolean } = {},
): SkillJobRunner {
  const v = value.trim();
  const cloud = cloudRunRefusal({
    kind: "skills",
    value: v,
    assessmentSigned: opts.assessmentSigned ?? false,
  });
  if (cloud) throw APIError.failedPrecondition(cloud);
  if (v === "fake") return new LocalFakeSkillRunner();
  if (v === "batch")
    throw APIError.failedPrecondition(`Skills scoring runner "batch" is ${RUNNER_NOT_CONFIGURED}`);
  throw APIError.failedPrecondition(
    `Skills scoring runner "${v.slice(0, 20)}" is not a runner: only "fake" runs before the video DPIA is signed`,
  );
}
