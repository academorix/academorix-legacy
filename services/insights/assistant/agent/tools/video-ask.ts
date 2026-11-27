import { ai, config, tenancy, video_analysis } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { aiAllowedAthletes } from "../../ai-consent";
import { callerIsMinorAthlete, MINOR_AI_OFF } from "../../minors";
import type { ReadTool } from "../types";
import { videoAskFacts, videoAskInput } from "../video-ask-facts";
import { allowedVideoAskRegions, videoAskRegionAllowed } from "../video-ask-region";
import { coded } from "../../../../lib/errors";

/*
 * "Ask about this match" (AI scope wave 2, flag `ai.video.ask`, off everywhere). One read tool for
 * the chat agent: a match's EVENT LIST and per-player stats from video-analysis AS THE CALLER (the
 * coach of the fixture's team; anyone else gets not_found), answered with the matching clips'
 * time ranges. Never a frame, an image or the video: no Claude step ever sees footage.
 *
 * Offered, and run, only when every gate holds (checked again inside `run`, before anything is
 * read):
 * - `ai.video.ask` is on for the academy;
 * - the academy's data region (tenancy, from the session) is on the operator-only, audited setting
 *   `ai.video.ask.allowedRegions` (ACA-1399; seeded "us", so a UAE academy is refused until the
 *   owner widens it with the video-AI switch-on and the DPIA sign-off —
 *   docs/policies/dpia-ai-agent-addendum.md §1a). An unknown region, or a setting or region that
 *   cannot be read, is always refused;
 * - the platform/ai gate is open (`ai.availability`: the kill switch `ai.engine` and the academy's
 *   own AI switch);
 * - the caller is not an athlete under 18 (C10).
 * Per-child AI consent (C9) and the naming rules are in `video-ask-facts.ts` (only a named player
 * has a shirt number or stats). No special-category data: the read carries events and numbers
 * only.
 */

type Caller = AuthData & { tenantID: string; userID: string };

export const VIDEO_ASK_FLAG = "ai.video.ask";
export const VIDEO_ASK_OFF = "Questions about match videos are not available for this academy";
export interface VideoAskDeps {
  /** The academy's data region (tenancy, from the session). Tests pass a stand-in. */
  region?: (a: AuthData) => Promise<string>;
  /** The allowed regions setting's raw value. Tests pass a stand-in (or a failing read). */
  allowedRegions?: (a: AuthData) => Promise<string>;
}

const tenancyRegion = async (a: AuthData) =>
  (await tenancy.academyDataRegion({ authData: a })).region;

/** `ai.video.ask.allowedRegions`: operator-only (global), audited, seeded "us". */
const settingRegions = async (a: AuthData) =>
  (await config.capabilityText({ key: "ai.video.ask.allowedRegions" }, { authData: a })).value;

/** The flag and the region rule: whether the tool may be offered at all. */
export async function videoAskOn(a: AuthData, deps: VideoAskDeps = {}): Promise<boolean> {
  if (!(await config.capabilityFlag({ key: "ai.video.ask" }, { authData: a })).on) return false;
  // A setting that cannot be read is refused (null), never read as the seed.
  const allowed = await (deps.allowedRegions ?? settingRegions)(a).catch(() => null);
  if (allowed === null) return false;
  const region = await (deps.region ?? tenancyRegion)(a).catch(() => null);
  return videoAskRegionAllowed(region, allowedVideoAskRegions(allowed));
}

/** Every gate, before anything is read: refused with a reason, never a partial answer. */
export async function assertVideoAskAllowed(a: AuthData, deps: VideoAskDeps = {}): Promise<void> {
  if (!(await videoAskOn(a, deps)))
    throw coded.failedPrecondition("assistant_video_ask_off", VIDEO_ASK_OFF);
  const on = await ai.availability({ authData: a });
  if (!on.on)
    throw coded.failedPrecondition(
      "assistant_ai_unavailable",
      on.message ?? "Academorix AI is not available right now",
    );
  if (await callerIsMinorAthlete(a))
    throw coded.permissionDenied("assistant_minor_ai_off", MINOR_AI_OFF);
}

export function videoAskTools(a: Caller, deps: VideoAskDeps = {}): ReadTool[] {
  return [
    {
      kind: "read",
      name: "video_match_events",
      description:
        "Events (sprint, pass, shot, possession, press) and per-player stats from the analysed video of the match on screen (pass its handle as `match`), optionally filtered by event kinds, side (ours | theirs), shirt number and minutes. Each event has its time and its clip as a time range (mm:ss–mm:ss). Answer only from these facts and give the matching clips' time ranges exactly as written; never estimate a number or a time. Players are first names, 'a player of ours' or 'an opponent'; stats are only for named players; never guess who someone is.",
      audiences: ["staff"],
      input: videoAskInput,
      run: async (i, ctx) => {
        await assertVideoAskAllowed(a, deps);
        const { match, ...filters } = videoAskInput.parse(i);
        const fixture = ctx.handles.get(match, "fixture");
        if (!fixture)
          throw coded.invalidArgument(
            "assistant_open_match_first_then_ask_about_it",
            "Open the match first, then ask about it",
          );
        const read = await video_analysis.videoMatchEvents(
          { fixtureId: fixture.id },
          { authData: a },
        );
        const named = (read.match?.tracks ?? [])
          .map((t) => t.athleteId)
          .filter((x): x is string => !!x);
        const allowed = await aiAllowedAthletes(named, a);
        const f = videoAskFacts(read, allowed, filters);
        return { model: f.facts, raw: f.facts, records: f.records };
      },
    },
  ];
}
