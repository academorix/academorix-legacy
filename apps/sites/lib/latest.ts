import type { SiteLiveLatest } from "@academorix/domain";

import { intl } from "./intl.ts";
import { fill } from "./words.ts";

/*
 * A team card's latest result (board TeamWebsiteSwitches, public view: "Latest: won 3 to 1 on 8 Nov").
 * The live item carries it structured (`SiteLiveItem.latest`: outcome, our score, theirs, the day);
 * the words are the catalogue's (`live.latestWon` / `latestDrew` / `latestLost`) and the date is
 * written in the visitor's language with Latin digits. Type-only domain import: the tests load it.
 */

export interface LatestWords {
  latestWon: string;
  latestDrew: string;
  latestLost: string;
}

/** The line, or "" when there is no result, the day is not a day, or the catalogue has no phrase. */
export function latestLine(
  words: Partial<LatestWords>,
  locale: string,
  latest: SiteLiveLatest | null | undefined,
): string {
  if (!latest || !/^\d{4}-\d{2}-\d{2}$/.test(latest.on)) return "";
  const phrase = { won: words.latestWon, drew: words.latestDrew, lost: words.latestLost }[
    latest.outcome
  ];
  if (!phrase) return "";
  const date = new Intl.DateTimeFormat(`${intl(locale)}-u-nu-latn`, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${latest.on}T12:00:00Z`));
  return fill(phrase, { us: latest.us, them: latest.them, date });
}
