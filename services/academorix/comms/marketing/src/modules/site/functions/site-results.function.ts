import {
  isSiteResultsFormat,
  SITE_RESULTS_LIMITS,
  siteOutcomeOf,
  siteRecordOf,
  type SiteDocumentV2,
  type SiteLiveLatest,
  type SiteLiveMatch,
  type SiteLiveResults,
  type SiteResultsSection,
} from "@academorix/domain";
import { competitions as competition } from "~encore/clients";

/*
 * Fixtures and results in `/sites/data` (decision 06-E; canvas SiteResults, EditorResults,
 * EmbedCatalogue). Competition decides what may leave (a team shown on the website, active, its
 * scores only while they show and never under 9); this file only puts it in the site's shape:
 * the academy's own label for each chosen team, public keys instead of ids (HMACs under the
 * published version's salt, the same `key` as every other live item) and wall-clock times.
 *
 * Kept apart from site-v2.ts (which calls it with its `key` and `wall`) so neither imports the
 * other.
 */

const SECTION = (s: { kind: string }): s is SiteResultsSection => s.kind === "results";

/** The results sections a visitor can see: hidden pages and hidden sections stay behind. */
export const shownResultsSections = (doc: SiteDocumentV2): SiteResultsSection[] =>
  doc.pages
    .filter((p) => !p.hidden)
    .flatMap((p) =>
      p.sections.filter(
        (s): s is SiteResultsSection => SECTION(s) && !s.hidden && Array.isArray(s.items),
      ),
    );

/** Every team any results section of `doc` chose (hidden ones too: the editor re-checks all). */
export const resultsRefsOf = (doc: SiteDocumentV2): string[] => [
  ...new Set(
    doc.pages
      .flatMap((p) => p.sections)
      .filter(SECTION)
      .flatMap((s) => (Array.isArray(s.items) ? s.items.map((c) => c.ref) : [])),
  ),
];

/**
 * The live results of `sections` (exported for tests): one entry per section, its teams in the
 * academy's order (only those competition still shows), their season and next fixtures in date
 * order. Nothing about a person: competition sends none.
 */
export async function resultsLive(
  tenantId: string,
  sections: readonly SiteResultsSection[],
  key: (ref: string) => string,
  wall: (iso: string) => string,
  /** A team the Teams page switched off the site is left out (default: every team is on). */
  onSite: (ref: string) => boolean = () => true,
): Promise<SiteLiveResults[]> {
  if (!sections.length) return [];
  const refs = [
    ...new Set(
      sections.flatMap((s) =>
        s.items
          .slice(0, SITE_RESULTS_LIMITS.teams)
          .map((c) => c.ref)
          .filter(onSite),
      ),
    ),
  ];
  const r = refs.length
    ? await competition.siteResults({ tenantId, teamRefs: refs })
    : { teams: [], fixtures: [] };
  const team = new Map(r.teams.map((t) => [t.ref, t]));
  const matchesOf = new Map<string, SiteLiveMatch[]>();
  for (const f of r.fixtures) {
    const t = team.get(f.teamRef);
    if (!t) continue;
    // Belt and braces: a hidden team's score never leaves, whatever competition sent.
    const score = t.hideScores ? null : (f.score ?? null);
    const m: SiteLiveMatch = {
      key: key(f.ref),
      team: key(f.teamRef),
      startsAt: wall(f.startsAt),
      home: f.home,
      opponent: f.opponent ?? null,
      competition: f.competition ?? null,
      round: f.round ?? null,
      venue: f.venue ?? null,
      state: f.state,
      score,
      outcome: score ? siteOutcomeOf(score) : null,
    };
    matchesOf.set(f.teamRef, [...(matchesOf.get(f.teamRef) ?? []), m]);
  }
  return sections.map((s) => {
    const chosen = s.items
      .slice(0, SITE_RESULTS_LIMITS.teams)
      .filter(
        (c, i, all) =>
          all.findIndex((x) => x.ref === c.ref) === i && team.has(c.ref) && onSite(c.ref),
      );
    return {
      sectionId: s.id,
      teams: chosen.map((c) => {
        const t = team.get(c.ref)!;
        const ms = matchesOf.get(c.ref) ?? [];
        return {
          key: key(c.ref),
          label: c.label,
          sport: t.sportKey || null,
          scoresHidden: t.hideScores,
          underNine: t.underNine,
          competition: t.competition ?? null,
          format: isSiteResultsFormat(t.format) ? t.format : null,
          record: siteRecordOf(ms, t.hideScores),
        };
      }),
      matches: chosen
        .flatMap((c) => matchesOf.get(c.ref) ?? [])
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    };
  });
}

/**
 * The latest played match of each team, for a programme card's line ("Latest: won 3 to 1 on 8
 * Nov", canvas TeamWebsiteSwitches). Competition decides what may leave: a team appears only while
 * its own Results switch is on and, with its score hidden (the team's switch, or under 9), only as
 * "played" with no score, which is no line at all here. Only the outcome, the score from our side,
 * the day and the opponent as typed; keyed by the team's ref. A failed read answers none.
 */
export async function latestResultsLive(
  tenantId: string,
  teamRefs: readonly string[],
  wall: (iso: string) => string,
): Promise<Map<string, SiteLiveLatest>> {
  const out = new Map<string, SiteLiveLatest>();
  const refs = [...new Set(teamRefs)];
  if (!refs.length) return out;
  try {
    const r = await competition.siteResults({ tenantId, teamRefs: refs });
    const open = new Set(r.teams.filter((t) => !t.hideScores && !t.underNine).map((t) => t.ref));
    for (const f of r.fixtures) {
      // Belt and braces: never a score for a team competition marked hidden.
      if (!open.has(f.teamRef) || f.state !== "played" || !f.score) continue;
      const on = wall(f.startsAt).slice(0, 10);
      const had = out.get(f.teamRef);
      if (had && had.on >= on) continue;
      out.set(f.teamRef, {
        outcome: siteOutcomeOf(f.score),
        us: f.score.us,
        them: f.score.them,
        on,
        opponent: f.opponent ?? null,
      });
    }
  } catch {
    return new Map();
  }
  return out;
}
