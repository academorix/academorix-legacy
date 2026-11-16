import {
  type SiteLiveMatch,
  type SiteLiveResults,
  type SiteLiveResultsTeam,
} from "@academorix/domain";

import { fill, type ResultsStrings } from "@/lib/words";
import { dateBlock, directionsUrl, timeText, tx } from "@/lib/v2-view";

import type { SiteCtx } from "../ctx";
import { ExtLink } from "../ext";
import { Ic } from "../icons";
import { wallNow } from "../live/model";
import { SportTag } from "../live/sport";
import { intl } from "@/lib/intl";

/*
 * The parts the results section and the results widget share (canvas SiteResults, EditorResults,
 * EmbedCatalogue): the date block, the "us v them" line, the score boxes, the state and outcome
 * chips. Everything shown is the team's public label, the opponent and competition as the
 * academy typed them, the date and the score: never a player, a note or an injury flag (the API
 * sends none). A hidden score never reaches the page; the row says why instead.
 */

type Ctx = Pick<SiteCtx, "words" | "locale" | "fallback" | "live" | "now" | "academy" | "v2">;

export const resultsWords = (ctx: Pick<SiteCtx, "words" | "locale">): ResultsStrings =>
  ctx.words.results;

/** A small count in words where the language writes it so ("four of our teams"). */
export const countWord = (ctx: Pick<SiteCtx, "words" | "locale">, n: number): string =>
  resultsWords(ctx).numbers[n] ?? String(n);

/** The live results of one section, or null (the API down, or the read failed). */
export const liveResults = (
  ctx: Pick<SiteCtx, "live">,
  sectionId: string,
): SiteLiveResults | null => ctx.live?.results?.find((r) => r.sectionId === sectionId) ?? null;

/** Today in the academy's zone (`YYYY-MM-DD`). */
export const todayOf = (ctx: Pick<SiteCtx, "live" | "now">): string =>
  wallNow(ctx.now, ctx.live?.timeZone ?? "UTC").date;

const day = (wall: string) => new Date(`${wall.slice(0, 10)}T12:00:00Z`);

/** The short weekday of a wall date ("Sat"). */
const weekday = (wall: string, locale: string) =>
  new Intl.DateTimeFormat(intl(locale), { weekday: "short", timeZone: "UTC" }).format(day(wall));

/** "Sat 21 Nov" for a meta line. */
export function shortDate(ctx: Pick<SiteCtx, "words" | "locale">, wall: string): string {
  const b = dateBlock(wall, ctx.locale);
  return `${weekday(wall, ctx.locale)} ${b.day} ${b.month}`;
}

/** "Saturday 21 November" for screen readers. */
const longDate = (ctx: Pick<SiteCtx, "words" | "locale">, wall: string) =>
  new Intl.DateTimeFormat(intl(ctx.locale), {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(day(wall));

/** The date block: weekday, day, month (drawn; the full date is read instead). */
export function DateBlock({ ctx, wall }: { ctx: Pick<SiteCtx, "words" | "locale">; wall: string }) {
  const b = dateBlock(wall, ctx.locale);
  return (
    <span className="st-date">
      <span className="sr">{longDate(ctx, wall)}</span>
      <small aria-hidden="true">{weekday(wall, ctx.locale)}</small>
      <b aria-hidden="true">{b.day}</b>
      <small aria-hidden="true">{b.month}</small>
    </span>
  );
}

/** The two sides in home-away order: the academy's name and the opponent as typed. */
export function sidesOf(ctx: Ctx, m: SiteLiveMatch): { home: string; away: string } | null {
  if (!m.opponent) return null;
  return m.home
    ? { home: ctx.academy.name, away: m.opponent }
    : { home: m.opponent, away: ctx.academy.name };
}

/** "Elite Sports Academy v Creek Juniors"; at a gala (no one opponent) the competition's name. */
export function matchLine(ctx: Ctx, m: SiteLiveMatch): string {
  const s = sidesOf(ctx, m);
  return s ? fill(resultsWords(ctx).versus, s) : m.competition || m.venue || ctx.academy.name;
}

/** "Winter league, round 6": the competition, with its round in a league. */
export function competitionLine(ctx: Ctx, m: SiteLiveMatch): string {
  const w = resultsWords(ctx);
  if (!m.competition) return "";
  return m.round ? fill(w.round, { competition: m.competition, round: m.round }) : m.competition;
}

/** "Home at Downtown Sports Park", or only "Home" when the academy typed no venue. */
export function venueLine(ctx: Ctx, m: SiteLiveMatch): string {
  const w = resultsWords(ctx);
  if (!m.venue) return m.home ? w.home1 : w.away1;
  return fill(m.home ? w.homeAt : w.awayAt, { venue: m.venue });
}

/** The meta line of a row: competition and round, then (coming fixtures) home or away. */
export function metaLine(ctx: Ctx, m: SiteLiveMatch, withVenue: boolean): string {
  return [competitionLine(ctx, m), withVenue ? venueLine(ctx, m) : ""].filter(Boolean).join(" · ");
}

/** The kick-off time of a wall time, as the visited language writes it. */
export const kickOff = (ctx: Pick<SiteCtx, "words" | "locale">, m: SiteLiveMatch) =>
  timeText(m.startsAt.slice(11, 16), ctx.locale);

/** The score boxes in home-away order; the higher number is marked (a draw marks none). */
export function ScoreBoxes({ ctx, m }: { ctx: Ctx; m: SiteLiveMatch }) {
  const s = sidesOf(ctx, m);
  if (!m.score || !s) return null;
  const [h, a] = m.home ? [m.score.us, m.score.them] : [m.score.them, m.score.us];
  return (
    <span
      aria-label={fill(resultsWords(ctx).scoreLabel, { a: s.home, x: h, b: s.away, y: a })}
      className="w9-score"
      role="img"
    >
      <b className={h > a ? "w" : undefined}>{h}</b>
      <b className={a > h ? "w" : undefined}>{a}</b>
    </span>
  );
}

const DREW = <path d="M4 12h16" />;
const LOST = <path d="M6 6l12 12M18 6L6 18" />;

/** Won, drew or lost (from our side); Played while the team's scores are hidden. */
export function OutcomeChip({
  ctx,
  m,
}: {
  ctx: Pick<SiteCtx, "words" | "locale">;
  m: SiteLiveMatch;
}) {
  const w = resultsWords(ctx);
  if (m.outcome === "won")
    return (
      <span className="st st-ok">
        <Ic name="check" size={12} />
        {w.outcome.won}
      </span>
    );
  if (m.outcome === "drew")
    return (
      <span className="st">
        <Ic size={12}>{DREW}</Ic>
        {w.outcome.drew}
      </span>
    );
  if (m.outcome === "lost")
    return (
      <span className="st">
        <Ic size={12}>{LOST}</Ic>
        {w.outcome.lost}
      </span>
    );
  return (
    <span className="st">
      <Ic name="check" size={12} />
      {w.state.played}
    </span>
  );
}

/** Next (st-new, clock) or Postponed (st-warn, warning) for a coming fixture. */
export function StateChip({
  ctx,
  m,
}: {
  ctx: Pick<SiteCtx, "words" | "locale">;
  m: SiteLiveMatch;
}) {
  const w = resultsWords(ctx);
  return m.state === "postponed" ? (
    <span className="st st-warn">
      <Ic name="warning" size={12} />
      {w.state.postponed}
    </span>
  ) : (
    <span className="st st-new">
      <Ic name="clock" size={12} />
      {w.state.next}
    </span>
  );
}

/** Why a played row has no score: an under-9 team, or the team's own switch. */
export const hiddenWhy = (
  ctx: Pick<SiteCtx, "words" | "locale">,
  team: SiteLiveResultsTeam | undefined,
  compact: boolean,
) => {
  const w = resultsWords(ctx);
  return team?.underNine && !compact ? w.hiddenUnderNine : w.hiddenTeam;
};

/** The results sheet (styles/v3/results; React puts it in the head once, however many ask). */
export function ResultsSheet() {
  return <link href="/v3/generated/results.css?v=1" precedence="default" rel="stylesheet" />;
}

/** "Directions" to the venue (a plain map search in a new tab), or nothing without a venue. */
export function Directions({ ctx, m }: { ctx: Ctx; m: SiteLiveMatch }) {
  const href = m.venue ? directionsUrl({ address: m.venue }) : null;
  if (!href || !m.venue) return null;
  const w = resultsWords(ctx);
  return (
    <ExtLink
      className="st-link"
      href={href}
      label={`${w.directions} ${fill(w.directionsTo, { place: m.venue })}`}
      v2={ctx.v2}
    >
      {w.directions}
    </ExtLink>
  );
}

/** The team's public label in the visited language. */
export const teamLabel = (ctx: Pick<SiteCtx, "locale" | "fallback">, t: SiteLiveResultsTeam) =>
  tx(t.label, ctx.locale, ctx.fallback);

/** The sport tag and the team's label above a row's match line. */
export function TeamLine({ ctx, team }: { ctx: SiteCtx; team: SiteLiveResultsTeam | undefined }) {
  if (!team) return null;
  return (
    <span className="row g8">
      {team.sport ? <SportTag ctx={ctx} sportKey={team.sport} /> : null}
      <span className="st-meta">{teamLabel(ctx, team)}</span>
    </span>
  );
}

/**
 * The season's record line: "Played 5 · won 4 · drew 1" (parts with nothing left out); while the
 * team's scores are hidden, only how many it played ("Played 4 festivals").
 */
export function recordLine(ctx: Pick<SiteCtx, "words" | "locale">, t: SiteLiveResultsTeam): string {
  const w = resultsWords(ctx);
  const r = t.record;
  if (t.scoresHidden || r.won === null) {
    const unit = t.format === "gala" ? "festival" : t.format === "tournament" ? "event" : "match";
    const key = (r.played === 1 ? unit : `${unit === "match" ? "matche" : unit}s`) as
      | "match"
      | "matches"
      | "festival"
      | "festivals"
      | "event"
      | "events";
    return fill(w.playedCount[key], { count: r.played });
  }
  return [
    fill(w.played, { count: r.played }),
    r.won ? fill(w.won, { count: r.won }) : null,
    r.drew ? fill(w.drew, { count: r.drew }) : null,
    r.lost ? fill(w.lost, { count: r.lost }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
