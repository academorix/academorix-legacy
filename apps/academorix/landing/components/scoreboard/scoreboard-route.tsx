/**
 * `/live/<token>`: the public page behind a live score link from the app (L-C1, ACA-1452; the
 * family scoreboard of the competitions board `MatchDayFamilies`, with no name at all). It shows
 * the server's view and nothing else: our team's name, the other club's only when the coach
 * chose it, the score, the phase and minute, and the goals by side and minute. Never a child's
 * name, a shirt number, a card, a substitution, an injury or a note: the server's view carries
 * none. A team under 9 shows no score.
 *
 * The page is `noindex` and refreshes itself while the match is on. When the link has expired or
 * was stopped it says so, with the same calls to action as a share page.
 */
import type { PublicScoreboard } from "@academorix/api";
import type { Metadata } from "next";

import { Bars, Eyebrow, More, Title } from "@/src/components/land/kit/base";
import { Actions, Cta } from "@/src/components/land/kit/cta";
import { PlainShell } from "@/src/components/land/shell/plain-shell";
import { BrandIllustration } from "@/src/components/site/spot-illustration";
import { LiveRefresh } from "@/src/functions/scoreboard/live-refresh";
import {
  copyLocale,
  DEFAULT_LOCALE,
  intlTag,
  isLocale,
  localePath,
  type Locale,
} from "@/src/functions/i18n/locale.function";
import { fill } from "@/src/constants/marketing/copy.constant";
import { defineShareMeta } from "@/src/functions/marketing/share-meta.function";
import { SCOREBOARD_LABELS, type ScoreboardLabels } from "@/src/functions/scoreboard/labels";
import { resolveScoreboard } from "@/src/functions/scoreboard/resolve";

type Params = { params: Promise<{ locale?: string; token: string }> };

const PHASES = ["not_started", "live", "break", "full_time"] as const;
type Phase = (typeof PHASES)[number];
const phaseOf = (raw: string): Phase => PHASES.find((p) => p === raw) ?? "not_started";

function teamLine(v: PublicScoreboard, labels: ScoreboardLabels): string {
  return v.opponent ? fill(labels.versus, { team: v.teamName, opponent: v.opponent }) : v.teamName;
}

export function scoreboardRoute(fallback: Locale = DEFAULT_LOCALE) {
  const localeOf = (raw: string | undefined): Locale => (raw && isLocale(raw) ? raw : fallback);
  return {
    async generateMetadata({ params }: Params): Promise<Metadata> {
      const { token, locale: raw } = await params;
      const locale = localeOf(raw);
      const labels = SCOREBOARD_LABELS[copyLocale(locale)];
      const v = await resolveScoreboard(token);
      const title = v ? teamLine(v, labels) : labels.unavailableTitle;
      const description = v
        ? fill(labels.description, { team: v.teamName })
        : labels.unavailableBody;
      return {
        title,
        ...defineShareMeta({ path: `/live/${token}`, locale, title, description, noIndex: true }),
      };
    },

    async Page({ params }: Params) {
      const { token, locale: raw } = await params;
      const locale = localeOf(raw);
      const labels = SCOREBOARD_LABELS[copyLocale(locale)];
      const v = await resolveScoreboard(token);
      const home = localePath("/", locale);
      const phase = v ? phaseOf(v.phase) : "not_started";
      const now = new Date().toLocaleTimeString(intlTag(locale), {
        hour: "2-digit",
        minute: "2-digit",
      });
      return (
        <section aria-labelledby="live-title" className="ld-hero ld-flow">
          <PlainShell bare />
          <LiveRefresh active={!!v && phase !== "full_time"} />
          <div className="ld-narrow flex flex-col gap-10">
            <article className="ld-share-card dark">
              <span aria-hidden className="brand-pattern-slash-field ld-share-field" />
              <Bars className="absolute end-6 top-8 max-sm:hidden" size="sm" />
              <Eyebrow>
                {v ? `${labels.eyebrow} · ${labels.phase[phase]}` : labels.unavailableEyebrow}
              </Eyebrow>
              <Title as="h1" className="ld-flow-t" id="live-title" size="display">
                {v ? teamLine(v, labels) : labels.unavailableTitle}
              </Title>
              {v ? (
                <div className="flex flex-col gap-4">
                  {v.scoresHidden || v.ours === null || v.theirs === null ? (
                    <p className="ld-lead text-muted">{labels.scoresHidden}</p>
                  ) : (
                    <p
                      className="ld-h2 tabular-nums"
                      aria-label={fill(labels.scoreA11y, {
                        ours: String(v.ours),
                        theirs: String(v.theirs),
                      })}
                    >
                      <bdi>{`${v.ours} – ${v.theirs}`}</bdi>
                      {phase === "live" ? (
                        <span className="ld-lead ms-4 text-muted">
                          {fill(labels.minute, { minute: String(v.minute) })}
                        </span>
                      ) : null}
                    </p>
                  )}
                  {!v.scoresHidden ? (
                    <div className="flex flex-col gap-2">
                      <h2 className="ld-h3">{labels.goals}</h2>
                      {v.goals.length === 0 ? (
                        <p className="ld-fine">{labels.noGoals}</p>
                      ) : (
                        <ul className="flex flex-col gap-1">
                          {v.goals.map((g, i) => (
                            <li key={`${g.period}-${g.minute}-${i}`} className="flex gap-3">
                              <span className="w-12 tabular-nums text-muted">
                                {fill(labels.minute, { minute: String(g.minute) })}
                              </span>
                              <span>{g.side === "ours" ? labels.goalOurs : labels.goalTheirs}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : null}
                  <p className="ld-fine" aria-live="polite">
                    {fill(labels.updated, { time: now })}
                  </p>
                </div>
              ) : (
                <>
                  <p className="ld-lead text-muted">{labels.unavailableBody}</p>
                  <BrandIllustration className="w-40 max-w-full" name="error" />
                </>
              )}
            </article>

            {v ? <p className="ld-fine -mt-6">{labels.privacyNote}</p> : null}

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
