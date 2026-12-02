import {
  scoresHiddenByAge,
  siteSeasonStart,
  SITE_RESULTS_LIMITS,
  underScoreAge,
  type FixtureResult,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { resolvePermissions } from "@academorix/iam";
import { api, type Header } from "encore.dev/api";
import { IntKeyspace, expireInHours } from "encore.dev/storage/cache";
import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { can, toIamGrants, tenantCaller } from "#lib/authz";
import { cluster } from "#lib/cache-cluster";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { hit, type RateLimitKey } from "#lib/rate-limit";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  CompetitionRow,
  CompTeamRow,
  EntryRow,
  FixtureRow,
  type CompTeam,
  type Competition,
} from "../../../database/entities/entities";
import { context, type Caller, type Em } from "../functions/model.function";
import { getOrm } from "../../../database/orm";
import { teamSiteChanged } from "../../../infra/topics";

/*
 * Fixtures and results on the academy website (decision 06-E, recommended option; canvas
 * SiteResults, EditorResults, EmbedCatalogue). Competition owns the facts and each team's two
 * website switches (table `comp_team_site`, migration 5):
 *
 *   GET  /competition/site/teams              the Results section's team list (editor)
 *   GET  /competition/teams/:teamId/site      one team's switches (the team's page)
 *   PUT  /competition/teams/:teamId/site      change them (rate-limited, audited with ids only)
 *   POST /internal/competition/site-results   marketing's `/sites/data` read (no caller; tenant
 *                                             named by marketing from the site's host)
 *
 * What leaves for the public: the team's age group and sport, its competition's name, and per
 * fixture the date, home or away, the opponent exactly as the academy typed it (the entry's
 * name), the round, the venue, the state and, only while the team's scores show, the score from
 * our side. Never a player, a scorer, a lineup, a note or an injury flag: this file reads no
 * table that holds one. Teams under 9 never send a score (`underScoreAge`), whatever the switch.
 */

// --- storage ----------------------------------------------------------------------------------

interface SiteRow {
  team_id: string;
  show_results: boolean;
  hide_scores: boolean;
  updated_at: Date | string;
}

const tenantUuid = (tenantId: string) => fromPublicId("tenant", tenantId);

/** A well-formed team id (a document may still hold one that was never a team: skipped, never an error). */
function isTeamId(ref: unknown): ref is string {
  if (typeof ref !== "string" || !/^tea_[A-Za-z0-9]{6,40}$/.test(ref)) return false;
  try {
    fromPublicId("team", ref);
    return true;
  } catch {
    return false;
  }
}

/** The switches of `teamIds` (uuid → row); a team with no row has the defaults. */
async function readSwitches(
  em: Em,
  tenantId: string,
  teamIds: readonly string[],
): Promise<Map<string, SiteRow>> {
  if (!teamIds.length) return new Map();
  const uuids = teamIds.map((id) => fromPublicId("team", id));
  const rows = await em.execute<SiteRow[]>(
    `SELECT team_id::text AS team_id, show_results, hide_scores, updated_at
       FROM comp_team_site WHERE tenant_id = ?::uuid AND team_id = ANY(?::uuid[])`,
    [tenantUuid(tenantId), `{${uuids.join(",")}}`],
  );
  return new Map(rows.map((r) => [r.team_id, r]));
}

const switchesOf = (rows: Map<string, SiteRow>, teamId: string) => {
  const r = rows.get(fromPublicId("team", teamId));
  return {
    showResults: r?.show_results ?? true,
    hideScores: r?.hide_scores ?? false,
    // A stored "show scores" choice: only an academy member's save writes a row.
    shownByHand: r !== undefined && !r.hide_scores,
  };
};

/**
 * The website's two score switches per team, for the other public surfaces (the live scoreboard
 * link, the reception screen), so every public count follows one rule (`scoreboardAllowed`, which
 * is `siteScoresHidden`): a team with no row has the defaults, and no "show scores" choice.
 */
export async function scoreSwitches(
  em: Em,
  tenantId: string,
  teamIds: readonly string[],
): Promise<(teamId: string) => { hideScores: boolean; shownByHand: boolean }> {
  const rows = await readSwitches(em, tenantId, [...new Set(teamIds)]);
  return (teamId) => {
    const sw = switchesOf(rows, teamId);
    return { hideScores: sw.hideScores, shownByHand: sw.shownByHand };
  };
}

/**
 * Whether a team's scores stay hidden, and whether that is the under-9 rule (locked: the switch
 * cannot undo it). An unreadable age group hides scores until the academy shows them by hand.
 */
function scoresOf(ageGroup: string, sw: ReturnType<typeof switchesOf>) {
  const underNine = underScoreAge(ageGroup);
  return { underNine, hidden: sw.hideScores || scoresHiddenByAge(ageGroup, sw.shownByHand) };
}

// --- limits -------------------------------------------------------------------------------------

/** Per-member limit on website switch changes (platform/service-kit/rate-limit.ts). */
export const siteLimits = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "competition/site-limit/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});

export const SITE_WRITE_LIMIT = { bucket: "team-site-write", max: 120, windowMs: 600_000 };

// --- who may ----------------------------------------------------------------------------------

const teamObject = (t: CompTeam) => ({
  type: "team",
  id: t.id as string,
  scopePath: t.scopePath as string,
  ownerIds: [t.id as string],
});

/** Website editors, competition managers and those who enter a team's results may read. */
function mayRead(a: Caller): boolean {
  const p = resolvePermissions(toIamGrants(a), null);
  return (
    p.mayHave("site.content.edit") ||
    p.mayHave("competitions.manage") ||
    p.mayHave("competitions.results.enter")
  );
}

/**
 * A team's switches change for its competition managers and the academy's website editors: either
 * permission held unconditionally over the team's node (`can` at the team's path). No built-in
 * role holds either one on a condition and a custom role carries no conditions (ADR 0032 §4), so
 * for every role this is the answer the relation check gave; a grant limited by a condition
 * (`own-teams`) does not change what the public website shows (ACA-2451).
 */
const mayChange = (a: Caller, t: CompTeam) => {
  const at = teamObject(t).scopePath;
  return can(a, "competitions.manage", at) || can(a, "site.content.edit", at);
};

// --- the team's season ------------------------------------------------------------------------

const DAY = 86_400_000;

/** Our side's score of a result, sets counted as won sets (null for a gala or no result). */
export function ourScore(
  r: FixtureResult | null | undefined,
  home: boolean,
): { us: number; them: number } | null {
  if (!r) return null;
  const [h, a] =
    r.kind === "sets"
      ? [r.sets.filter((s) => s.home > s.away).length, r.sets.filter((s) => s.away > s.home).length]
      : [r.home, r.away];
  return home ? { us: h, them: a } : { us: a, them: h };
}

export type SiteFixtureState = "next" | "played" | "postponed";

/** A fixture of a shown team as the website may know it (scores only while they show). */
export interface SiteFixtureRow {
  ref: string;
  teamRef: string;
  startsAt: string;
  home: boolean;
  opponent: string | null;
  competition: string;
  round: number | null;
  venue: string | null;
  state: SiteFixtureState;
  score: { us: number; them: number } | null;
}

export interface SiteTeamRow {
  ref: string;
  sportKey: string;
  ageGroup: string;
  hideScores: boolean;
  underNine: boolean;
  competition: string | null;
  format: string | null;
}

interface Season {
  teams: { team: CompTeam; current: Competition | null; fixtures: SiteFixtureRow[] }[];
}

/**
 * The season so far and the fixtures still to come for `teams` (pure over what it reads): from
 * 1 August of the season `now` falls in to `aheadDays` ahead; byes, cancelled fixtures and past
 * fixtures without a result are left out; scores only for `withScores` teams.
 */
async function seasonOf(
  em: Em,
  teams: CompTeam[],
  now: Date,
  withScores: (teamId: string) => boolean,
): Promise<Season> {
  if (!teams.length) return { teams: [] };
  const ids = teams.map((t) => t.id as string);
  const from = new Date(`${siteSeasonStart(now.toISOString().slice(0, 10))}T00:00:00Z`);
  const to = new Date(now.getTime() + SITE_RESULTS_LIMITS.aheadDays * DAY);
  const fixtures = await em.find(
    FixtureRow,
    {
      teamId: { $in: ids as never[] },
      startsAt: { $gte: from, $lte: to },
      status: { $ne: "cancelled" },
    },
    { orderBy: { startsAt: "asc" } },
  );
  const compIds = [...new Set(fixtures.map((f) => f.competitionId as string))];
  const [comps, entries] = compIds.length
    ? await Promise.all([
        em.find(CompetitionRow, { id: { $in: compIds as never[] } }),
        em.find(EntryRow, { competitionId: { $in: compIds as never[] } }),
      ])
    : [[], []];
  const comp = new Map(comps.map((c) => [c.id as string, c]));
  const entry = new Map(entries.map((e) => [e.id as string, e]));
  return {
    teams: teams.map((team) => {
      const rows: SiteFixtureRow[] = [];
      for (const f of fixtures) {
        if (f.teamId !== team.id) continue;
        const c = comp.get(f.competitionId as string);
        if (!c || c.status === "archived" || c.status === "draft") continue;
        const gala = c.format === "gala";
        // A cup bye: no opponent and never played.
        if (!f.awayEntryId && !gala) continue;
        const homeEntry = entry.get(f.homeEntryId as string);
        const home = gala || homeEntry?.teamId === team.id;
        const other = gala ? null : entry.get((home ? f.awayEntryId : f.homeEntryId) as string);
        const past = f.startsAt.getTime() < now.getTime();
        const state: SiteFixtureState | null =
          f.status === "postponed"
            ? "postponed"
            : f.status === "completed"
              ? "played"
              : past
                ? null
                : "next";
        if (!state) continue;
        rows.push({
          ref: f.id as string,
          teamRef: team.id as string,
          startsAt: f.startsAt.toISOString(),
          home,
          opponent: other?.name?.trim() || null,
          competition: c.name,
          round: c.format === "league" ? f.round : null,
          venue: f.venue?.trim() || c.venue?.trim() || null,
          state,
          score:
            state === "played" && !gala && withScores(team.id as string)
              ? ourScore(f.result ?? null, home)
              : null,
        });
      }
      // The season's played matches, newest kept within the cap; every coming one.
      const played = rows.filter((r) => r.state === "played");
      const drop = new Set(
        played.slice(0, Math.max(0, played.length - SITE_RESULTS_LIMITS.perTeam)).map((r) => r.ref),
      );
      const kept = rows.filter((r) => !drop.has(r.ref));
      const latest = [...kept].reverse().find((r) => r.state !== "next") ?? kept[0];
      const current = latest ? (comp.get(latestComp(fixtures, latest.ref)) ?? null) : null;
      return { team, current, fixtures: kept };
    }),
  };
}

const latestComp = (fixtures: { id: unknown; competitionId: unknown }[], ref: string) =>
  (fixtures.find((f) => f.id === ref)?.competitionId as string) ?? "";

// --- wire ---------------------------------------------------------------------------------------

export interface TeamSiteWire {
  teamId: string;
  name: string;
  sportKey: string;
  ageGroup: string;
  showResults: boolean;
  /** The team's own switch (always true for an under-9 team, which cannot turn it off). */
  hideScores: boolean;
  underNine: boolean;
  /** The competition the team plays in now, as the academy typed it, or null. */
  competition: string | null;
  /** That competition's format (league, cup, gala, tournament), or null. */
  format: string | null;
  /** Fixtures this season, played and to come (cancelled ones and byes left out). */
  matches: number;
  /** The caller may change the switches. */
  editable: boolean;
  updatedAt: string | null;
  /**
   * The coach who enters the score after each match (canvas EditorResults "On the team's page"):
   * the team's head coach, else its first coach with an account; the console draws their approved
   * official photo from `userId`. Null when the team has none. Console only, never public.
   */
  coach: { userId: string; name: string } | null;
}

/** The wires with each team's coach (tenancy; none on any doubt: the row then shows no coach). */
async function withCoaches(tenantId: string, wires: TeamSiteWire[]): Promise<TeamSiteWire[]> {
  if (!wires.length) return wires;
  try {
    const { coaches } = await tenancy.teamCoaches({
      tenantId,
      teamRefs: wires.map((w) => w.teamId),
    });
    const by = new Map(coaches.map((c) => [c.teamRef, { userId: c.userId, name: c.name }]));
    return wires.map((w) => ({ ...w, coach: by.get(w.teamId) ?? null }));
  } catch (e) {
    warn("site results: team coaches unreadable", { code: (e as { code?: string }).code ?? "" });
    return wires;
  }
}

function wireOf(
  a: Caller,
  t: CompTeam,
  rows: Map<string, SiteRow>,
  season: Season["teams"][number] | undefined,
): TeamSiteWire {
  const sw = switchesOf(rows, t.id as string);
  const { underNine: u9, hidden } = scoresOf(t.ageGroup, sw);
  // A raw read: the driver hands the timestamp back as text or a Date.
  const at = rows.get(fromPublicId("team", t.id as string))?.updated_at;
  return {
    teamId: t.id as string,
    name: t.name,
    sportKey: t.sportKey,
    ageGroup: t.ageGroup,
    showResults: sw.showResults,
    hideScores: hidden,
    underNine: u9,
    competition: season?.current?.name ?? null,
    format: season?.current?.format ?? null,
    matches: season?.fixtures.length ?? 0,
    editable: mayChange(a, t),
    updatedAt: at ? new Date(at).toISOString() : null,
    coach: null,
  };
}

async function visibleTeam(em: Em, a: Caller, teamId: string): Promise<CompTeam> {
  if (!isTeamId(teamId))
    throw coded.notFound("competition_that_team_is_not_active", "team not found");
  const ctx = await context(em, a);
  const t = ctx.teamRows.get(teamId);
  if (!t || t.status !== "active" || (ctx.teams !== "all" && !ctx.teams.has(teamId)))
    throw coded.notFound("competition_that_team_is_not_active", "team not found");
  return t;
}

// --- endpoints --------------------------------------------------------------------------------

/** `GET /competition/site/teams` — the active teams the caller sees, with their switches. */
export const siteResultTeams = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/competition/site/teams" },
  async (): Promise<{ teams: TeamSiteWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!mayRead(a))
        throw coded.permissionDenied(
          "competition_permission_denied",
          "Only website editors and competition staff see this",
        );
      const out = await withTenant(await getOrm(), a, async (em) => {
        const ctx = await context(em, a);
        const teams = [...ctx.teamRows.values()]
          .filter((t) => t.status === "active" && (ctx.teams === "all" || ctx.teams.has(t.id)))
          .sort((x, y) => x.name.localeCompare(y.name));
        const ids = teams.map((t) => t.id as string);
        const [rows, season] = await Promise.all([
          readSwitches(em, a.tenantID, ids),
          seasonOf(em, teams, new Date(), () => false),
        ]);
        const byTeam = new Map(season.teams.map((s) => [s.team.id as string, s]));
        return teams.map((t) => wireOf(a, t, rows, byTeam.get(t.id as string)));
      });
      return { teams: await withCoaches(a.tenantID, out) };
    }),
);

/** `GET /competition/teams/:teamId/site` — one team's website switches. */
export const teamSite = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/competition/teams/:teamId/site",
  },
  async ({ teamId }: { teamId: string }): Promise<TeamSiteWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!mayRead(a))
        throw coded.notFound("competition_that_team_is_not_active", "team not found");
      const wire = await withTenant(await getOrm(), a, async (em) => {
        const t = await visibleTeam(em, a, teamId);
        const [rows, season] = await Promise.all([
          readSwitches(em, a.tenantID, [t.id as string]),
          seasonOf(em, [t], new Date(), () => false),
        ]);
        return wireOf(a, t, rows, season.teams[0]);
      });
      return (await withCoaches(a.tenantID, [wire]))[0]!;
    }),
);

interface SaveTeamSiteRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  teamId: string;
  showResults: boolean;
  hideScores: boolean;
}

/**
 * `PUT /competition/teams/:teamId/site` — both switches as the member sees them. An under-9
 * team's scores stay hidden: asking to show them is refused, never stored.
 */
export const saveTeamSite = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/competition/teams/:teamId/site",
  },
  async (req: SaveTeamSiteRequest): Promise<TeamSiteWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (typeof req.showResults !== "boolean" || typeof req.hideScores !== "boolean")
        throw coded.invalidArgument("competition_invalid_argument", "Choose on or off");
      // Authorise before the idempotency helper (issue register C-37): a replay never skips it.
      await withTenant(await getOrm(), a, async (em) => {
        const t = await visibleTeam(em, a, req.teamId);
        if (!mayChange(a, t))
          throw coded.permissionDenied(
            "competition_permission_denied",
            "Only competition managers and website editors change this",
          );
      });
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveTeamSite",
          key: req.idempotencyKey,
        },
        async () => {
          await hit(siteLimits, SITE_WRITE_LIMIT, a.userID);
          const out = await withTenant(await getOrm(), a, async (em) => {
            const t = await visibleTeam(em, a, req.teamId);
            if (underScoreAge(t.ageGroup) && !req.hideScores)
              throw coded.invalidArgument(
                "competition_invalid_argument",
                "Scores for under 9 teams never show on the website or in widgets",
              );
            const before = switchesOf(await readSwitches(em, a.tenantID, [t.id as string]), t.id);
            await em.execute(
              `INSERT INTO comp_team_site (tenant_id, team_id, show_results, hide_scores, updated_by, updated_at)
               VALUES (?::uuid, ?::uuid, ?, ?, ?::uuid, now())
               ON CONFLICT (tenant_id, team_id) DO UPDATE
                 SET show_results = EXCLUDED.show_results, hide_scores = EXCLUDED.hide_scores,
                     updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at`,
              [
                tenantUuid(a.tenantID),
                fromPublicId("team", t.id as string),
                req.showResults,
                req.hideScores,
                fromPublicId("user", a.userID),
              ],
            );
            const [rows, season] = await Promise.all([
              readSwitches(em, a.tenantID, [t.id as string]),
              seasonOf(em, [t], new Date(), () => false),
            ]);
            return { wire: wireOf(a, t, rows, season.teams[0]), before, path: t.scopePath };
          });
          const changes = (["showResults", "hideScores"] as const)
            .filter((f) => out.before[f] !== req[f])
            .map((f) => ({
              field: f,
              before: String(out.before[f]),
              after: String(req[f]),
              class: "internal" as const,
            }));
          // Ids only: the team's id as its label, never its name.
          await recordAudit(a, a.tenantID, {
            action: "team.website_updated",
            scopePath: out.path as string,
            target: { type: "team", id: req.teamId, label: req.teamId },
            changes,
            idempotencyKey: req.idempotencyKey,
          });
          if (changes.length)
            await teamSiteChanged.publish({
              version: 1,
              dedupeKey: `team-site:${req.teamId}:${req.idempotencyKey}`,
              tenantId: a.tenantID,
              teamId: req.teamId,
              occurredAt: new Date().toISOString(),
            });
          return (await withCoaches(a.tenantID, [out.wire]))[0]!;
        },
      );
    }),
);

/**
 * `POST /internal/competition/site-results` — marketing's read for `/sites/data` and the
 * editor's preview: the chosen teams that are active and shown on the website, and their
 * season. expose: false, no caller; the tenant is the one marketing resolved from the host.
 */
export const siteResults = api(
  { expose: false, method: "POST", path: "/internal/competition/site-results" },
  async (req: {
    tenantId: string;
    teamRefs: string[];
    /** ISO instant to read "now" at (tests); absent: the request's time. */
    now?: string | null;
  }): Promise<{ teams: SiteTeamRow[]; fixtures: SiteFixtureRow[] }> =>
    guard(async () => {
      const refs = [...new Set(req.teamRefs ?? [])].filter(isTeamId).slice(0, 100);
      if (!refs.length) return { teams: [], fixtures: [] };
      const now = req.now ? new Date(req.now) : new Date();
      if (Number.isNaN(now.getTime()))
        throw coded.invalidArgument("competition_invalid_argument", "now must be an instant");
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const found = await em.find(
          CompTeamRow,
          { id: { $in: refs as never[] }, status: "active" },
          { filters: { scope: false } },
        );
        const rows = await readSwitches(
          em,
          req.tenantId,
          found.map((t) => t.id as string),
        );
        const shown = found.filter((t) => switchesOf(rows, t.id as string).showResults);
        const hidden = new Map(
          shown.map((t) => [
            t.id as string,
            scoresOf(t.ageGroup, switchesOf(rows, t.id as string)).hidden,
          ]),
        );
        const season = await seasonOf(em, shown, now, (id) => !hidden.get(id));
        return {
          teams: season.teams.map(({ team, current }) => ({
            ref: team.id as string,
            sportKey: team.sportKey,
            ageGroup: team.ageGroup,
            hideScores: hidden.get(team.id as string) ?? true,
            underNine: underScoreAge(team.ageGroup),
            competition: current?.name ?? null,
            format: current?.format ?? null,
          })),
          fixtures: season.teams.flatMap((s) => s.fixtures),
        };
      });
    }),
);
