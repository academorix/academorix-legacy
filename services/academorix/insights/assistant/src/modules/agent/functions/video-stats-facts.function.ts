import { farthestAbroad, type ProcessedAbroad } from "./processed-in-facts.function";
import { sampleFacts } from "./sample-facts.function";

/*
 * Video match summaries (phase 5a, ADR 0041 "Language"): the model's view of a fixture's approved
 * video numbers, pure so the tests use the same rules as the `video_match_stats` tool and the
 * `video.match-summary` capability. An athlete without AI consent (C9) is counted, never named or
 * measured. A match the demo engine made carries its `sample` mark on, with the instruction to say
 * so (`sample-facts.ts`); a match processed outside Doha gives its place for the answer's
 * processing notice (`processed-in-facts.ts`), never to the model.
 */

/** video-analysis' `videoMatchStats` answer, as far as the facts read it. */
export interface VideoStatsRead {
  matches: {
    sportKey: string;
    approvedAt: string;
    athletes: {
      athleteId: string;
      firstName: string;
      metrics: { metric: string; value: number; confidence: number }[];
    }[];
    /** Made by the demo engine, not from the video (server-set). */
    sample?: boolean;
    /** Where the shown result was processed: "eu" | "us", null in Doha (server-set). */
    processedIn?: string | null;
  }[];
}

/** The facts for the model. `allowed` = athletes with AI consent. */
export function videoStatsFacts(
  s: VideoStatsRead,
  allowed: ReadonlySet<string>,
): {
  facts: Record<string, unknown>;
  records: number;
  sample: boolean;
  processedIn: ProcessedAbroad | null;
} {
  let withoutAiConsent = 0;
  let records = 0;
  const matches = s.matches.map((m) => ({
    sportKey: m.sportKey,
    approvedAt: m.approvedAt,
    ...sampleFacts(m.sample === true),
    players: m.athletes.flatMap((x) => {
      if (!allowed.has(x.athleteId)) {
        withoutAiConsent++;
        return [];
      }
      records++;
      return [
        {
          firstName: x.firstName,
          metrics: x.metrics.map((v) => ({
            metric: v.metric,
            value: v.value,
            confidence: v.confidence,
          })),
        },
      ];
    }),
  }));
  const sample = s.matches.some((m) => m.sample === true);
  return {
    facts: { ...sampleFacts(sample), matches, playersWithoutAiConsent: withoutAiConsent },
    records,
    sample,
    processedIn: farthestAbroad(s.matches.map((m) => m.processedIn)),
  };
}
