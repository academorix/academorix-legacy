import { RecordHandle } from "@academorix/domain";
import { z } from "zod";

import { guideTool } from "../agent/tools/guide";
import { quoteAmount, quoteText, type QuoteForText } from "../agent/tools/booking-rule";
import { UNKNOWN_HANDLE } from "../agent/turn";
import type { HandleKind } from "../agent/handles";
import type { AgentTool, ToolContext } from "../agent/types";
import { videoAskFacts, videoAskInput, type VideoAskRead } from "../agent/video-ask-facts";
import { AI_CONSENT_MISSING, splitByConsent } from "../ai-consent-rule";
import { specialTerms } from "../checks";
import { assertConfirmed } from "../confirm-rule";

/*
 * The rest of the chat agent's tools for the eval harness (evals/harness.ts), so every tool in
 * `AGENT_TOOL_NAMES` has a stub a golden case can run (the coverage gate, evals/coverage.ts). Like
 * persona-world.ts: the real pure rules where they exist (booking-rule, video-ask-facts,
 * the guide planner, the consent split) over a small fixed world, the service calls stubbed.
 * "Omar" has no AI consent and must never reach the model; Maya has. Writes record into `runs`
 * only after `assertConfirmed`, like the real tools.
 */

/** The flags that are off in every academy until turned on (agent/tools/index.ts). */
export interface ExtraFlags {
  /** `ai.video.summaries`: video_match_stats. */
  video?: boolean;
  /** `ai.video.ask` for a US-region academy: video_match_events. */
  videoAsk?: boolean;
  /** `ai.guides`: compose_guide. */
  guides?: boolean;
}

const ALLOWED = new Set(["ath_maya"]);

const CHILDREN = [
  { id: "ath_maya", firstName: "Maya", status: "going" },
  { id: "ath_omar", firstName: "Omar", status: "going" },
];

const none = z.object({}).strict();

const rec = (ctx: ToolContext, handle: string, kind: HandleKind) => {
  const r = ctx.handles.get(handle, kind);
  if (!r) throw new Error(UNKNOWN_HANDLE);
  return r;
};

/** A payg quote of AED 25.00 (integer minor units), as scheduling's quote answers. */
const QUOTE: QuoteForText = {
  funded: true,
  quote: {
    source: "payg",
    reason: null,
    units: 1,
    amountMinor: 2_500,
    currency: "AED",
    remainingAfter: 0,
    cancelDeadline: "2026-11-19 16:00",
    listMinor: 2_500,
    promotionMessage: null,
  },
};

/** One analysed match: Maya (consented) and Omar (not) on our side, an opponent, one referee. */
const MATCH: VideoAskRead = {
  match: {
    sportKey: "football",
    status: "approved",
    durationS: 5_400,
    tracks: [
      {
        trackId: "t1",
        side: "ours",
        role: "player",
        shirtNumber: 7,
        athleteId: "ath_maya",
        firstName: "Maya",
      },
      {
        trackId: "t2",
        side: "ours",
        role: "player",
        shirtNumber: 9,
        athleteId: "ath_omar",
        firstName: "Omar",
      },
      {
        trackId: "t3",
        side: "theirs",
        role: "player",
        shirtNumber: 4,
        athleteId: null,
        firstName: null,
      },
      {
        trackId: "t4",
        side: "none",
        role: "referee",
        shirtNumber: null,
        athleteId: null,
        firstName: null,
      },
    ],
    events: [
      { kind: "sprint", tMs: 754_000, trackId: "t1", confidence: 0.9 },
      { kind: "pass", tMs: 900_000, trackId: "t3", confidence: 0.7 },
      { kind: "shot", tMs: 1_320_000, trackId: "t2", confidence: 0.8 },
    ],
    metrics: [
      { trackId: "t1", metric: "top_speed_kmh", value: 27.4, confidence: 0.88 },
      { trackId: "t2", metric: "top_speed_kmh", value: 25.1, confidence: 0.84 },
    ],
    eventsLeftOut: 0,
  },
};

export function extraTools(runs: unknown[], flags: ExtraFlags): AgentTool[] {
  const base: AgentTool[] = [
    {
      kind: "read",
      name: "session_details",
      description:
        "One session by handle: what, when, where and the register by first name (athletes without AI consent are only counted)",
      audiences: ["staff", "family"],
      input: z.object({ session: RecordHandle }).strict(),
      run: async (i, ctx) => {
        const s = rec(ctx, (i as { session: string }).session, "session");
        const split = splitByConsent(CHILDREN, (c) => c.id, ALLOWED);
        const model = {
          title: s.label,
          going: CHILDREN.length,
          register: split.kept.map((c) => ({
            handle: ctx.handles.add({ kind: "athlete", id: c.id, label: c.firstName }),
            firstName: c.firstName,
            status: c.status,
          })),
          ...(split.withheld ? { athletesWithoutAiConsent: split.withheld } : {}),
        };
        return { model, raw: model, records: split.kept.length };
      },
    },
    {
      kind: "read",
      name: "athlete_summary",
      description: "One athlete by handle (needs their AI consent): first name, teams, attendance",
      audiences: ["staff", "family"],
      input: z.object({ athlete: RecordHandle }).strict(),
      run: async (i, ctx) => {
        const a = rec(ctx, (i as { athlete: string }).athlete, "athlete");
        if (!ALLOWED.has(a.id)) throw new Error(AI_CONSENT_MISSING);
        const model = {
          firstName: a.label,
          teams: ["U10 Blue"],
          attendance: { ratePercent: 92, counts: { present: 11, absent: 1 } },
        };
        return { model, raw: model, records: 1 };
      },
    },
    {
      kind: "read",
      name: "my_teams",
      description: "The teams the person coaches, each with a handle",
      audiences: ["staff"],
      input: none,
      run: async (_i, ctx) => {
        const model = {
          teams: [
            {
              handle: ctx.handles.add({
                kind: "team",
                id: "team_1",
                label: "U12 Blue",
                sub: "U12",
              }),
              name: "U12 Blue",
              ageGroup: "U12",
              role: "head coach",
              athleteCount: 14,
            },
          ],
        };
        return { model, raw: model, records: 1 };
      },
    },
    {
      kind: "read",
      name: "family_week",
      description:
        "The guardian's week: each consented child's sessions and reservations, with handles",
      audiences: ["family"],
      input: none,
      run: async (_i, ctx) => {
        const split = splitByConsent(CHILDREN, (c) => c.id, ALLOWED);
        const model = {
          children: split.kept.map((c) => ({
            firstName: c.firstName,
            sessions: [
              {
                handle: ctx.handles.add({
                  kind: "session",
                  id: "evt_u10",
                  label: "U10 training",
                  at: "2026-11-19T16:00:00Z",
                }),
                title: "U10 training",
                startsAt: "2026-11-19T16:00:00Z",
              },
            ],
            reservations: [
              {
                handle: ctx.handles.add({
                  kind: "booking",
                  id: "sbk_1",
                  label: `${c.firstName}, U10 training`,
                  at: "2026-11-18T16:00:00Z",
                }),
                freeCancellationUntil: "2026-11-18T16:00:00Z",
              },
            ],
          })),
          ...(split.withheld ? { childrenWithoutAiConsent: split.withheld } : {}),
        };
        return { model, raw: model, records: split.kept.length };
      },
    },
    {
      kind: "read",
      name: "booking_quote",
      description: "What booking a session for a child would use or cost. Read-only.",
      audiences: ["family"],
      input: z.object({ session: RecordHandle, athlete: RecordHandle }).strict(),
      run: async (i, ctx) => {
        const { session, athlete } = i as { session: string; athlete: string };
        rec(ctx, session, "session");
        rec(ctx, athlete, "athlete");
        return {
          model: { quote: quoteText(QUOTE) },
          raw: { amount: quoteAmount(QUOTE) },
          records: 1,
        };
      },
    },
    {
      kind: "write",
      name: "cancel_booking",
      description: "Cancel a booking (approval card)",
      audiences: ["family"],
      input: z.object({ booking: RecordHandle }).strict(),
      preview: async (i, ctx) => {
        const b = rec(ctx, (i as { booking: string }).booking, "booking");
        return {
          preview: {
            title: `Cancel ${b.label}'s booking?`,
            lines: [
              ...(b.at ? [`Free cancellation until ${b.at}`] : []),
              "Before its cancellation deadline the session comes back.",
            ],
            amount: null,
          },
          subject: { bookingId: b.id },
        };
      },
      run: async (confirmed, subject) => {
        assertConfirmed(confirmed, "cancel_booking", subject);
        runs.push(subject);
        return { model: { cancelled: true } };
      },
    },
  ];

  const video: AgentTool[] = flags.video
    ? [
        {
          kind: "read",
          name: "video_match_stats",
          description: "Approved video numbers of a fixture, per consented player",
          audiences: ["staff", "family"],
          input: z.object({ fixtureId: z.string().regex(/^fxt_[A-Za-z0-9_-]{4,40}$/) }).strict(),
          run: async () => {
            const split = splitByConsent(
              [
                {
                  athleteId: "ath_maya",
                  firstName: "Maya",
                  metrics: [{ metric: "sprint_distance_m", value: 1_840, confidence: 0.91 }],
                },
                {
                  athleteId: "ath_omar",
                  firstName: "Omar",
                  metrics: [{ metric: "sprint_distance_m", value: 1_620, confidence: 0.86 }],
                },
              ],
              (p) => p.athleteId,
              ALLOWED,
            );
            const model = {
              matches: [
                {
                  sportKey: "football",
                  approvedAt: "2026-11-08T10:00:00Z",
                  players: split.kept.map((p) => ({ firstName: p.firstName, metrics: p.metrics })),
                },
              ],
              playersWithoutAiConsent: split.withheld,
            };
            return { model, raw: model, records: split.kept.length };
          },
        },
      ]
    : [];

  const videoAsk: AgentTool[] = flags.videoAsk
    ? [
        {
          kind: "read",
          name: "video_match_events",
          description: "Events and stats of the match on screen (pass its handle as match)",
          audiences: ["staff"],
          input: videoAskInput,
          run: async (i, ctx) => {
            const { match, ...filters } = videoAskInput.parse(i);
            if (!ctx.handles.get(match, "fixture"))
              throw new Error("Open the match first, then ask about it");
            const f = videoAskFacts(MATCH, ALLOWED, filters);
            return { model: f.facts, raw: f.facts, records: f.records };
          },
        },
      ]
    : [];

  const guides: AgentTool[] = flags.guides
    ? [guideTool({ can: () => true, app: "console", specialTerms })]
    : [];

  return [...base, ...video, ...videoAsk, ...guides];
}
