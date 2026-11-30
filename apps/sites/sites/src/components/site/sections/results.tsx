import {
  resultsLists,
  SITE_RESULTS_DEFAULTS,
  SITE_RESULTS_LIMITS,
  siteSeasonName,
  type PublicResultsSection,
  type SiteLiveMatch,
  type SiteLiveResults,
  type SiteLiveResultsTeam,
} from "@academorix/domain";

import { fill, plural } from "@/src/functions/words.function";

import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { hrefIn, SecHead, Section, SiteNavLink, Unavailable } from "../kit";
import { SportTag } from "../live/sport";
import {
  competitionLine,
  countWord,
  DateBlock,
  Directions,
  hiddenWhy,
  kickOff,
  liveResults,
  matchLine,
  metaLine,
  OutcomeChip,
  recordLine,
  ResultsSheet,
  resultsWords,
  ScoreBoxes,
  StateChip,
  teamLabel,
  TeamLine,
  todayOf,
} from "../results/parts";

/*
 * Fixtures and results (decision 06-E, recommended option; canvas SiteResults, EditorResults).
 * Live from competition through `/sites/data` (`SiteLiveData.results`): the teams the academy
 * chose, its own label for each, the opponent as it typed it, the date and the score. Never a
 * player, a note or an injury flag; under-9 teams and teams whose scores are hidden show "Played"
 * and why, never a number (the API never sends one).
 *
 *   first on the page  the results page: crumbs, eyebrow, the page's h1, the lead, the team chips
 *                      (links with `?team=`, read on the server, no script) and the count; "Next
 *                      fixtures"; "Recent results" on the raised band (the last five, or one
 *                      team's season so far); "Our teams this season" as cards with their record;
 *                      the note about changed times.
 *   anywhere else      the compact list (EditorResults): eyebrow, the title, played matches newest
 *                      first then the coming ones, five rows at most.
 *
 * `show` limits both to played matches, coming fixtures or both. The API down: the section's
 * "not available" line, never a 500.
 */

export function ResultsSection({
  s,
  ctx,
  first,
}: {
  s: PublicResultsSection;
  ctx: SiteCtx;
  first: boolean;
}) {
  const data = liveResults(ctx, s.id);
  return (
    <>
      <ResultsSheet />
      {first ? (
        <ResultsPage ctx={ctx} data={data} s={s} />
      ) : (
        <ResultsCompact ctx={ctx} data={data} s={s} />
      )}
    </>
  );
}

const show = (s: PublicResultsSection) => s.show ?? SITE_RESULTS_DEFAULTS.show;
const weeks = (s: PublicResultsSection) => s.weeks ?? SITE_RESULTS_DEFAULTS.weeks;
const safeId = (id: string) => id.replace(/[^a-z0-9_-]/gi, "");

/** The page's address with `?team=` set (or cleared), in the visited language. */
function teamHref(ctx: SiteCtx, key: string | null, anchor?: string): string {
  const base = hrefIn(ctx, ctx.page.path);
  return `${base}${key ? `?team=${encodeURIComponent(key)}` : ""}${anchor ? `#${anchor}` : ""}`;
}

function ResultsPage({
  s,
  ctx,
  data,
}: {
  s: PublicResultsSection;
  ctx: SiteCtx;
  data: SiteLiveResults | null;
}) {
  const w = resultsWords(ctx);
  const id = safeId(s.id);
  const teams = data?.teams ?? [];
  const asked = ctx.query?.team;
  const team = teams.find((x) => x.key === asked) ?? null;
  const intro =
    t(ctx, s.intro) ||
    (teams.length === 1
      ? w.leadOne
      : fill(w.lead, { count: countWord(ctx, teams.length) }, ctx.locale));
  const head = (
    <div className="st-sec-h st-res-top">
      {ctx.page.path !== "/" ? (
        <nav aria-label={w.breadcrumb} className="st-crumbs">
          <SiteNavLink ctx={ctx} href={hrefIn(ctx, "/")}>
            {w.home}
          </SiteNavLink>
          <Ic name="chevronEnd" size={14} />
          <span aria-current="page">{t(ctx, ctx.page.title) || t(ctx, s.title) || w.title}</span>
        </nav>
      ) : null}
      <span className="st-eyebrow">{w.eyebrow}</span>
      <h1 className="st-h1 st-res-h1" id={`${id}-h`}>
        {t(ctx, s.title) || w.title}
      </h1>
      {data ? <p className="st-lead st-muted">{intro}</p> : null}
    </div>
  );
  if (!data || !teams.length)
    return (
      <Section className="st-tight" ctx={ctx} s={s}>
        {head}
        {data ? <p className="st-unavail st-res-gap">{w.none}</p> : <Unavailable ctx={ctx} />}
      </Section>
    );
  const today = todayOf(ctx);
  const mode = show(s);
  const lists = resultsLists(data, {
    today,
    weeks: weeks(s),
    team: team?.key ?? null,
    show: mode,
  });
  const played = team ? lists.played : lists.played.slice(0, SITE_RESULTS_LIMITS.recent);
  const byKey = new Map(teams.map((x) => [x.key, x]));
  return (
    <>
      <Section className="st-tight" ctx={ctx} s={s}>
        {head}
        {teams.length > 1 ? (
          <div className="st-filterbar st-res-gap">
            <div aria-label={w.team} className="st-filters" role="group">
              <span className="st-filters-l st-res-fl">{w.team}</span>
              <SiteNavLink
                ctx={ctx}
                aria-current={team ? undefined : "true"}
                className={team ? "chip" : "chip on"}
                data-selected={team ? undefined : "true"}
                href={teamHref(ctx, null)}
              >
                {team ? null : <Ic name="check" size={14} />}
                {w.allTeams}
              </SiteNavLink>
              {teams.map((x) => (
                <SiteNavLink
                  ctx={ctx}
                  key={x.key}
                  aria-current={team?.key === x.key ? "true" : undefined}
                  className={team?.key === x.key ? "chip on" : "chip"}
                  data-selected={team?.key === x.key ? "true" : undefined}
                  href={teamHref(ctx, x.key)}
                >
                  {team?.key === x.key ? <Ic name="check" size={14} /> : null}
                  {teamLabel(ctx, x)}
                </SiteNavLink>
              ))}
              <span className="st-count st-res-count">
                {plural(ctx.locale, w.teams, teams.length)}
              </span>
            </div>
          </div>
        ) : null}
      </Section>
      {mode !== "played" ? (
        <section aria-labelledby={`${id}-fx-h`} className="st-sec st-tight st-res-next">
          <div className="st-wrap">
            <div className="st-sec-h">
              <h2 className="st-h2" id={`${id}-fx-h`}>
                {w.nextFixtures}
              </h2>
            </div>
            {lists.next.length ? (
              <ul className="w9-list">
                {lists.next.map((m) => (
                  <NextRow key={m.key} ctx={ctx} m={m} team={byKey.get(m.team)} />
                ))}
              </ul>
            ) : (
              <p className="st-unavail">{w.noNext}</p>
            )}
          </div>
        </section>
      ) : null}
      {mode !== "next" ? (
        <section aria-labelledby={`${id}-rs-h`} className="st-sec st-sec-alt" id={`${id}-results`}>
          <div className="st-wrap">
            <div className="st-sec-h">
              <h2 className="st-h2" id={`${id}-rs-h`}>
                {team ? w.seasonSoFar : w.recentResults}
              </h2>
              {team ? null : (
                <p className="st-lead st-muted">
                  {fill(
                    w.recentLead,
                    { count: countWord(ctx, SITE_RESULTS_LIMITS.recent) },
                    ctx.locale,
                  )}
                </p>
              )}
            </div>
            {played.length ? (
              <ul className="w9-list">
                {played.map((m) => (
                  <PlayedRow key={m.key} ctx={ctx} m={m} team={byKey.get(m.team)} />
                ))}
              </ul>
            ) : (
              <p className="st-unavail">{plural(ctx.locale, w.noRecent, weeks(s))}</p>
            )}
          </div>
        </section>
      ) : null}
      <section aria-labelledby={`${id}-tm-h`} className="st-sec">
        <div className="st-wrap">
          <div className="st-sec-h">
            <span className="st-eyebrow">
              {fill(w.season, { season: siteSeasonName(today) }, ctx.locale)}
            </span>
            <h2 className="st-h2" id={`${id}-tm-h`}>
              {w.ourTeams}
            </h2>
          </div>
          <div className="st-grid st-c4">
            {teams.map((x) => (
              <TeamCard key={x.key} ctx={ctx} id={id} team={x} />
            ))}
          </div>
          <p className="st-meta st-res-note">{w.note}</p>
        </div>
      </section>
    </>
  );
}

/** A coming fixture: date, team, match, competition and venue; Next and the time; Directions. */
function NextRow({
  ctx,
  m,
  team,
}: {
  ctx: SiteCtx;
  m: SiteLiveMatch;
  team: SiteLiveResultsTeam | undefined;
}) {
  return (
    <li className="w9-fx">
      <DateBlock ctx={ctx} wall={m.startsAt} />
      <div className="vs">
        <TeamLine ctx={ctx} team={team} />
        <b>{matchLine(ctx, m)}</b>
        <span className="st-meta">{metaLine(ctx, m, true)}</span>
      </div>
      <span className="row g8 st-small">
        <StateChip ctx={ctx} m={m} />
        <span className="st-tnum">{kickOff(ctx, m)}</span>
      </span>
      <span className="w9-end">
        <Directions ctx={ctx} m={m} />
      </span>
    </li>
  );
}

/** A played match: date, team, match, competition; the score (or why not); the outcome. */
function PlayedRow({
  ctx,
  m,
  team,
}: {
  ctx: SiteCtx;
  m: SiteLiveMatch;
  team: SiteLiveResultsTeam | undefined;
}) {
  return (
    <li className="w9-fx w9-played">
      <DateBlock ctx={ctx} wall={m.startsAt} />
      <div className="vs">
        <TeamLine ctx={ctx} team={team} />
        <b>{matchLine(ctx, m)}</b>
        {competitionLine(ctx, m) ? (
          <span className="st-meta">{competitionLine(ctx, m)}</span>
        ) : null}
      </div>
      {m.score && m.opponent ? (
        <ScoreBoxes ctx={ctx} m={m} />
      ) : (
        <span className="st-small st-muted">
          {team?.scoresHidden ? hiddenWhy(ctx, team, false) : null}
        </span>
      )}
      <span className="w9-end">
        <OutcomeChip ctx={ctx} m={m} />
      </span>
    </li>
  );
}

/** A team this season: its sport, "Scores hidden" when so, its label, competition and record. */
function TeamCard({ ctx, team, id }: { ctx: SiteCtx; team: SiteLiveResultsTeam; id: string }) {
  const w = resultsWords(ctx);
  return (
    <article className="st-card">
      <div className="st-card-top">
        {team.sport ? <SportTag ctx={ctx} sportKey={team.sport} /> : null}
        {team.scoresHidden ? (
          <span className="st">
            <Ic name="eye" size={14} />
            {w.scoresHidden}
          </span>
        ) : null}
      </div>
      <h3 className="st-h3">{teamLabel(ctx, team)}</h3>
      <ul className="st-facts">
        {team.competition ? (
          <li>
            <Ic name="trophy" size={16} />
            {team.competition}
          </li>
        ) : null}
        <li>
          <Ic name="calendar" size={16} />
          {recordLine(ctx, team)}
        </li>
      </ul>
      <SiteNavLink ctx={ctx} className="st-link" href={teamHref(ctx, team.key, `${id}-results`)}>
        {w.seasonSoFar}
        <span className="sr">: {teamLabel(ctx, team)}</span>
        <Ic name="arrow" size={16} />
      </SiteNavLink>
    </article>
  );
}

/** The compact list (a results section that is not the page's first): five rows at most. */
function ResultsCompact({
  s,
  ctx,
  data,
}: {
  s: PublicResultsSection;
  ctx: SiteCtx;
  data: SiteLiveResults | null;
}) {
  const w = resultsWords(ctx);
  const title = t(ctx, s.title) || w.title;
  const head = <SecHead ctx={ctx} eyebrow={w.compactEyebrow} intro={s.intro} title={title} />;
  if (!data)
    return (
      <Section ctx={ctx} s={s}>
        {head}
        <Unavailable ctx={ctx} />
      </Section>
    );
  const lists = resultsLists(data, {
    today: todayOf(ctx),
    weeks: weeks(s),
    team: null,
    show: show(s),
  });
  const max = SITE_RESULTS_LIMITS.compact;
  const nextRoom = Math.min(lists.next.length, show(s) === "next" ? max : 2);
  const played = lists.played.slice(0, max - nextRoom);
  const next = lists.next.slice(0, max - played.length);
  const byKey = new Map(data.teams.map((x) => [x.key, x]));
  return (
    <Section ctx={ctx} s={s}>
      {head}
      {played.length || next.length ? (
        <ul className="w9-list">
          {[...played, ...next].map((m) => {
            const team = byKey.get(m.team);
            return (
              <li key={m.key} className="w4-fx">
                <DateBlock ctx={ctx} wall={m.startsAt} />
                <div className="vs">
                  {team ? <span className="st-meta">{teamLabel(ctx, team)}</span> : null}
                  <b className="st-small">{matchLine(ctx, m)}</b>
                  {competitionLine(ctx, m) ? (
                    <span className="st-meta">{competitionLine(ctx, m)}</span>
                  ) : null}
                </div>
                {m.state !== "played" ? (
                  <span className="st-small st-muted">
                    {fill(w.kickOff, { time: kickOff(ctx, m) }, ctx.locale)}
                  </span>
                ) : m.score && m.opponent ? (
                  <ScoreBoxes ctx={ctx} m={m} />
                ) : (
                  <span className="st-small st-muted">{hiddenWhy(ctx, team, true)}</span>
                )}
                <span className="w9-end">
                  {m.state === "played" ? (
                    <OutcomeChip ctx={ctx} m={m} />
                  ) : (
                    <StateChip ctx={ctx} m={m} />
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="st-unavail">
          {!data.teams.length
            ? w.none
            : show(s) === "played"
              ? plural(ctx.locale, w.noRecent, weeks(s))
              : w.noNext}
        </p>
      )}
    </Section>
  );
}
