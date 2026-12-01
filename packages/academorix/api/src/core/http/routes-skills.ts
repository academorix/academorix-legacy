/**
 * Skills challenge routes (AI scope wave 2; services/academorix/coaching/video-analysis `skills-api.ts`).
 * Every endpoint is not_found while `video.skillsChallenges` is off, so screens behind the flag
 * never call them.
 */
import type { AcademorixClient } from "../client";
import type {
  SkillAttemptView,
  SkillChallengeDetail,
  SkillChallengeView,
  SkillTeamChallenges,
  SkillTeamView,
  SkillUploadStart,
} from "../coaching/skills";
import type { HttpRoute } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const SKILLS_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  skillTeams: {
    service: "video-analysis",
    endpoint: "GET /video/skills/teams",
    impl: (c) => async () =>
      (await wire<{ teams: SkillTeamView[] }>(c.enc.video_analysis.skillTeams())).teams,
  },
  teamSkillChallenges: {
    service: "video-analysis",
    endpoint: "GET /video/skills/teams/:teamId/challenges",
    impl: (c) => (teamId) =>
      wire<SkillTeamChallenges>(c.enc.video_analysis.teamSkillChallenges(teamId)),
  },
  createSkillChallenge: {
    service: "video-analysis",
    endpoint: "POST /video/skills/challenges",
    impl: (c) => (i) =>
      wire<SkillChallengeView>(
        c.enc.video_analysis.createSkillChallenge({
          idempotencyKey: i.idempotencyKey,
          teamId: i.teamId,
          kind: i.kind,
          note: i.note ?? null,
          closesAt: i.closesAt ?? null,
        }),
      ),
  },
  closeSkillChallenge: {
    service: "video-analysis",
    endpoint: "POST /video/skills/challenges/:id/close",
    impl: (c) => (i) =>
      wire<SkillChallengeView>(
        c.enc.video_analysis.closeSkillChallenge(i.id, { idempotencyKey: i.idempotencyKey }),
      ),
  },
  skillChallenge: {
    service: "video-analysis",
    endpoint: "GET /video/skills/challenges/:id",
    impl: (c) => (id) => wire<SkillChallengeDetail>(c.enc.video_analysis.skillChallenge(id)),
  },
  startSkillAttempt: {
    service: "video-analysis",
    endpoint: "POST /video/skills/challenges/:id/attempts",
    impl: (c) => (i) =>
      wire<SkillAttemptView>(
        c.enc.video_analysis.startSkillAttempt(i.id, {
          idempotencyKey: i.idempotencyKey,
          athleteId: i.athleteId,
        }),
      ),
  },
  requestSkillUpload: {
    service: "video-analysis",
    endpoint: "POST /video/skills/attempts/:id/upload",
    impl: (c) => (i) =>
      wire<SkillUploadStart>(
        c.enc.video_analysis.requestSkillUpload(i.id, {
          idempotencyKey: i.idempotencyKey,
          name: i.name,
          mime: i.mime,
          sizeBytes: i.sizeBytes,
          durationS: i.durationS,
        }),
      ),
  },
  skillUploaded: {
    service: "video-analysis",
    endpoint: "POST /video/skills/attempts/:id/uploaded",
    impl: (c) => (i) =>
      wire<SkillAttemptView>(
        c.enc.video_analysis.skillUploaded(i.id, { idempotencyKey: i.idempotencyKey }),
      ),
  },
  reviewSkillAttempt: {
    service: "video-analysis",
    endpoint: "POST /video/skills/attempts/:id/review",
    impl: (c) => (i) =>
      wire<SkillAttemptView>(
        c.enc.video_analysis.reviewSkillAttempt(i.id, {
          idempotencyKey: i.idempotencyKey,
          decision: i.decision,
        }),
      ),
  },
  deleteSkillAttempt: {
    service: "video-analysis",
    endpoint: "DELETE /video/skills/attempts/:id",
    impl: (c) => (i) =>
      wire<{ ok: boolean }>(
        c.enc.video_analysis.deleteSkillAttempt(i.id, { idempotencyKey: i.idempotencyKey }),
      ),
  },
};
