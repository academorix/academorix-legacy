import {
  parseSkillResult,
  rankSkillScores,
  SKILL_CHALLENGES,
  skillAttemptCounts,
  skillAutoAccepted,
  skillBoardFor,
  skillResultFits,
  type SkillChallengeDef,
  type SkillChallengeKind,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { APIError, ErrCode } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { ai, player_development as development, files } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { purgeBlursOf } from "../../blur/services/blur.service";
import { getOrm } from "../../../database/orm";
import { placesOf } from "../../video_analysis/functions/processed-in-reads.function";
import {
  farthestProcessedIn,
  type ProcessedIn,
} from "../../video_analysis/functions/processing-place.function";
import {
  isSampleResult,
  mayLeaveVideoAnalysis,
} from "../../sample/functions/sample-result.function";
import { nameable, type SkillsTeam } from "./skills-access.service";
import {
  SkillAttemptRow,
  SkillChallengeRow,
  type SkillAttempt,
  type SkillChallenge,
} from "../functions/skills-entities.function";
import { isCloudRunRunner } from "../../match_analysis/functions/runner-choice.function";
import { clipRetentionDays, showNames } from "../listeners/skills-settings.listener";
import type { SkillJobRunner } from "./skills-runner.service";
import type {
  SkillAttemptWire,
  SkillBoardRowWire,
  SkillChallengeWire,
} from "../../video_analysis/functions/skills-wire.function";

/*
 * The skills pipeline: views, the leaderboard (the privacy rule from @academorix/domain), scoring
 * through the runner seam, the result intake (validated against `SkillResultV1`, metered once per
 * attempt), and the clip purge. Every write runs inside `withTenant` for the caller's academy;
 * service calls run outside the transaction.
 */

type Caller = AuthData & { tenantID: string };
type Em = EntityManager;

const DAY_MS = 86_400_000;
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export const inTenant = async <T>(tenantId: string, fn: (em: Em) => Promise<T>) =>
  withTenant(await getOrm(), { tenantID: tenantId }, fn);

export const defOf = (c: Pick<SkillChallenge, "kind">): SkillChallengeDef =>
  SKILL_CHALLENGES[c.kind as SkillChallengeKind];

/** Open and not past its closing time: it takes attempts. */
export const challengeOpen = (c: SkillChallenge, now = new Date()) =>
  c.status === "open" && (!c.closesAt || c.closesAt > now);

// --- views ------------------------------------------------------------------------------------

export function challengeWire(
  c: SkillChallenge,
  counts: { attempts: number; ranked: number; toReview: number },
): SkillChallengeWire {
  const d = defOf(c);
  return {
    id: c.id,
    teamId: c.teamId,
    sportKey: c.sportKey,
    kind: c.kind,
    unit: d.unit,
    better: d.better,
    windowS: d.windowS,
    note: c.note ?? null,
    status: challengeOpen(c) ? "open" : "closed",
    closesAt: iso(c.closesAt),
    createdAt: c.createdAt.toISOString(),
    ...counts,
  };
}

/**
 * Where each attempt was scored (`processedIn`): the succeeded skills job that worked for it. An
 * attempt the demo engine scored, or not scored yet, answers null without a query.
 */
export function attemptPlaces(
  em: Em,
  attempts: readonly SkillAttempt[],
): Promise<Map<string, ProcessedIn | null>> {
  return placesOf(em, "skills", attempts, { by: "owner" });
}

export function attemptWire(
  x: SkillAttempt,
  athleteName: string,
  canDelete: boolean,
  processedIn: ProcessedIn | null,
): SkillAttemptWire {
  return {
    id: x.id,
    challengeId: x.challengeId,
    athleteId: x.athleteId,
    athleteName,
    status: x.status,
    clipState: x.clipState,
    value: x.value ?? null,
    confidence: x.confidence ?? null,
    flags: [...(x.flags ?? [])],
    durationS: x.durationS ?? null,
    createdAt: x.createdAt.toISOString(),
    scoredAt: iso(x.scoredAt),
    retentionUntil: iso(x.retentionUntil),
    canDelete,
    sample: isSampleResult(x.runner),
    processedIn,
  };
}

/**
 * Counts for a challenge as the viewer may see them. `allowed` is the team's athletes with a
 * current skills consent (`boardAllowed`), re-checked on every read: an athlete whose consent ended
 * is left out even before the withdrawal subscriber has removed their attempts.
 */
export async function countsFor(
  em: Em,
  c: SkillChallenge,
  team: SkillsTeam,
  allowed: ReadonlySet<string>,
): Promise<{ attempts: number; ranked: number; toReview: number }> {
  const rows = (await em.find(SkillAttemptRow, { challengeId: c.id as never })).filter((x) =>
    allowed.has(x.athleteId),
  );
  const onRoster = new Set(team.roster.map((r) => r.athleteId));
  const counted = rows.filter((x) => skillAttemptCounts(x.status) && onRoster.has(x.athleteId));
  const whole = team.coach || team.staff;
  const own = new Set(team.own);
  return {
    attempts: whole ? counted.length : counted.filter((x) => own.has(x.athleteId)).length,
    ranked: new Set(counted.map((x) => x.athleteId)).size,
    toReview: team.coach ? rows.filter((x) => x.status === "needs_review").length : 0,
  };
}

/**
 * The leaderboard for the caller: coaches (and staff above the team) see everyone; a family sees
 * their own child and anonymous ranks, with a first name only when the academy shows names AND
 * that child has a `leaderboard_name` consent (`skillBoardFor`). Only athletes in `allowed` (a
 * current skills consent, `boardAllowed`, asked for this read) are ranked at all.
 */
export async function leaderboardFor(
  a: Caller,
  c: SkillChallenge,
  team: SkillsTeam,
  allowed: ReadonlySet<string>,
): Promise<{
  rows: SkillBoardRowWire[];
  showNames: boolean;
  sample: boolean;
  processedIn: ProcessedIn | null;
}> {
  const { rows, places } = await inTenant(a.tenantID, async (em) => {
    const scored = (
      await em.find(SkillAttemptRow, { challengeId: c.id as never, status: "scored" })
    ).filter((x) => allowed.has(x.athleteId));
    return { rows: scored, places: await attemptPlaces(em, scored) };
  });
  const people = new Map(team.roster.map((r) => [r.athleteId, r]));
  const ranked = rankSkillScores(
    rows.flatMap((x) => {
      const p = people.get(x.athleteId);
      return p && x.value !== null && x.value !== undefined
        ? [
            {
              athleteId: x.athleteId as string,
              firstName: p.firstName,
              lastName: p.lastName,
              value: x.value,
              at: x.createdAt.toISOString(),
            },
          ]
        : [];
    }),
    defOf(c).better,
  );
  const show = await showNames(a.tenantID);
  // A board that ranks any score the demo engine made is labelled a sample as a whole.
  const sample = rows.some((x) => isSampleResult(x.runner));
  // And says where the scores it ranks were processed (the farthest from Doha of them).
  const processedIn = farthestProcessedIn(rows.map((x) => places.get(x.id) ?? null));
  if (team.coach || team.staff)
    return {
      rows: skillBoardFor(ranked, { kind: "coach" }, { showNames: show, named: new Set() }),
      showNames: show,
      sample,
      processedIn,
    };
  const own = new Set(team.own);
  // Consents are asked only while the academy shows names, and only for other children.
  const named = show
    ? await nameable(
        a,
        ranked.map((r) => r.athleteId).filter((id) => !own.has(id)),
      )
    : new Set<string>();
  return {
    rows: skillBoardFor(ranked, { kind: "family", own }, { showNames: show, named }),
    showNames: show,
    sample,
    processedIn,
  };
}

// --- scoring ----------------------------------------------------------------------------------

async function failAttempt(tenantId: string, id: string, errorCode: string) {
  await inTenant(tenantId, async (em) => {
    const x = await em.findOne(SkillAttemptRow, { id: id as never });
    if (!x) return;
    x.status = "failed";
    x.errorCode = errorCode;
    await em.flush();
  });
}

/**
 * Hand the clip to the runner (the local fake answers at once). The runner was chosen before. The
 * AI budget is asked first (`ai.admitExternal`): refused, the attempt keeps waiting with its clip.
 */
export async function scoreAttempt(
  a: Caller,
  attemptId: string,
  c: SkillChallenge,
  runner: SkillJobRunner,
): Promise<void> {
  await ai.admitExternal({ capability: "video.skills" }, { authData: a });
  const def = defOf(c);
  const { objectKey, durationS } = await inTenant(a.tenantID, async (em) => {
    const x = await em.findOneOrFail(SkillAttemptRow, { id: attemptId as never });
    x.status = "processing";
    x.runner = runner.name;
    await em.flush();
    return { objectKey: x.objectKey ?? "", durationS: x.durationS ?? null };
  });
  let outcome: Awaited<ReturnType<SkillJobRunner["run"]>>;
  try {
    outcome = await runner.run(
      { attemptId, objectKey, challenge: { counter: def.counter, windowS: def.windowS } },
      def,
      // A remote runner (the Doha CPU job) submits the clip as the caller.
      { a, durationS },
    );
  } catch (e) {
    await failAttempt(a.tenantID, attemptId, "runner_failed");
    throw e;
  }
  if (outcome.kind === "done") await ingestSkillResult(a, attemptId, outcome.result, c);
}

/**
 * Load one attempt's result: validate against the shared schema and the challenge (counter and
 * unit), meter its GPU seconds (once per attempt), store the numbers, and count it at once when
 * the worker is confident (else a coach checks it). A counted attempt goes on progress.
 */
export async function ingestSkillResult(
  a: Caller,
  attemptId: string,
  raw: unknown,
  c: SkillChallenge,
): Promise<void> {
  const x = await inTenant(a.tenantID, (em) =>
    em.findOne(SkillAttemptRow, { id: attemptId as never }),
  );
  if (!x) throw APIError.notFound("attempt not found");
  if (x.status !== "processing")
    throw APIError.failedPrecondition("This attempt is not waiting for a result");
  const def = defOf(c);
  const parsed = parseSkillResult(raw);
  if (!parsed.ok || !skillResultFits(def, parsed.result)) {
    const error = parsed.ok ? "the result is for another challenge" : parsed.error;
    warn("skills: invalid result", { attempt: attemptId, error });
    await failAttempt(a.tenantID, attemptId, "invalid_result");
    throw APIError.invalidArgument(`invalid result: ${error}`);
  }
  const r = parsed.result;
  let credits = 0;
  // The Doha CPU job is metered on its own job row (CPU seconds), not in credits.
  if (!isCloudRunRunner(x.runner))
    try {
      const metered = await ai.meterExternal(
        {
          capability: "video.skills",
          provider: x.runner === "batch" ? "gpu-batch" : "gpu-fake",
          refId: attemptId,
          gpuSeconds: r.gpuSeconds,
        },
        { authData: a },
      );
      credits = metered.credits;
    } catch (e) {
      await failAttempt(a.tenantID, attemptId, "not_metered");
      throw e;
    }
  const days = await clipRetentionDays(a.tenantID);
  const accepted = skillAutoAccepted(r);
  const now = new Date();
  const row = await inTenant(a.tenantID, async (em) => {
    const y = await em.findOneOrFail(SkillAttemptRow, { id: attemptId as never });
    y.value = r.value;
    y.confidence = r.confidence;
    y.flags = [...r.flags];
    y.events = r.events.length;
    y.durationS = r.durationS;
    y.gpuSeconds = r.gpuSeconds;
    y.credits = credits;
    y.scoredAt = now;
    y.retentionUntil = new Date(now.getTime() + days * DAY_MS);
    y.status = accepted ? "scored" : "needs_review";
    await em.flush();
    return y;
  });
  if (accepted) await toProgress(a, row, c);
}

/**
 * A counted attempt on the athlete's progress (development, once per attempt). A score the demo
 * engine made (`sample-result.ts`) counts on its labelled board only, never on progress.
 */
export async function toProgress(a: Caller, x: SkillAttempt, c: SkillChallenge): Promise<void> {
  if (x.value === null || x.value === undefined) return;
  if (!mayLeaveVideoAnalysis(isSampleResult(x.runner))) return;
  await development.recordSkillResult(
    {
      attemptId: x.id,
      athleteId: x.athleteId,
      teamId: c.teamId,
      kind: c.kind,
      value: x.value,
      measuredAt: x.createdAt.toISOString(),
    },
    { authData: a },
  );
}

/** Take a counted attempt off progress (rejected or deleted after counting). */
export async function offProgress(tenantId: string, x: SkillAttempt, c: SkillChallenge) {
  await development.forgetSkillResults({
    tenantId,
    athleteId: x.athleteId,
    kind: c.kind,
    measuredAt: x.createdAt.toISOString(),
  });
}

// --- clips ------------------------------------------------------------------------------------

/** Remove an attempt's raw clip and its face-blurred copies (the result stays). Idempotent. */
export async function purgeClip(tenantId: string, attemptId: string): Promise<boolean> {
  await files.purgeSkillClip({ tenantId, ownerId: attemptId });
  // A Doha blur of the clip (a GPU job's input, blur.ts) goes with the clip, not 20 hours later.
  await purgeBlursOf(tenantId, attemptId);
  return inTenant(tenantId, async (em) => {
    const x = await em.findOne(SkillAttemptRow, { id: attemptId as never });
    if (!x || x.clipState === "purged") return false;
    const had = x.clipState === "stored";
    x.clipState = "purged";
    x.objectKey = null;
    x.fileId = null;
    await em.flush();
    return had;
  });
}

export async function challengeOr404(em: Em, id: string): Promise<SkillChallenge> {
  const c = await em.findOne(SkillChallengeRow, { id: id as never });
  if (!c) throw APIError.notFound("not found");
  return c;
}

/**
 * A skills clip the Doha CPU job scored (kind-loaders.ts), as the person who started it. Returns a
 * refusal code (the job and the attempt then fail) or null once loaded (or already loaded).
 */
export async function loadCloudRunSkill(
  a: AuthData & { tenantID: string },
  job: { ownerId?: string | null },
  result: Record<string, unknown>,
): Promise<string | null> {
  const attemptId = job.ownerId ?? "";
  const found = await inTenant(a.tenantID, async (em) => {
    const x = await em.findOne(SkillAttemptRow, { id: attemptId as never });
    const c = x ? await em.findOne(SkillChallengeRow, { id: x.challengeId as never }) : null;
    return x && c ? { x, c } : null;
  });
  if (!found) return "input_unavailable";
  if (found.x.status !== "processing") return null;
  try {
    await ingestSkillResult(a, attemptId, result, found.c);
  } catch (e) {
    if (e instanceof APIError && e.code === ErrCode.InvalidArgument) return "invalid_result";
    throw e;
  }
  return null;
}

/** The CPU job failed: the attempt still waiting for it fails with the job's code. */
export async function failCloudRunSkill(
  tenantId: string,
  job: { ownerId?: string | null },
  code: string,
): Promise<void> {
  await inTenant(tenantId, (em) =>
    em.nativeUpdate(
      SkillAttemptRow,
      { id: (job.ownerId ?? "") as never, status: "processing" },
      { status: "failed", errorCode: code },
    ),
  );
}
