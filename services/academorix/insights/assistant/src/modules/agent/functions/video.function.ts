import { config, video_analysis } from "~encore/clients";
import { z } from "zod";

import type { AuthData } from "#lib/auth-data";
import { aiAllowedAthletes } from "../../ai_consent/functions/ai-consent.function";
import type { BuiltContext } from "../../assistant/functions/context.function";
import type { ReadTool } from "../../chat/functions/types.function";
import { placedToolResult } from "./processed-in-facts.function";
import { videoStatsFacts } from "./video-stats-facts.function";
import { coded } from "#lib/errors";
import { videoRegionAllows, type VideoAskDeps } from "./video-ask.function";

/*
 * Video match summaries (phase 5a, ADR 0041 "Language"; flag `ai.video.summaries`, off). One read:
 * the approved, confident video numbers of a fixture from the video-analysis service AS THE
 * CALLER, which applies the persona (a coach their team, a guardian their own child, an adult
 * athlete themself; nothing before the coach approved, nothing below the confidence threshold,
 * no athlete without video analysis consent). On top of that the child's AI consent (C9): an
 * athlete without it is counted, never named or measured in the prompt. Numbers in a summary come
 * from here, never from model text. No frame, clip or image ever reaches the model. The demo
 * engine's numbers carry video-analysis' `sample` mark through to the model (told to say so) and
 * to the answer's "Sample result" label (`../sample-facts.ts`); a result processed outside Doha
 * carries its place to the answer's processing notice and the summary draft
 * (`../processed-in-facts.ts`).
 *
 * Region (CTO decision 26 Nov 2026 on ACA-1422): the summaries wait behind the same rule as "Ask
 * about this match" (`videoRegionAllows`): a US academy needs the flag alone; an academy in any
 * other region also needs its own setting `ai.video.ask.outsideUs` (off by default, turned on by an
 * owner or admin after reading the words); an unknown region is refused.
 */

type Caller = AuthData & { tenantID: string; userID: string };

export const VIDEO_SUMMARIES_FLAG = "ai.video.summaries";
export const VIDEO_SUMMARIES_OFF = "Video summaries are not available for this academy";

/**
 * `ai.video.summaries` for the caller (a tenant capability, off everywhere) and the region rule
 * (an academy outside the US also needs `ai.video.ask.outsideUs`, ACA-1422).
 */
export async function videoSummariesOn(a: AuthData, deps: VideoAskDeps = {}): Promise<boolean> {
  if (!(await config.capabilityFlag({ key: "ai.video.summaries" }, { authData: a })).on)
    return false;
  return videoRegionAllows(a, deps);
}

/** One fixture's approved video numbers as the model's facts, with their sample and place. */
async function videoMatchRead(a: AuthData, fixtureId: string) {
  const s = await video_analysis.videoMatchStats({ fixtureId }, { authData: a });
  const ids = s.matches.flatMap((m) => m.athletes.map((x) => x.athleteId));
  const allowed = await aiAllowedAthletes(ids, a);
  return videoStatsFacts(s, allowed);
}

/** The allow-listed facts for one fixture's approved video numbers. */
export async function videoMatchFacts(a: AuthData, fixtureId: string): Promise<BuiltContext> {
  const { facts, records, sample, processedIn } = await videoMatchRead(a, fixtureId);
  return { facts, records, sample, processedIn };
}

/** The capability's context builder: refused while `ai.video.summaries` is off. */
export async function videoSummaryContext(a: AuthData, fixtureId: string): Promise<BuiltContext> {
  if (!(await videoSummariesOn(a)))
    throw coded.failedPrecondition("assistant_video_summaries_off", VIDEO_SUMMARIES_OFF);
  return videoMatchFacts(a, fixtureId);
}

export function videoTools(a: Caller): ReadTool[] {
  return [
    {
      kind: "read",
      name: "video_match_stats",
      description:
        "Approved, measured numbers from a match's video analysis for the fixture on screen (the coach's team; a guardian's own child; an adult athlete's own): per player first name, metric (unit in its name), value and confidence. Quote numbers exactly as given; never estimate one. Players without AI consent are only counted. When the result has `sample: true`, the numbers were made by the demo engine, not measured from the video: say so before giving any of them.",
      audiences: ["staff", "family"],
      input: z.object({ fixtureId: z.string().regex(/^fxt_[A-Za-z0-9_-]{4,40}$/) }).strict(),
      run: async (i) => {
        const { fixtureId } = i as { fixtureId: string };
        return placedToolResult(await videoMatchRead(a, fixtureId));
      },
    },
  ];
}
