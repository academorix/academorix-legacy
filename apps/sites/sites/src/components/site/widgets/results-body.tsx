import {
  resultsLists,
  SITE_RESULTS_DEFAULTS,
  type PublicResultsSection,
  type SiteLiveMatch,
  type SiteLiveResults,
  type SiteLiveResultsTeam,
} from "@academorix/domain";

import { fill } from "@/src/functions/words.function";

import { Ic } from "../icons";
import {
  liveResults,
  ResultsSheet,
  resultsWords,
  shortDate,
  teamLabel,
  todayOf,
} from "../results/parts";
import { Down, type WidgetCtx } from "./common";

/*
 * `<academorix-results>` (canvas EmbedCatalogue, decision 06-E): the academy's results section as
 * a small list for a host page's sidebar. "Next fixtures" (one per team, three at most) and
 * "Recent results" (three at most): the team's label, the date and the opponent as the academy
 * typed it, and the score from our side; a hidden score says "Score hidden" and, for an under-9
 * team, the line under the list says why. Never a player. Nothing to read: the site's own line.
 */

const MAX = 3;

export function ResultsBody({ ctx, section }: { ctx: WidgetCtx; section: PublicResultsSection }) {
  const data: SiteLiveResults | null = liveResults(ctx, section.id);
  if (!data) return <Down ctx={ctx} />;
  const w = resultsWords(ctx);
  const show = section.show ?? SITE_RESULTS_DEFAULTS.show;
  const lists = resultsLists(data, {
    today: todayOf(ctx),
    weeks: section.weeks ?? SITE_RESULTS_DEFAULTS.weeks,
    team: null,
    show,
  });
  const next = lists.next.slice(0, MAX);
  const played = lists.played.slice(0, MAX);
  const byKey = new Map(data.teams.map((x) => [x.key, x]));
  const underNine = played.some((m) => byKey.get(m.team)?.underNine);
  if (!next.length && !played.length)
    return (
      <p className="st-unavail">
        <Ic name="info" size={18} />
        <span>{data.teams.length ? w.noNext : w.none}</span>
      </p>
    );
  return (
    <>
      <ResultsSheet />
      {next.length ? (
        <>
          <h2 className="st-res-h">{w.nextFixtures}</h2>
          <ul className="st-res">
            {next.map((m) => (
              <Row key={m.key} ctx={ctx} m={m} team={byKey.get(m.team)} />
            ))}
          </ul>
        </>
      ) : null}
      {played.length ? (
        <>
          <h2 className="st-res-h">{w.recentResults}</h2>
          <ul className="st-res">
            {played.map((m) => (
              <Row key={m.key} ctx={ctx} m={m} team={byKey.get(m.team)} />
            ))}
          </ul>
        </>
      ) : null}
      {underNine ? <p className="st-meta st-res-wnote">{w.widgetNote}</p> : null}
    </>
  );
}

function Row({
  ctx,
  m,
  team,
}: {
  ctx: WidgetCtx;
  m: SiteLiveMatch;
  team: SiteLiveResultsTeam | undefined;
}) {
  const w = resultsWords(ctx);
  const meta = [
    shortDate(ctx, m.startsAt),
    m.opponent ? fill(w.against, { opponent: m.opponent }, ctx.locale) : m.competition,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li>
      <span className="col g2 st-res-w">
        <b className="st-h4">{team ? teamLabel(ctx, team) : ctx.academy.name}</b>
        <span className="st-meta">{meta}</span>
      </span>
      {m.state === "next" ? (
        <span className="st st-new">
          <Ic name="clock" size={12} />
          {w.state.next}
        </span>
      ) : m.state === "postponed" ? (
        <span className="st st-warn">
          <Ic name="warning" size={12} />
          {w.state.postponed}
        </span>
      ) : m.score ? (
        <span
          aria-label={fill(w.scoreTo, { x: m.score.us, y: m.score.them }, ctx.locale)}
          className="st-score"
          dir="ltr"
          role="img"
        >
          {m.score.us} - {m.score.them}
        </span>
      ) : team?.scoresHidden ? (
        <span className="st">
          <Ic name="eye" size={12} />
          {w.scoreHidden}
        </span>
      ) : (
        <span className="st">
          <Ic name="check" size={12} />
          {w.state.played}
        </span>
      )}
    </li>
  );
}
