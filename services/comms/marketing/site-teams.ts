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

import { can } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { hit } from "../../lib/rate-limit";
import { recordAudit } from "./audit-publish";
import { idempotencyStore, sendLimits } from "./cache";
import { inTenant, me, rootOf, type Caller } from "./shared";
import { SHOW_ME_KEY } from "./site-coaches";
import { namedRefs } from "./site-references";
import { purgeSiteCache } from "./site-purge";
import { liveTeamSwitches, storedSwitches } from "./site-team-switches";
import { dropSiteData, publishedDocument } from "./site-v2";
import { tid } from "./tenant-sql";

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
 * competition's own and is changed by `saveTeamSite` when the staged change is published. A coach
 * shows only after their own yes whatever the switch says; an under-9 group never shows results.
 * Publishing is audited with team ids only, the cached live data is dropped at once and the sites
 * Worker purged.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const WRITE = { bucket: "site-teams-write", max: 120, windowMs: 600_000 };

function editor(): Caller {
  const a = me();
  if (!can(a, "site.content.edit", null))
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
}

const answerOf = (v: unknown): SiteTeamCoachAnswer =>
  v === true ? "yes" : v === false ? "no" : "waiting";

/** The whole page for the caller. */
async function view(a: Caller): Promise<SiteTeamsView> {
  const { teams } = await competition.siteResultTeams();
  const refs = teams.map((t) => t.teamId);
  const [places, coachList, published, stored, staged] = await Promise.all([
    refs.length ? tenancy.siteTeamPlaces({ tenantId: a.tenantID, refs }) : { teams: [] },
    refs.length ? tenancy.teamCoaches({ tenantId: a.tenantID, teamRefs: refs }) : { coaches: [] },
    publishedDocument(a.tenantID),
    liveTeamSwitches(a.tenantID),
    inTenant(a, (em) =>
      em.execute<StagedRow[]>(
        `SELECT team_ref, on_site, show_coach, show_timetable, show_results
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

  const rows = teams
    .map((t): SiteTeamRowView => {
      const p = place.get(t.teamId);
      const c = coachOf.get(t.teamId);
      const ans = c ? answerBy.get(c.userId) : undefined;
      const answer = c ? answerOf(typeof ans?.value === "boolean" ? ans.value : null) : null;
      const ownLive = storedSwitches(stored, t.teamId);
      const live: SiteTeamSwitches = { ...ownLive, showResults: t.showResults };
      const st = stagedBy.get(t.teamId);
      const raw: SiteTeamSwitches = st
        ? {
            onSite: st.on_site,
            showCoach: st.show_coach,
            showTimetable: st.show_timetable,
            showResults: st.show_results,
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
    teams: rows,
    shown: rows.filter((r) => r.next.onSite).length,
    total: rows.length,
    changes: rows.filter((r) => r.changed).length,
    canEdit: true,
  };
}

/** `GET /marketing/site/teams` */
export const siteTeams = api(
  { expose: true, auth: true, method: "GET", path: "/marketing/site/teams" },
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

const SWITCHES = ["onSite", "showCoach", "showTimetable", "showResults"] as const;

/**
 * `PUT /marketing/site/teams` — stage switches. Only the switches given change; the rest stay as
 * they are (staged or published). A change that puts a team back as published drops its staged row.
 * Nothing reaches the site until `publishSiteTeams`.
 */
export const stageSiteTeams = api(
  { expose: true, auth: true, method: "PUT", path: "/marketing/site/teams" },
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
          const now = await view(a);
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
              const next: SiteTeamSwitches = {
                onSite: c.onSite ?? t.switches.onSite,
                showCoach: c.showCoach ?? t.switches.showCoach,
                showTimetable: c.showTimetable ?? t.switches.showTimetable,
                // An under-9 group's results stay hidden whatever was asked.
                showResults: t.resultsLocked ? false : (c.showResults ?? t.switches.showResults),
              };
              if (siteTeamsEqual(next, t.published))
                await em.execute(
                  `DELETE FROM site_team_staged WHERE tenant_id = ?::uuid AND team_ref = ?`,
                  [tid(em), c.teamId],
                );
              else
                await em.execute(
                  `INSERT INTO site_team_staged
                     (tenant_id, team_ref, on_site, show_coach, show_timetable, show_results, staged_by, staged_at)
                   VALUES (?::uuid, ?, ?, ?, ?, ?, ?::uuid, now())
                   ON CONFLICT (tenant_id, team_ref) DO UPDATE SET
                     on_site = EXCLUDED.on_site, show_coach = EXCLUDED.show_coach,
                     show_timetable = EXCLUDED.show_timetable, show_results = EXCLUDED.show_results,
                     staged_by = EXCLUDED.staged_by, staged_at = EXCLUDED.staged_at`,
                  [
                    tid(em),
                    c.teamId,
                    next.onSite,
                    next.showCoach,
                    next.showTimetable,
                    next.showResults,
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
  { expose: true, auth: true, method: "POST", path: "/marketing/site/teams/discard" },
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
  { expose: true, auth: true, method: "POST", path: "/marketing/site/teams/publish" },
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
          const now = await view(a);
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
            if (!c || t.switches.showResults === c.showResults) continue;
            await competition.saveTeamSite({
              idempotencyKey: `${req.idempotencyKey}:${t.teamId}`,
              teamId: t.teamId,
              showResults: t.switches.showResults,
              hideScores: c.hideScores,
            });
          }
          await inTenant(a, async (em) => {
            for (const t of changed)
              await em.execute(
                `INSERT INTO site_team_switches
                   (tenant_id, team_ref, on_site, show_coach, show_timetable, updated_by, updated_at)
                 VALUES (?::uuid, ?, ?, ?, ?, ?::uuid, now())
                 ON CONFLICT (tenant_id, team_ref) DO UPDATE SET
                   on_site = EXCLUDED.on_site, show_coach = EXCLUDED.show_coach,
                   show_timetable = EXCLUDED.show_timetable,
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
