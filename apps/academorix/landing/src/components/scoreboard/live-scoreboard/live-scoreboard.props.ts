/**
 * The props of `LiveScoreboard` (`live-scoreboard.tsx`), the live score of `/live#token=…` (L-C1,
 * ACA-2952 u5).
 */
import type { ScoreboardLabels } from "@/src/functions/scoreboard/labels.function";

/** What `LiveScoreboard` takes. */
export interface LiveScoreboardProps {
  /** The page's words in the visitor's language. */
  labels: ScoreboardLabels;
  /** The `Intl` tag the "Updated" time is written in. */
  timeLocale: string;
}
