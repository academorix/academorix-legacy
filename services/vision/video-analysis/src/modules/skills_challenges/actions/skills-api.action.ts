import {
  isSkillChallengeKind,
  SKILL_CLIP_MAX_SECONDS,
  skillAttemptCounts,
  skillChallengesFor,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";
import { development, files } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { NOT_FOUND, runnerChoice } from "../../match_analysis/services/access.service";
import { recordAudit } from "../../video_analysis/functions/audit-publish.function";
import { purgeBlursOf } from "../../blur/services/blur.service";
import { idempotencyStore } from "../../../infra/cache";
import { signedUploadStart } from "../../match_analysis/services/upload-parts.service";
import { getOrm } from "../../../database/orm";
import type { ProcessedIn } from "../../video_analysis/functions/processing-place.function";
import { countShortVideo } from "../functions/skills-allowance.function";
import {
  boardAllowed,
  recordable,
  recordRefusal,
  requireSkillsOn,
  skillsTeam,
  type SkillsTeam,
} from "../services/skills-access.service";
import {
  SkillAttemptRow,
  SkillChallengeRow,
  type SkillAttempt,
} from "../functions/skills-entities.function";
import {
  attemptPlaces,
  attemptWire,
  challengeOpen,
  challengeOr404,
  challengeWire,
  countsFor,
  leaderboardFor,
  offProgress,
  scoreAttempt,
  toProgress,
} from "../services/skills-pipeline.service";
import { choiceGates } from "../../match_analysis/functions/runner-choice.function";
import { skillRunnerFor } from "../services/skills-runner.service";
import type {
  SkillAttemptWire,
  SkillChallengeDetailWire,
  SkillChallengeWire,
  SkillTeamChallengesWire,
  SkillTeamWire,
  SkillUploadStartWire,
} from "../../video_analysis/functions/skills-wire.function";

/*
 * Skills challenges (AI scope wave 2). All behind `video.skillsChallenges` (off: not_found,
 * nothing is scored). A coach of the team sets and closes challenges and checks uncertain
 * attempts; a guardian (their child) or an adult athlete (themself) records an attempt — only for
 * an athlete with a skills challenges consent; leaderboards follow the privacy rule in
 * `leaderboardFor`. Tenant and scope come from the session; the team and the coach check are
 * development's answer, as the caller.
 */

type Caller = ReturnType<typeof tenantCaller>;

/** Attempts one player may start in any 24 hours (each one scored is a GPU job). */
export const MAX_ATTEMPTS_PER_DAY = 10;
const DAY_MS = 86_400_000;

const scopeOf = (a: Caller) => a.grantedPaths[0] ?? "";

async function caller(): Promise<Caller> {
  const a = tenantCaller();
  await requireSkillsOn(a);
  return a;
}

const once = <T>(a: Caller, op: string, key: string, fn: () => Promise<T>) =>
  idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key }, fn);

/** The challenge and its team, when the caller has a relation to the team (else not_found). */
async function challengeFor(a: Caller, id: string) {
  if (!id || !id.startsWith("skc_")) throw APIError.notFound(NOT_FOUND);
  fromPublicId("skillChallenge", id);
  const c = await withTenant(await getOrm(), a, (em) => challengeOr404(em, id));
  const team = await skillsTeam(a, c.teamId);
  return { c, team };
}

/** The attempt, its challenge and team; the caller is the team's coach or the athlete's family. */
async function attemptFor(a: Caller, id: string) {
  if (!id || !id.startsWith("ska_")) throw APIError.notFound(NOT_FOUND);
  fromPublicId("skillAttempt", id);
  const x = await withTenant(await getOrm(), a, (em) =>
    em.findOne(SkillAttemptRow, { id: id as never }),
  );
  if (!x) throw APIError.notFound(NOT_FOUND);
  const { c, team } = await challengeFor(a, x.challengeId);
  const own = team.own.includes(x.athleteId);
  if (!team.coach && !team.staff && !own) throw APIError.notFound(NOT_FOUND);
  return { x, c, team, own };
}

const nameIn = (team: SkillsTeam, athleteId: string, whole: boolean) => {
  const r = team.roster.find((p) => p.athleteId === athleteId);
  if (!r) return "";
  return whole ? `${r.firstName} ${r.lastName}`.trim() : r.firstName;
};

const attemptView = (
  team: SkillsTeam,
  x: SkillAttempt,
  a: Caller,
  processedIn: ProcessedIn | null,
): SkillAttemptWire =>
  attemptWire(
    x,
    nameIn(team, x.athleteId, team.coach || team.staff),
    team.coach || team.own.includes(x.athleteId) || x.recordedBy === a.userID,
    processedIn,
  );

/** One attempt as the caller sees it, with where it was scored (`attemptPlaces`). */
const placedAttemptView = async (team: SkillsTeam, x: SkillAttempt, a: Caller) => {
  const places = await withTenant(await getOrm(), a, (em) => attemptPlaces(em, [x]));
  return attemptView(team, x, a, places.get(x.id) ?? null);
};

// --- teams and challenges ---------------------------------------------------------------------

/** The teams the caller coaches and the teams their own athletes play on. */
export const skillTeams = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/video/skills/teams" },
  async (): Promise<{ teams: SkillTeamWire[] }> =>
    guard(async () => {
      const a = await caller();
      const { teams } = await development.skillsTeams({ authData: a });
      const open = await withTenant(await getOrm(), a, async (em) => {
        const rows = teams.length
          ? await em.find(SkillChallengeRow, {
              teamId: { $in: teams.map((t) => t.id) as never[] },
              status: "open",
            })
          : [];
        const per = new Map<string, number>();
        for (const c of rows) if (challengeOpen(c)) per.set(c.teamId, (per.get(c.teamId) ?? 0) + 1);
        return per;
      });
      return {
        teams: teams.map((t) => ({
          id: t.id,
          name: t.name,
          sportKey: t.sportKey,
          coach: t.coach,
          own: t.own,
          openChallenges: open.get(t.id) ?? 0,
        })),
      };
    }),
);

/** A team's challenges (newest first) and, for its coach, the catalogue its sport offers. */
export const teamSkillChallenges = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/video/skills/teams/:teamId/challenges",
  },
  async ({ teamId }: { teamId: string }): Promise<SkillTeamChallengesWire> =>
    guard(async () => {
      const a = await caller();
      fromPublicId("team", teamId);
      const team = await skillsTeam(a, teamId);
      const allowed = await boardAllowed(a, team);
      const challenges = await withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(
          SkillChallengeRow,
          { teamId: teamId as never },
          { orderBy: { createdAt: "desc" }, limit: 50 },
        );
        const out: SkillChallengeWire[] = [];
        for (const c of rows) out.push(challengeWire(c, await countsFor(em, c, team, allowed)));
        return out;
      });
      return {
        team: team.team,
        coach: team.coach,
        catalogue: team.coach ? skillChallengesFor(team.team.sportKey).map((d) => d.kind) : [],
        challenges,
      };
    }),
);

/** The coach sets a challenge for their team (a kind the team's sport offers). */
export const createSkillChallenge = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/video/skills/challenges" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    teamId: string;
    kind: string;
    note?: string | null;
    closesAt?: string | null;
  }): Promise<SkillChallengeWire> =>
    guard(async () => {
      const a = await caller();
      fromPublicId("team", req.teamId);
      const team = await skillsTeam(a, req.teamId);
      if (!team.coach) throw APIError.notFound(NOT_FOUND);
      if (
        !isSkillChallengeKind(req.kind) ||
        !skillChallengesFor(team.team.sportKey).some((d) => d.kind === req.kind)
      )
        throw APIError.invalidArgument("This challenge isn't offered for the team's sport");
      const note = (req.note ?? "").trim().slice(0, 200) || null;
      let closesAt: Date | null = null;
      if (req.closesAt) {
        closesAt = new Date(req.closesAt);
        if (Number.isNaN(closesAt.getTime()) || closesAt <= new Date())
          throw APIError.invalidArgument("Pick a closing date in the future");
      }
      return once(a, "createSkillChallenge", req.idempotencyKey, async () =>
        withTenant(await getOrm(), a, async (em) => {
          await em.execute(
            "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
            [fromPublicId("tenant", a.tenantID)],
          );
          const c = em.create(SkillChallengeRow, {
            id: newPublicId("skillChallenge"),
            tenantId: a.tenantID as never,
            teamId: req.teamId as never,
            sportKey: team.team.sportKey,
            kind: req.kind,
            note,
            status: "open",
            closesAt,
            createdBy: a.userID as never,
            createdAt: new Date(),
            closedAt: null,
          });
          await em.flush();
          await recordAudit(a, a.tenantID, {
            action: "skill_challenge.created",
            scopePath: scopeOf(a),
            target: { type: "skill_challenge", id: c.id, label: req.kind },
            changes: [{ field: "kind", after: req.kind, class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          return challengeWire(c, { attempts: 0, ranked: 0, toReview: 0 });
        }),
      );
    }),
);

/** The coach closes a challenge: no new attempts; the leaderboard stays. */
export const closeSkillChallenge = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/video/skills/challenges/:id/close",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<SkillChallengeWire> =>
    guard(async () => {
      const a = await caller();
      const { c, team } = await challengeFor(a, req.id);
      if (!team.coach) throw APIError.notFound(NOT_FOUND);
      const allowed = await boardAllowed(a, team);
      return once(a, "closeSkillChallenge", req.idempotencyKey, async () =>
        withTenant(await getOrm(), a, async (em) => {
          const row = await em.findOneOrFail(SkillChallengeRow, { id: c.id as never });
          if (row.status !== "closed") {
            row.status = "closed";
            row.closedAt = new Date();
            await em.flush();
            await recordAudit(a, a.tenantID, {
              action: "skill_challenge.closed",
              scopePath: scopeOf(a),
              target: { type: "skill_challenge", id: row.id, label: row.kind },
              idempotencyKey: req.idempotencyKey,
            });
          }
          return challengeWire(row, await countsFor(em, row, team, allowed));
        }),
      );
    }),
);

/**
 * One challenge: the leaderboard (privacy rule applied), the attempts the caller may see
 * (coaches: all; families: their own athletes') and who the caller may record for.
 */
export const skillChallenge = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/video/skills/challenges/:id",
  },
  async ({ id }: { id: string }): Promise<SkillChallengeDetailWire> =>
    guard(async () => {
      const a = await caller();
      const { c, team } = await challengeFor(a, id);
      const whole = team.coach || team.staff;
      // Consent is asked for this read (DPIA: on every job and every read), not left to the
      // withdrawal subscriber having run.
      const allowed = await boardAllowed(a, team);
      const board = await leaderboardFor(a, c, team, allowed);
      const own = new Set(team.own);
      const consented = await recordable(a, team.own);
      return withTenant(await getOrm(), a, async (em) => {
        const rows = (
          await em.find(
            SkillAttemptRow,
            whole
              ? { challengeId: c.id as never }
              : { challengeId: c.id as never, athleteId: { $in: [...own] as never[] } },
            { orderBy: { createdAt: "desc" }, limit: 200 },
          )
        ).filter((x) => allowed.has(x.athleteId) || consented.has(x.athleteId));
        const places = await attemptPlaces(em, rows);
        return {
          challenge: challengeWire(c, await countsFor(em, c, team, allowed)),
          team: team.team,
          coach: team.coach,
          showNames: board.showNames,
          leaderboard: board.rows,
          sample: board.sample,
          processedIn: board.processedIn,
          attempts: rows.map((x) => attemptView(team, x, a, places.get(x.id) ?? null)),
          recorders: team.own.map((athleteId) => ({
            athleteId,
            firstName: nameIn(team, athleteId, false),
            consented: consented.has(athleteId),
          })),
        };
      });
    }),
);

// --- attempts ---------------------------------------------------------------------------------

/**
 * A guardian (for their child) or an adult athlete (for themself) starts an attempt: the
 * challenge is open, the athlete plays on the team and has a skills challenges consent.
 */
export const startSkillAttempt = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/video/skills/challenges/:id/attempts",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    athleteId: string;
  }): Promise<SkillAttemptWire> =>
    guard(async () => {
      const a = await caller();
      const { c, team } = await challengeFor(a, req.id);
      fromPublicId("athlete", req.athleteId);
      if (!team.own.includes(req.athleteId)) throw APIError.notFound(NOT_FOUND);
      if (!challengeOpen(c)) throw APIError.failedPrecondition("This challenge is closed");
      if (!(await recordable(a, [req.athleteId])).has(req.athleteId))
        throw APIError.failedPrecondition(await recordRefusal(a, req.athleteId));
      return once(a, "startSkillAttempt", req.idempotencyKey, async () =>
        withTenant(await getOrm(), a, async (em) => {
          // Each scored attempt is a GPU job: a player gets a bounded number a day.
          const today = await em.count(SkillAttemptRow, {
            athleteId: req.athleteId as never,
            createdAt: { $gte: new Date(Date.now() - DAY_MS) },
          });
          if (today >= MAX_ATTEMPTS_PER_DAY)
            throw APIError.resourceExhausted(
              `Up to ${MAX_ATTEMPTS_PER_DAY} attempts a day for each player: try again tomorrow`,
            );
          const x = em.create(SkillAttemptRow, {
            id: newPublicId("skillAttempt"),
            tenantId: a.tenantID as never,
            challengeId: c.id as never,
            athleteId: req.athleteId as never,
            recordedBy: a.userID as never,
            status: "awaiting_upload",
            clipState: "none",
            fileId: null,
            objectKey: null,
            runner: null,
            value: null,
            confidence: null,
            flags: [],
            events: 0,
            durationS: null,
            gpuSeconds: 0,
            credits: 0,
            errorCode: null,
            createdAt: new Date(),
            uploadedAt: null,
            scoredAt: null,
            reviewedBy: null,
            reviewedAt: null,
            retentionUntil: null,
          });
          await em.flush();
          // A new attempt has no result yet, so nothing was processed anywhere.
          return attemptView(team, x, a, null);
        }),
      );
    }),
);

/** A signed multipart upload into the private `skill_clip` slot (60 s at most). */
export const requestSkillUpload = api(
  {
    expose: true,
    auth: true,
    sensitive: true,
    method: "POST",
    path: "/video/skills/attempts/:id/upload",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    name: string;
    mime: string;
    sizeBytes: number;
    durationS: number;
  }): Promise<SkillUploadStartWire> =>
    guard(async () => {
      const a = await caller();
      const { x, own } = await attemptFor(a, req.id);
      if (!own) throw APIError.notFound(NOT_FOUND);
      if (x.clipState !== "none" || x.status !== "awaiting_upload")
        throw APIError.failedPrecondition("This attempt already has its clip");
      if (!Number.isFinite(req.durationS) || req.durationS <= 0)
        throw APIError.invalidArgument("durationS must be a positive number");
      if (req.durationS > SKILL_CLIP_MAX_SECONDS + 1)
        throw APIError.invalidArgument("Record up to 60 seconds");
      const stored = await once(a, "requestSkillUpload", req.idempotencyKey, async () => {
        // The Video Analytics allowance hook (a no-op until the pool exists; see the file).
        await countShortVideo(a, x.id);
        const up = await files.requestSkillClipUpload(
          { ownerId: x.id, name: req.name, mime: req.mime, sizeBytes: req.sizeBytes },
          { authData: a },
        );
        await withTenant(await getOrm(), a, async (em) => {
          const row = await em.findOneOrFail(SkillAttemptRow, { id: x.id as never });
          row.fileId = up.file.id as never;
          row.durationS = req.durationS;
          await em.flush();
        });
        return { fileId: up.file.id };
      });
      return signedUploadStart(a, x.id, stored);
    }),
);

/** Every part is up: the clip is stored and scored (the local fake runner before the DPIA). */
export const skillUploaded = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/video/skills/attempts/:id/uploaded",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<SkillAttemptWire> =>
    guard(async () => {
      const a = await caller();
      const { x, c, team, own } = await attemptFor(a, req.id);
      if (!own) throw APIError.notFound(NOT_FOUND);
      const view = async () =>
        placedAttemptView(
          team,
          await withTenant(await getOrm(), a, (em) =>
            em.findOneOrFail(SkillAttemptRow, { id: x.id as never }),
          ),
          a,
        );
      // The runner first: anything but the local fake is refused before anything changes.
      const choice = await runnerChoice(a, "skills");
      const runner = skillRunnerFor(choice.value, choiceGates(choice));
      return once(a, "skillUploaded", req.idempotencyKey, async () => {
        if (x.status !== "awaiting_upload") return view();
        if (!x.fileId) throw APIError.failedPrecondition("Upload the clip first");
        // Consent may have ended since the attempt started.
        if (!(await recordable(a, [x.athleteId])).has(x.athleteId))
          throw APIError.failedPrecondition(await recordRefusal(a, x.athleteId));
        const done = await files.completeSkillClipUpload(
          { ownerId: x.id, fileId: x.fileId },
          { authData: a },
        );
        await withTenant(await getOrm(), a, async (em) => {
          const row = await em.findOneOrFail(SkillAttemptRow, { id: x.id as never });
          row.objectKey = done.objectKey;
          row.clipState = "stored";
          row.uploadedAt = new Date();
          await em.flush();
        });
        await scoreAttempt(a, x.id, c, runner);
        return view();
      });
    }),
);

/**
 * The coach checks an attempt: accept one the worker was unsure about (it counts), or reject one
 * (it leaves the leaderboard and progress).
 */
export const reviewSkillAttempt = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/video/skills/attempts/:id/review",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    decision: string;
  }): Promise<SkillAttemptWire> =>
    guard(async () => {
      const a = await caller();
      const { x, c, team } = await attemptFor(a, req.id);
      if (!team.coach) throw APIError.notFound(NOT_FOUND);
      if (req.decision !== "accept" && req.decision !== "reject")
        throw APIError.invalidArgument("decision is accept or reject");
      if (req.decision === "accept" && x.status !== "needs_review")
        throw APIError.failedPrecondition("Only an attempt waiting for a check can be accepted");
      if (req.decision === "reject" && x.status !== "needs_review" && x.status !== "scored")
        throw APIError.failedPrecondition("Only a scored attempt can be rejected");
      if (req.decision === "accept" && (x.value === null || x.value === undefined || x.value <= 0))
        throw APIError.failedPrecondition("There is no count to accept: reject it instead");
      // Accepting counts it on progress and the leaderboard: the consent must still stand.
      if (req.decision === "accept" && !(await recordable(a, [x.athleteId])).has(x.athleteId))
        throw APIError.failedPrecondition(
          "This player's skills challenges consent has ended: the attempt can't count",
        );
      return once(a, "reviewSkillAttempt", req.idempotencyKey, async () => {
        const was = x.status;
        const row = await withTenant(await getOrm(), a, async (em) => {
          const y = await em.findOneOrFail(SkillAttemptRow, { id: x.id as never });
          y.status = req.decision === "accept" ? "scored" : "rejected";
          y.reviewedBy = a.userID as never;
          y.reviewedAt = new Date();
          await em.flush();
          await recordAudit(a, a.tenantID, {
            action: "skill_attempt.reviewed",
            scopePath: scopeOf(a),
            target: { type: "skill_attempt", id: y.id, label: c.kind },
            changes: [{ field: "status", before: was, after: y.status, class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          return y;
        });
        if (row.status === "scored") await toProgress(a, row, c);
        else if (skillAttemptCounts(was)) await offProgress(a.tenantID, row, c);
        return placedAttemptView(team, row, a);
      });
    }),
);

/** Delete an attempt and its clip (the recorder, the athlete's family or the coach). */
export const deleteSkillAttempt = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/video/skills/attempts/:id",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<{ ok: boolean }> =>
    guard(async () => {
      const a = await caller();
      const { x, c, team, own } = await attemptFor(a, req.id);
      if (!team.coach && !own) throw APIError.notFound(NOT_FOUND);
      return once(a, "deleteSkillAttempt", req.idempotencyKey, async () => {
        await files.purgeSkillClip({ tenantId: a.tenantID, ownerId: x.id });
        // Its face-blurred copies (blur.ts) go with it, not when they expire.
        await purgeBlursOf(a.tenantID, x.id);
        if (skillAttemptCounts(x.status)) await offProgress(a.tenantID, x, c);
        await withTenant(await getOrm(), a, async (em) => {
          await em.nativeDelete(SkillAttemptRow, { id: x.id as never });
          await recordAudit(a, a.tenantID, {
            action: "skill_attempt.deleted",
            scopePath: scopeOf(a),
            target: { type: "skill_attempt", id: x.id, label: c.kind },
            idempotencyKey: req.idempotencyKey,
          });
        });
        return { ok: true };
      });
    }),
);
