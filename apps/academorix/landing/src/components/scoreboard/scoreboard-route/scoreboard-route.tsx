/**
 * `/live#token=…`: the public page behind a live score link from the app (L-C1, ACA-1452; the
 * family scoreboard of the competitions board `MatchDayFamilies`, with no name at all). It shows
 * the server's view and nothing else: our team's name, the other club's only when the coach
 * chose it, the score, the phase and minute, and the goals by side and minute. Never a child's
 * name, a shirt number, a card, a substitution, an injury or a note: the server's view carries
 * none. A team under 9 shows no score.
 *
 * ACA-2952 u5: the token rides the FRAGMENT, which no server, log, `Referer` or link preview sees.
 * The score is read in the browser (`LiveScoreboard`: the fragment, then `POST /api/live` with the
 * token in the body). An older `/live/<token>` link gets ONE redirect to the fragment form (the
 * route's headers make it no-store, no-referrer, noindex; next.config.mjs). The metadata is generic:
 * it never resolves a token, and no canonical or `og:url` names one.
 *
 * The page is `noindex`, loads no analytics (a private path) and refreshes itself while the match
 * is on. When the link has expired or was stopped it says so, with the same calls to action as a
 * share page.
 */
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { More } from "@/src/components/land/kit/base";
import { Actions, Cta } from "@/src/components/land/kit/cta";
import { PlainShell } from "@/src/components/land/shell/plain-shell";
import {
  copyLocale,
  DEFAULT_LOCALE,
  intlTag,
  isLocale,
  localePath,
  type Locale,
} from "@/src/functions/i18n/locale.function";
import { defineShareMeta } from "@/src/functions/marketing/share-meta.function";
import { SCOREBOARD_LABELS } from "@/src/functions/scoreboard/labels.function";

import { LiveScoreboard } from "../live-scoreboard";
import type { ScoreboardRouteParams } from "./scoreboard-route.props";

export function scoreboardRoute(fallback: Locale = DEFAULT_LOCALE) {
  const localeOf = (raw: string | undefined): Locale => (raw && isLocale(raw) ? raw : fallback);
  return {
    async generateMetadata({ params }: ScoreboardRouteParams): Promise<Metadata> {
      const locale = localeOf((await params).locale);
      const labels = SCOREBOARD_LABELS[copyLocale(locale)];
      // Generic: the token is never read here, so no title, canonical or og:url can carry it.
      return {
        title: labels.eyebrow,
        referrer: "no-referrer",
        ...defineShareMeta({
          path: "/live",
          locale,
          title: labels.eyebrow,
          description: labels.unavailableEyebrow,
          noIndex: true,
        }),
      };
    },

    async Page({ params }: ScoreboardRouteParams) {
      const { token, locale: raw } = await params;
      const locale = localeOf(raw);
      // ACA-2952 u5: an older link's token in the path: ONE redirect to the fragment form. Nothing
      // logs it, and the redirect is no-store and no-referrer (next.config.mjs headers()).
      if (token)
        redirect(`${localePath("/live", locale)}#${new URLSearchParams({ token }).toString()}`);
      const labels = SCOREBOARD_LABELS[copyLocale(locale)];
      const home = localePath("/", locale);
      return (
        <section aria-labelledby="live-title" className="ld-hero ld-flow">
          <PlainShell bare />
          <div className="ld-narrow flex flex-col gap-10">
            <LiveScoreboard labels={labels} timeLocale={intlTag(locale)} />
            <div className="flex flex-col items-start gap-4">
              <Actions>
                <Cta href={home} size="lg" track="live-learn-more" variant="secondary">
                  {labels.learnMore}
                </Cta>
              </Actions>
              <More href={home} track="live-shared-with">
                {labels.unavailableEyebrow}
              </More>
            </div>
          </div>
        </section>
      );
    },
  };
}
