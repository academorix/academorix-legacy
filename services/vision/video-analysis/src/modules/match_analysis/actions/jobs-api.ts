import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { config } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { tenantCaller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import { requireVideoOn } from "../services/access";
import { VideoJobRow, VideoMatchRow } from "../../../database/entities/entities";
import { HighlightReelRow } from "../../highlights/functions/highlight-entities";
import { getOrm } from "../../../database/orm";
import { SkillAttemptRow } from "../../skills_challenges/functions/skills-entities";

/*
 * GET /video/jobs — the Activity panel's "Jobs" tab (owner decision: Needs you / Jobs / Updates):
 * the video work the CALLER started, newest first, at most 50: match analyses (`video_jobs` they
 * started), highlight reel builds (while `video.highlights` is on) and skills attempts they
 * recorded (while `video.skillsChallenges` is on). The tenant comes from the session; nobody
 * else's work is listed. `video.analysis` off → not_found, as every video endpoint. Ids, kinds and
 * statuses only: no child's name, no number.
 */

type Caller = AuthData & { tenantID: string };

const LIMIT = 50;

export interface VideoActivityJobWire {
  id: string;
  /** match_analysis | highlight_reel | skills_attempt */
  kind: string;
  status: string;
  startedAt: string;
  /** The console page that shows it. */
  link: string | null;
}

const flagOn = async (a: Caller, key: string) =>
  (await config.capabilityFlag({ key }, { authData: a })).on;

export const myVideoJobs = api(
  { expose: true, auth: true, method: "GET", path: "/video/jobs" },
  async (): Promise<{ jobs: VideoActivityJobWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await requireVideoOn(a);
      const [highlights, skills] = [
        await flagOn(a, "video.highlights"),
        await flagOn(a, "video.skillsChallenges"),
      ];
      const me = a.userID as never;
      const items = await withTenant(await getOrm(), a, async (em) => {
        const jobs = await em.find(
          VideoJobRow,
          // A match's own analysis runs (other kinds of work list themselves below).
          { startedBy: me, kind: "match" },
          { orderBy: { createdAt: "desc" }, limit: LIMIT },
        );
        const matches = jobs.length
          ? await em.find(VideoMatchRow, { id: { $in: jobs.map((j) => j.matchId) as never[] } })
          : [];
        const fixtureOf = new Map(matches.map((m) => [m.id as string, m.fixtureId as string]));
        const out: VideoActivityJobWire[] = jobs.map((j) => {
          const fixtureId = fixtureOf.get(j.matchId as string);
          return {
            id: j.id,
            kind: "match_analysis",
            status: j.status,
            startedAt: j.createdAt.toISOString(),
            link: fixtureId ? `/competition/video/${fixtureId}` : null,
          };
        });
        if (highlights)
          for (const r of await em.find(
            HighlightReelRow,
            { createdBy: me },
            { orderBy: { createdAt: "desc" }, limit: LIMIT },
          ))
            out.push({
              id: r.id,
              kind: "highlight_reel",
              status: r.status,
              startedAt: r.createdAt.toISOString(),
              link: "/competition/video/highlights",
            });
        if (skills)
          for (const x of await em.find(
            SkillAttemptRow,
            { recordedBy: me },
            { orderBy: { createdAt: "desc" }, limit: LIMIT },
          ))
            out.push({
              id: x.id,
              kind: "skills_attempt",
              status: x.status,
              startedAt: x.createdAt.toISOString(),
              link: `/development/skills/${x.challengeId as string}`,
            });
        return out;
      });
      items.sort((x, y) => y.startedAt.localeCompare(x.startedAt) || y.id.localeCompare(x.id));
      return { jobs: items.slice(0, LIMIT) };
    }),
);
