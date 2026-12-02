import {
  SITE_TEAM_REF,
  siteTeamEffective,
  siteTeamsEqual,
  type SiteTeamCoachAnswer,
  type SiteTeamRowView,
  type SiteTeamStageInput,
  type SiteTeamsView,
  type SiteTeamSwitches,
} from "@academorix/domain";
import { fromPublicId } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { competition, config, settings, tenancy } from "~encore/clients";

import { academyRootOf, can } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotencyActor, idempotent } from "#lib/idempotency";
import { hit } from "#lib/rate-limit";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { idempotencyStore, sendLimits } from "../../../infra/cache";
import { inTenant, me, rootOf, type Caller } from "../../campaigns/services/shared.service";
import { SHOW_ME_KEY } from "../services/site-coaches.service";
import { namedRefs } from "./site-references.action";
import { purgeSiteCache } from "../services/site-purge.service";
import { liveTeamSwitches, storedSwitches } from "../services/site-team-switches.service";
import { dropSiteData, publishedDocument } from "./site-v2.action";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * The Teams page of the Website editor (board TeamWebsiteSwitches; @academorix/domain site-teams.ts):
 * one read for every team (on the site, the coach with their answer, the timetable, the results)
 * and a staged write.
 *
 *   GET  /marketing/site/teams            the rows, how many are shown, how many changes wait
 *   PUT  /marketing/site/teams            stage switches (nothing changes on the site yet)
 *   POST /marketing/site/teams/discard    drop every staged change
 *   POST /marketing/site/teams/publish    "Publish changes": the staged switches go live
 *
 * Who: `site.content.edit` behind `sites.builder`, tenant from the session. The teams, their
 * switches for results and who may change each come from competition (`siteResultTeams`, as the
 * caller: a team the member may not change is `editable: false` and a staged change to it is
 * refused); the ages and the branch's name from tenancy; the coach and their answer from tenancy
 * and settings (their own "Show me on the academy website"); which teams are chosen from the
 * published site. Nothing here is a child: team names, ages, branches, a coach's name.
 *
 * Stored in `site_team_switches` (on the site, coach, timetable: marketing's, applied by the live
 * data, site-v2.ts) and staged in `site_team_staged` (migration 32); the results switch is
 * competition's own and is changed by `saveTeamSite` when the staged change is published. A staged
 * row also says which switches the editor changed (`touched`, migration 42): only those are ever
 * written at publish, an untouched switch always reads the live value, so a snapshot of a switch
 * competition owns (Results) can never turn children's scores back on. A coach shows only after
 * their own yes whatever the switch says; an under-9 group never shows results.
 * Publishing is audited with team ids only, the cached live data is dropped at once and the sites
 * Worker purged.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const WRITE = { bucket: "site-teams-write", max: 120, windowMs: 600_000 };

/** `site.content.edit` on the academy root: the website is the academy's, never a branch's (ACA-2649). */
function editor(): Caller {
  const a = me();
  if (!can(a, "site.content.edit", academyRootOf(a)))
    throw coded.permissionDenied("missing_permission", "missing permission site.content.edit");
  return a;
}

async function requireBuilder(): Promise<void> {
  if (!(await config.capabilityFlag({ key: "sites.builder" })).on)
    throw coded.failedPrecondition(
      "marketing_website_editor_is_not_available",
      "The Website editor isn't available for this academy",
    );
}

interface StagedRow {
  team_ref: string;
  on_site: boolean;
  show_coach: boolean;
  show_timetable: boolean;
  show_results: boolean;
  /** The switches the editor changed; null = a row from before migration 42 (not Results). */
  touched: string[] | null;
}

type SwitchKey = keyof SiteTeamSwitches;

const SWITCHES: readonly SwitchKey[] = ["onSite", "showCoach", "showTimetable", "showResults"];

/** The staged and the published column of each switch. */
const STAGED_COL: Record<SwitchKey, string> = {
  onSite: "on_site",
  showCoach: "show_coach",
  showTimetable: "show_timetable",
  showResults: "show_results",
};

/**
 * What a staged row without a `touched` list (written before migration 42) changed: the three
 * switches marketing owns. Results is competition's and, with no record of the editor choosing
 * it, is never written from a row (fail closed).
 */
const LEGACY_TOUCHED: readonly SwitchKey[] = ["onSite", "showCoach", "showTimetable"];

const touchedOf = (st: StagedRow | undefined): Set<SwitchKey> =>
  new Set(SWITCHES.filter((k) => (st?.touched ?? (st ? [...LEGACY_TOUCHED] : [])).includes(k)));

const answerOf = (v: unknown): SiteTeamCoachAnswer =>
  v === true ? "yes" : v === false ? "no" : "waiting";

/** The whole page for the caller, with the switches the editor changed in each staged row. */
async function load(
  a: Caller,
): Promise<{ page: SiteTeamsView; touchedBy: Map<string, Set<SwitchKey>> }> {
  const { teams } = await competition.siteResultTeams();
  const refs = teams.map((t) => t.teamId);
  const [places, coachList, published, stored, staged] = await Promise.all([
    refs.length ? tenancy.siteTeamPlaces({ tenantId: a.tenantID, refs }) : { teams: [] },
    refs.length ? tenancy.teamCoaches({ tenantId: a.tenantID, teamRefs: refs }) : { coaches: [] },
    publishedDocument(a.tenantID),
    liveTeamSwitches(a.tenantID),
    inTenant(a, (em) =>
      em.execute<StagedRow[]>(
        `SELECT team_ref, on_site, show_coach, show_timetable, show_results, touched
           FROM site_team_staged WHERE tenant_id = ?::uuid`,
        [tid(em)],
      ),
    ),
  ]);
  const place = new Map(places.teams.map((p) => [p.ref, p]));
  const coachOf = new Map(coachList.coaches.map((c) => [c.teamRef, c]));
  const { answers } = coachList.coaches.length
    ? await settings.memberAnswers({
        tenantId: a.tenantID,
        key: SHOW_ME_KEY,
        userIds: [...new Set(coachList.coaches.map((c) => c.userId))].slice(0, 50),
      })
    : { answers: [] };
  const answerBy = new Map(answers.map((x) => [x.userId, x]));
  const chosen = new Set(namedRefs(published, "team"));
  const stagedBy = new Map(staged.map((s) => [s.team_ref, s]));
  const touchedBy = new Map(staged.map((s) => [s.team_ref, touchedOf(s)]));

  const rows = teams
    .map((t): SiteTeamRowView => {
      const p = place.get(t.teamId);
      const c = coachOf.get(t.teamId);
      const ans = c ? answerBy.get(c.userId) : undefined;
      const answer = c ? answerOf(typeof ans?.value === "boolean" ? ans.value : null) : null;
      const ownLive = storedSwitches(stored, t.teamId);
      const live: SiteTeamSwitches = { ...ownLive, showResults: t.showResults };
      const st = stagedBy.get(t.teamId);
      // Only the switches the editor changed come from the row; every other one reads the live
      // value now, so a copy of a switch that has since moved (Results, competition's) is never used.
      const touched = touchedBy.get(t.teamId);
      const raw: SiteTeamSwitches = st
        ? {
            onSite: touched?.has("onSite") ? st.on_site : live.onSite,
            showCoach: touched?.has("showCoach") ? st.show_coach : live.showCoach,
            showTimetable: touched?.has("showTimetable") ? st.show_timetable : live.showTimetable,
            showResults: touched?.has("showResults") ? st.show_results : live.showResults,
          }
        : live;
      const ctx = {
        ageGroup: t.ageGroup,
        chosen: chosen.has(t.teamId),
        coachAnswer: answer,
      };
      return {
        teamId: t.teamId,
        name: t.name,
        sportKey: t.sportKey,
        ageGroup: t.ageGroup,
        minAge: p?.minAge ?? null,
        maxAge: p?.maxAge ?? null,
        branchName: p?.branchName ?? null,
        chosen: ctx.chosen,
        coach:
          c && answer
            ? {
                name: c.name,
                userId: c.userId,
                answer,
                answeredAt: answer === "waiting" ? null : (ans?.at ?? null),
              }
            : null,
        published: live,
        switches: raw,
        live: siteTeamEffective(live, ctx),
        next: siteTeamEffective(raw, ctx),
        changed: !!st && !siteTeamsEqual(raw, live),
        resultsLocked: t.underNine,
        editable: t.editable,
      };
    })
    .sort((x, y) => x.name.localeCompare(y.name));
  return {
    page: {
      teams: rows,
      shown: rows.filter((r) => r.next.onSite).length,
      total: rows.length,
      changes: rows.filter((r) => r.changed).length,
      canEdit: true,
    },
    touchedBy,
  };
}

const view = async (a: Caller): Promise<SiteTeamsView> => (await load(a)).page;

/** `GET /marketing/site/teams` */
export const siteTeams = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/site/teams" },
  async (): Promise<SiteTeamsView> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      return view(a);
    }),
);

interface StageRequest extends Idem {
  changes: SiteTeamStageInput[];
}

/**
 * `PUT /marketing/site/teams` — stage switches. Only the switches given change; the rest stay as
 * they are (staged or published). A staged row remembers which switches the editor changed; a switch
 * put back as published stops being one, and a row with none left is dropped. Nothing reaches the
 * site until `publishSiteTeams`.
 */
export const stageSiteTeams = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/marketing/site/teams" },
  async (req: StageRequest): Promise<SiteTeamsView> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      if (!Array.isArray(req.changes) || req.changes.length === 0 || req.changes.length > 200)
        throw coded.invalidArgument("marketing_site_invalid_input", "choose a switch to change");
      for (const c of req.changes)
        if (
          !c ||
          typeof c.teamId !== "string" ||
          !SITE_TEAM_REF.test(c.teamId) ||
          SWITCHES.some((k) => c[k] !== undefined && typeof c[k] !== "boolean")
        )
          throw coded.invalidArgument(
            "marketing_site_invalid_input",
            "check the team and the switch",
          );
      await hit(sendLimits, WRITE, a.tenantID);
      // Authorise before the idempotency helper (issue register C-37): a replay never skips it.
      const seen = new Map((await view(a)).teams.map((t) => [t.teamId, t]));
      for (const c of req.changes) {
        const t = seen.get(c.teamId);
        // Not an active team the member can see: the same answer as a team that is not there.
        if (!t) throw coded.notFound("marketing_site_not_found", "That team isn't here");
        if (!t.editable)
          throw coded.permissionDenied(
            "competition_permission_denied",
            "Only competition managers and website editors change this",
          );
      }
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "stageSiteTeams",
          key: req.idempotencyKey,
        },
        async () => {
          const { page: now, touchedBy } = await load(a);
          const byTeam = new Map(now.teams.map((t) => [t.teamId, t]));
          for (const c of req.changes) {
            const t = byTeam.get(c.teamId);
            if (!t) throw coded.notFound("marketing_site_not_found", "That team isn't here");
            if (c.showResults === true && t.resultsLocked)
              throw coded.invalidArgument(
                "marketing_site_invalid_input",
                "Results never show for groups under 9",
              );
            if (c.onSite === true && !t.chosen)
              throw coded.failedPrecondition(
                "marketing_site_not_allowed_now",
                "Add this team to a Programmes or Timetable section in the editor first",
              );
          }
          await inTenant(a, async (em) => {
            for (const c of req.changes) {
              const t = byTeam.get(c.teamId)!;
              // `t.switches` already reads the live value for every switch not staged by the editor.
              const next: SiteTeamSwitches = { ...t.switches };
              const touched = new Set(touchedBy.get(c.teamId));
              for (const k of SWITCHES)
                if (c[k] !== undefined) {
                  next[k] = c[k];
                  touched.add(k);
                }
              // An under-9 group's results never turn on; only "hidden" can be asked for.
              if (t.resultsLocked && next.showResults) touched.delete("showResults");
              // A switch put back as published is no longer a change.
              for (const k of touched) if (next[k] === t.published[k]) touched.delete(k);
              if (!touched.size)
                await em.execute(
                  `DELETE FROM site_team_staged WHERE tenant_id = ?::uuid AND team_ref = ?`,
                  [tid(em), c.teamId],
                );
              else
                await em.execute(
                  `INSERT INTO site_team_staged
                     (tenant_id, team_ref, on_site, show_coach, show_timetable, show_results, touched, staged_by, staged_at)
                   VALUES (?::uuid, ?, ?, ?, ?, ?, ?::text[], ?::uuid, now())
                   ON CONFLICT (tenant_id, team_ref) DO UPDATE SET
                     on_site = EXCLUDED.on_site, show_coach = EXCLUDED.show_coach,
                     show_timetable = EXCLUDED.show_timetable, show_results = EXCLUDED.show_results,
                     touched = EXCLUDED.touched,
                     staged_by = EXCLUDED.staged_by, staged_at = EXCLUDED.staged_at`,
                  [
                    tid(em),
                    c.teamId,
                    // A switch the editor did not change keeps the published value as filler: it is
                    // never read back (see `load`).
                    touched.has("onSite") ? next.onSite : t.published.onSite,
                    touched.has("showCoach") ? next.showCoach : t.published.showCoach,
                    touched.has("showTimetable") ? next.showTimetable : t.published.showTimetable,
                    touched.has("showResults") ? next.showResults : t.published.showResults,
                    `{${[...touched].join(",")}}`,
                    fromPublicId("user", a.userID),
                  ],
                );
            }
          });
          return view(a);
        },
      );
    }),
);

/** `POST /marketing/site/teams/discard` — drop every staged change. */
export const discardSiteTeams = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/teams/discard",
  },
  async (req: Idem): Promise<SiteTeamsView> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "discardSiteTeams",
          key: req.idempotencyKey,
        },
        async () => {
          // Only the staged changes of teams this member can see: the rest of the academy's staged
          // rows are other editors' work on teams outside their reach.
          const mine = (await view(a)).teams.map((t) => t.teamId);
          if (mine.length)
            await inTenant(a, (em) =>
              em.execute(
                `DELETE FROM site_team_staged WHERE tenant_id = ?::uuid AND team_ref = ANY(?::text[])`,
                [tid(em), `{${mine.join(",")}}`],
              ),
            );
          return view(a);
        },
      );
    }),
);

/**
 * `POST /marketing/site/teams/publish` — "Publish changes": every staged switch goes live. The
 * results switch is competition's: it is changed there as the caller (their own permission
 * decides), the rest is written here in one step. Audited with team ids and the switches that
 * changed; the cached live data is dropped and the sites Worker purged.
 */
export const publishSiteTeams = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/teams/publish",
  },
  async (req: Idem): Promise<SiteTeamsView> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      await hit(sendLimits, WRITE, a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "publishSiteTeams",
          key: req.idempotencyKey,
        },
        async () => {
          const { page: now, touchedBy } = await load(a);
          const changed = now.teams.filter((t) => t.changed);
          if (!changed.length) return now;
          // Results first (competition decides who may); a refusal stops here with nothing half done.
          const { teams: comp } = await competition.siteResultTeams();
          const compBy = new Map(comp.map((t) => [t.teamId, t]));
          // Re-checked now, for every changed team, before anything is written: the member's right
          // to change a team can have gone since the page was read.
          for (const t of changed)
            if (!compBy.get(t.teamId)?.editable)
              throw coded.permissionDenied(
                "competition_permission_denied",
                "Only competition managers and website editors change this",
              );
          for (const t of changed) {
            const c = compBy.get(t.teamId);
            // Results is written only when the editor changed it (never from a copy of the value
            // at staging time), it still differs from competition's now, and turning it on is still
            // allowed (an under-9 group never shows results).
            if (!c || !touchedBy.get(t.teamId)?.has("showResults")) continue;
            if (t.switches.showResults === c.showResults) continue;
            if (t.switches.showResults && c.underNine) continue;
            await competition.saveTeamSite({
              idempotencyKey: `${req.idempotencyKey}:${t.teamId}`,
              teamId: t.teamId,
              showResults: t.switches.showResults,
              hideScores: c.hideScores,
            });
          }
          await inTenant(a, async (em) => {
            for (const t of changed) {
              // Only the switches the editor changed are written; the others keep what the site shows.
              const own = SWITCHES.filter(
                (k) => k !== "showResults" && touchedBy.get(t.teamId)?.has(k),
              );
              if (!own.length) continue;
              await em.execute(
                `INSERT INTO site_team_switches
                   (tenant_id, team_ref, on_site, show_coach, show_timetable, updated_by, updated_at)
                 VALUES (?::uuid, ?, ?, ?, ?, ?::uuid, now())
                 ON CONFLICT (tenant_id, team_ref) DO UPDATE SET
                   ${own.map((k) => `${STAGED_COL[k]} = EXCLUDED.${STAGED_COL[k]}`).join(", ")},
                   updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at`,
                [
                  tid(em),
                  t.teamId,
                  t.switches.onSite,
                  t.switches.showCoach,
                  t.switches.showTimetable,
                  fromPublicId("user", a.userID),
                ],
              );
            }
            // Only the rows of teams this member can see: staged work on teams outside their reach stays.
            await em.execute(
              `DELETE FROM site_team_staged WHERE tenant_id = ?::uuid AND team_ref = ANY(?::text[])`,
              [tid(em), `{${now.teams.map((t) => t.teamId).join(",")}}`],
            );
          });
          // Ids only: the teams' ids and which switches changed, never a name.
          await recordAudit(a, a.tenantID, {
            action: "site.teams_published",
            scopePath: rootOf(a),
            target: { type: "site", id: "teams", label: `${changed.length} teams` },
            changes: changed.flatMap((t) =>
              SWITCHES.filter((k) => t.switches[k] !== t.published[k]).map((k) => ({
                field: `${t.teamId}.${k}`,
                before: String(t.published[k]),
                after: String(t.switches[k]),
                class: "internal" as const,
              })),
            ),
            idempotencyKey: req.idempotencyKey,
          });
          await dropSiteData(a.tenantID).catch(() => undefined);
          await purgeSiteCache(a.tenantID);
          return view(a);
        },
      );
    }),
);
