import { ai, config, tenancy, video_analysis } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { aiAllowedAthletes } from "../../ai_consent/functions/ai-consent.function";
import { callerIsMinorAthlete, MINOR_AI_OFF } from "../../ai_consent/functions/minors.function";
import type { ReadTool } from "../../chat/functions/types.function";
import { placedToolResult } from "./processed-in-facts.function";
import { videoAskFacts, videoAskInput } from "../../chat/functions/video-ask-facts.function";
import { coded } from "#lib/errors";
import {
  VIDEO_AI_HOME_REGION,
  videoAiRegionKind,
  videoAiRegionVerdict,
} from "./video-outside-us.function";

/*
 * "Ask about this match" (AI scope wave 2, flag `ai.video.ask`, off everywhere). One read tool for
 * the chat agent: a match's EVENT LIST and per-player stats from video-analysis AS THE CALLER (the
 * coach of the fixture's team; anyone else gets not_found), answered with the matching clips'
 * time ranges. Never a frame, an image or the video: no Claude step ever sees footage.
 *
 * Offered, and run, only when every gate holds (checked again inside `run`, before anything is
 * read):
 * - `ai.video.ask` is on for the academy;
 * - the academy's data region allows it (`video-outside-us.function.ts`): a US-region academy
 *   needs no more; any other registry region (`uae`, `ksa`, `bhr`) only while the academy's own
 *   setting `ai.video.ask.outsideUs` is on (an owner or admin turns it on in Settings → AI after
 *   reading the words; CTO decision 26 Nov 2026 on ACA-1422); an unknown region is always refused
 *   (apps/academorix/help/src/internal/policies/dpia-ai-agent-addendum.md §1a and row 12);
 * - the platform/ai gate is open (`ai.availability`: the kill switch `ai.engine` and the academy's
 *   own AI switch);
 * - the caller is not an athlete under 18 (C10).
 * Per-child AI consent (C9) and the naming rules are in `video-ask-facts.ts` (only a named player
 * has a shirt number or stats), with the demo engine's `sample` mark passed on, and a match
 * processed outside Doha gives the answer its processing notice (`../processed-in-facts.ts`). No
 * special-category data: the read carries events and numbers only.
 */

type Caller = AuthData & { tenantID: string; userID: string };

export const VIDEO_ASK_FLAG = "ai.video.ask";
export const VIDEO_ASK_OFF = "Questions about match videos are not available for this academy";
/** The data region that needs no academy setting (the model step runs where it lives). */
export const VIDEO_ASK_REGION = VIDEO_AI_HOME_REGION;

export interface VideoAskDeps {
  /** The academy's data region (tenancy, from the session). Tests pass a stand-in. */
  region?: (a: AuthData) => Promise<string>;
  /** The academy's `ai.video.ask.outsideUs` answer (platform/ai). Tests pass a stand-in. */
  outsideUs?: (a: AuthData) => Promise<boolean>;
}

const tenancyRegion = async (a: AuthData) =>
  (await tenancy.academyDataRegion({ authData: a })).region;

const academyOutsideUs = async (a: AuthData) => (await ai.videoOutsideUs({ authData: a })).on;

/**
 * The region rule for every Claude step over match video ("Ask about this match" and the video
 * summaries): the academy's data region (unreadable = unknown = refused); the academy's setting
 * `ai.video.ask.outsideUs` is read only for a region that needs it, so a US academy never reads it
 * and an unknown one is refused whatever it says. An unreadable setting reads as off.
 */
export async function videoRegionAllows(a: AuthData, deps: VideoAskDeps = {}): Promise<boolean> {
  const region = await (deps.region ?? tenancyRegion)(a).catch(() => "unknown");
  if (videoAiRegionKind(region) !== "registry") return videoAiRegionVerdict(region, false).allowed;
  const outsideUs = await (deps.outsideUs ?? academyOutsideUs)(a).catch(() => false);
  return videoAiRegionVerdict(region, outsideUs).allowed;
}

/** The flag and the region rule: whether the tool may be offered at all. */
export async function videoAskOn(a: AuthData, deps: VideoAskDeps = {}): Promise<boolean> {
  if (!(await config.capabilityFlag({ key: "ai.video.ask" }, { authData: a })).on) return false;
  return videoRegionAllows(a, deps);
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
        "Events (sprint, pass, shot, possession, press) and per-player stats from the analysed video of the match on screen (pass its handle as `match`), optionally filtered by event kinds, side (ours | theirs), shirt number and minutes. Each event has its time and its clip as a time range (mm:ss–mm:ss). Answer only from these facts and give the matching clips' time ranges exactly as written; never estimate a number or a time. Players are first names, 'a player of ours' or 'an opponent'; stats are only for named players; never guess who someone is. When the result has `sample: true`, the events and numbers were made by the demo engine, not found in the video: say so before giving any of them.",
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
        return placedToolResult(videoAskFacts(read, allowed, filters));
      },
    },
  ];
}
