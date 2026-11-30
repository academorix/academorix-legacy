import { VIDEO_EVENT_KINDS, videoClipRange, videoClock } from "@academorix/domain";
import { z } from "zod";

import {
  processedAbroad,
  type ProcessedAbroad,
} from "../../agent/functions/processed-in-facts.function";
import { sampleFacts } from "../../agent/functions/sample-facts.function";

/*
 * "Ask about this match" (AI scope wave 2, `ai.video.ask`): the model's view of one analysed
 * match, pure so the tests and the eval harness use the same rules. From video-analysis' event
 * list and stats only — kinds, times, sides, shirt numbers, numbers with their confidence — never
 * a frame, an image, the video or a position history. Each event comes with its clip time range
 * (5 s either side), which the answer quotes.
 *
 * Who is named: a player of ours is a first name only when the coach confirmed the track, the
 * athlete still has a video analysis consent (video-analysis decides) AND their AI consent is a
 * yes (C9; for a child that is the guardian's). Only a named player has a shirt number and stats.
 * Everyone else carries neither (C9, DPIA §6 and §3 step 12): a confirmed player without AI
 * consent is "a player of ours" and only counted; an unconfirmed track (possibly a child whose
 * guardian said no, whom a coach could tell from the roster by number) is "a player of ours"; an
 * opponent (another club's child, no consent here) is "an opponent". No record id reaches the
 * model. A match the demo engine made carries its `sample` mark on, with the instruction to say so
 * (`sample-facts.ts`); a match processed outside Doha gives its place for the answer's processing
 * notice (`processed-in-facts.ts`), never to the model.
 */

/** The most events one answer reads (after the tool's filters), earliest first. */
export const VIDEO_ASK_MAX_EVENTS = 80;
/** Seconds of video either side of an event in its clip. */
export const VIDEO_ASK_CLIP_PAD_S = 5;

export const videoAskInput = z
  .object({
    /** The match on screen, by handle (never an id). */
    match: z.string().regex(/^r\d{1,3}$/),
    kinds: z.array(z.enum(VIDEO_EVENT_KINDS)).max(VIDEO_EVENT_KINDS.length).optional(),
    side: z.enum(["ours", "theirs"]).optional(),
    shirtNumber: z.number().int().min(0).max(99).optional(),
    fromMinute: z.number().min(0).max(240).optional(),
    toMinute: z.number().min(0).max(240).optional(),
  })
  .strict();
export type VideoAskInput = z.infer<typeof videoAskInput>;

export interface VideoAskRead {
  match: {
    sportKey: string;
    status: string;
    durationS: number;
    tracks: {
      trackId: string;
      side: string;
      role: string;
      shirtNumber: number | null;
      athleteId: string | null;
      firstName: string | null;
    }[];
    events: { kind: string; tMs: number; trackId: string | null; confidence: number }[];
    metrics: { trackId: string; metric: string; value: number; confidence: number }[];
    eventsLeftOut: number;
    /** Made by the demo engine, not from the video (server-set). */
    sample?: boolean;
    /** Where the shown result was processed: "eu" | "us", null in Doha (server-set). */
    processedIn?: string | null;
  } | null;
}

interface Who {
  label: string;
  side: string;
  /** A named player (confirmed, video-consented, AI-allowed): shirt number and stats may be shown. */
  stats: boolean;
}

/** The facts for the model, filtered by the tool input. `allowed` = athletes with AI consent. */
export function videoAskFacts(
  read: VideoAskRead,
  allowed: ReadonlySet<string>,
  input: Omit<VideoAskInput, "match">,
): { facts: Record<string, unknown>; records: number; processedIn: ProcessedAbroad | null } {
  const m = read.match;
  if (!m) return { facts: { analysed: false }, records: 0, processedIn: null };
  const who = new Map<string, Who>();
  let withoutAiConsent = 0;
  for (const t of m.tracks) {
    if (t.role === "referee") {
      who.set(t.trackId, { label: "referee", side: "none", stats: false });
      continue;
    }
    if (t.side === "ours" && t.athleteId) {
      if (allowed.has(t.athleteId) && t.firstName) {
        who.set(t.trackId, { label: t.firstName, side: "ours", stats: true });
      } else {
        withoutAiConsent++;
        who.set(t.trackId, { label: "a player of ours", side: "ours", stats: false });
      }
      continue;
    }
    // Not named: no shirt number and no stats, whoever it is.
    if (t.side === "ours")
      who.set(t.trackId, { label: "a player of ours", side: "ours", stats: false });
    else if (t.side === "theirs")
      who.set(t.trackId, { label: "an opponent", side: "theirs", stats: false });
    else who.set(t.trackId, { label: "unknown player", side: "unknown", stats: false });
  }
  const from = input.fromMinute !== undefined ? input.fromMinute * 60_000 : 0;
  const to = input.toMinute !== undefined ? input.toMinute * 60_000 : Number.POSITIVE_INFINITY;
  const numberTracks =
    input.shirtNumber !== undefined
      ? new Set(
          m.tracks
            .filter((t) => t.shirtNumber === input.shirtNumber)
            .filter((t) => !input.side || t.side === input.side)
            .filter((t) => who.get(t.trackId)?.stats)
            .map((t) => t.trackId),
        )
      : null;
  const matching = m.events.filter((e) => {
    if (input.kinds?.length && !input.kinds.includes(e.kind as never)) return false;
    if (e.tMs < from || e.tMs > to) return false;
    const w = e.trackId ? who.get(e.trackId) : undefined;
    if (input.side && w?.side !== input.side) return false;
    if (numberTracks && (!e.trackId || !numberTracks.has(e.trackId))) return false;
    return true;
  });
  const shown = matching.slice(0, VIDEO_ASK_MAX_EVENTS);
  const events = shown.map((e) => {
    const clip = videoClipRange(e.tMs, m.durationS, VIDEO_ASK_CLIP_PAD_S * 1000);
    const w = e.trackId ? who.get(e.trackId) : undefined;
    return {
      kind: e.kind,
      at: videoClock(e.tMs),
      clip: `${videoClock(clip.fromMs)}–${videoClock(clip.toMs)}`,
      player: w?.label ?? null,
      side: w?.side ?? null,
      confidence: Math.round(e.confidence * 100) / 100,
    };
  });
  const players: { player: string; side: string; stats: Record<string, unknown> }[] = [];
  for (const t of m.tracks) {
    const w = who.get(t.trackId);
    if (!w?.stats) continue;
    if (input.side && w.side !== input.side) continue;
    if (numberTracks && !numberTracks.has(t.trackId)) continue;
    const stats: Record<string, unknown> = {};
    for (const x of m.metrics.filter((mx) => mx.trackId === t.trackId))
      stats[x.metric] = {
        value: Math.round(x.value * 100) / 100,
        confidence: Math.round(x.confidence * 100) / 100,
      };
    if (Object.keys(stats).length) players.push({ player: w.label, side: w.side, stats });
  }
  return {
    facts: {
      analysed: true,
      ...sampleFacts(m.sample === true),
      sportKey: m.sportKey,
      reviewed: m.status === "approved",
      length: videoClock(m.durationS * 1000),
      clipPaddingSeconds: VIDEO_ASK_CLIP_PAD_S,
      events,
      eventsMatching: matching.length,
      eventsShown: events.length,
      eventsNotRead: m.eventsLeftOut,
      players,
      playersWithoutAiConsent: withoutAiConsent,
    },
    records: players.length,
    processedIn: processedAbroad(m.processedIn),
  };
}
