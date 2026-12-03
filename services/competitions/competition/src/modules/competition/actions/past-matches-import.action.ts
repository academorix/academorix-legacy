import {
  sport,
  validatePastMatchesImport,
  type PastMatchReport,
  type PastMatchRow,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { config, settings } from "~encore/clients";
import { assertRealDataImportAllowed, RESIDENCY_INTERIM_EU_FLAG } from "#lib/residency-interim";

import { tenantCaller } from "#lib/authz";
import { allowedOn } from "#lib/relations";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  CompetitionRow,
  CompTeamRow,
  EntryRow,
  FixtureRow,
  type Entry,
} from "../../../database/entities/entities";
import { canManage, type Em } from "../functions/model.function";
import { getOrm } from "../../../database/orm";

/*
 * `POST /competition/matches/past` (Oryx import, row MS-1d) — load a migrating academy's past
 * match results, one row per match with the final score.
 *
 * Decisions (recommendation of the build, written in the ticket for the lead):
 *   - owners, admins and branch managers (`competitions.manage`), for the teams they see;
 *   - a past match is filed under a competition made for imports: one per team, season and
 *     competition name (the row's name, "Imported matches" by default), format `tournament`,
 *     status `completed`, organiser "Imported history". An import therefore never changes a live
 *     league table or ladder;
 *   - the entries are our team and one entry per opponent name; the fixture is `completed` with
 *     a score result only (no scorers, no swims, no match events; set-scored sports are refused);
 *   - a re-run is safe: a match whose fixture (same team's competition, same opponent, same kick-off)
 *     already exists is reported as `exists` and left as it is; the id in the old system also
 *     guards duplicates inside one file;
 *   - dry run = the per-row report, nothing written;
 *   - SILENT: nothing is published on `fixture-changed` (that topic fans out result notices,
 *     development stats and calendar events), no event is made, nobody is notified; the only
 *     signal is the ids-only live record change;
 *   - audited once as an import (ids and counts only).
 */

const MAX_BYTES = 1_000_000;
/** The academy's zone (scheduling's `calendar.timeZone`, default Asia/Dubai); wall-clock times in the file are read in it. */
const DEFAULT_TIME_ZONE = "Asia/Dubai";
async function academyTimeZone(tenantId: string): Promise<string> {
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "calendar." });
    const v = entries.find((e) => e.key === "calendar.timeZone")?.value;
    return typeof v === "string" && v ? v : DEFAULT_TIME_ZONE;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

/** The caller's top granted path (audit scope for tenant-level records). */
const rootOf = (grantedPaths: readonly string[]) =>
  [...grantedPaths].sort((x, y) => x.split(".").length - y.split(".").length)[0] ?? "";
export const IMPORT_ORGANISER = "Imported history";

export type PastMatchJsonRowWire = Record<string, string | number | null>;

interface ImportPastMatchesRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** CSV text (header row: external_id, team, opponent, start, home_away, our_score, their_score, venue, competition, duration_minutes). */
  csv?: string;
  /** The same fields as JSON rows. Send CSV or rows, not both. */
  rows?: PastMatchJsonRowWire[];
  dryRun: boolean;
}

export interface PastMatchRowWire {
  line: number;
  raw: Record<string, string>;
  errors: { field: string; message: string }[];
  /** Already loaded by an earlier run (skipped). */
  exists: boolean;
}

export interface PastMatchesResultWire {
  dryRun: boolean;
  total: number;
  /** Rows a commit creates (or created). */
  valid: number;
  /** Rows already loaded. */
  existing: number;
  invalid: number;
  fileErrors: string[];
  ignoredColumns: string[];
  rows: PastMatchRowWire[];
  /** Public fixture ids a commit created (empty on a dry run). */
  created: string[];
}

/** The identity of a loaded match for a re-run: our team, the opponent's name and the kick-off. */
const keyOf = (teamId: string, opponent: string, startsAt: string) =>
  `${teamId}|${opponent.trim().replace(/\s+/g, " ").toLowerCase()}|${new Date(startsAt).toISOString()}`;

function wireOf(report: PastMatchReport, existingKeys: ReadonlySet<string>) {
  const rows = report.rows.map((r) => {
    const exists =
      r.row !== null && existingKeys.has(keyOf(r.row.teamId, r.row.opponent, r.row.startsAt));
    return {
      line: r.line,
      raw: r.raw as Record<string, string>,
      errors: r.errors.map((e) => ({ field: e.field, message: e.message })),
      exists,
      row: r.row,
    };
  });
  const existing = rows.filter((r) => r.exists).length;
  return {
    wire: {
      total: report.total,
      valid: rows.filter((r) => r.row && !r.exists).length,
      existing,
      invalid: report.invalid,
      fileErrors: [...report.fileErrors],
      ignoredColumns: [...report.ignoredColumns],
      rows: rows.map(({ row: _row, ...w }) => w),
    },
    todo: rows.flatMap((r) => (r.row && !r.exists ? [r.row] : [])),
  };
}

/** The keys of every imported match already loaded (read again inside the writing transaction). */
async function loadExistingKeys(em: Em): Promise<Set<string>> {
  const comps = await em.find(
    CompetitionRow,
    { organiser: IMPORT_ORGANISER },
    { filters: { scope: false } },
  );
  const compIds = comps.map((c) => c.id as string);
  const entries = compIds.length
    ? await em.find(EntryRow, { competitionId: { $in: compIds as never[] } })
    : [];
  const fixtures = compIds.length
    ? await em.find(FixtureRow, { competitionId: { $in: compIds as never[] } })
    : [];
  const byId = new Map(entries.map((e) => [e.id as string, e]));
  const keys = new Set<string>();
  for (const f of fixtures) {
    const home = byId.get(f.homeEntryId as string);
    const away = f.awayEntryId ? byId.get(f.awayEntryId as string) : undefined;
    const opp = home?.teamId ? away : home;
    if (f.teamId && opp) keys.add(keyOf(f.teamId as string, opp.name, f.startsAt.toISOString()));
  }
  return keys;
}

export const importPastMatches = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/competition/matches/past" },
  async (req: ImportPastMatchesRequest): Promise<PastMatchesResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      // ACA-3137: no real academy or child data while on interim EU hosting (fail closed).
      await assertRealDataImportAllowed(() =>
        config.platformCapabilityFlag({ key: RESIDENCY_INTERIM_EU_FLAG }),
      );
      if (!canManage(a))
        throw coded.permissionDenied(
          "competition_past_matches_managers_only",
          "only owners, admins and branch managers can load past matches",
        );
      if ((req.csv?.length ?? 0) > MAX_BYTES)
        throw coded.invalidArgument(
          "competition_past_matches_file_too_large",
          "the file is too large (1 MB max)",
        );
      const run = async (): Promise<PastMatchesResultWire> => {
        const orm = await getOrm();
        const now = new Date();
        const prepared = await withTenant(orm, a, async (em) => {
          // Each team on its own scope: a manager whose grant covers one branch loads results for that
          // branch's teams only (never every team because the role is held somewhere).
          const all = await em.find(CompTeamRow, {}, { filters: { scope: false } });
          const teams = all.filter(
            (t) =>
              t.status === "active" &&
              allowedOn(a, "competitions.manage", {
                type: "team",
                id: t.id as string,
                scopePath: t.scopePath,
                ownerIds: [t.id as string],
              }),
          );
          const existingKeys = await loadExistingKeys(em);
          return { teams, existingKeys };
        });
        if (!prepared.teams.length)
          throw coded.permissionDenied(
            "competition_past_matches_team_missing",
            "no team you may load results for",
          );
        const report = validatePastMatchesImport(
          { csv: req.csv, rows: req.rows },
          {
            teams: prepared.teams.map((t) => ({
              id: t.id as string,
              name: t.name,
              scoring: sport(t.sportKey).competition.result === "score" ? "score" : "sets",
            })),
            timeZone: await academyTimeZone(a.tenantID),
            now: now.toISOString(),
            existing: new Set<string>(),
          },
        );
        const { wire, todo } = wireOf(report, prepared.existingKeys);
        if (req.dryRun) return { ...wire, dryRun: true, created: [] };
        if (report.fileErrors.length)
          throw coded.failedPrecondition(
            "competition_past_matches_file_invalid",
            report.fileErrors[0]!,
          );
        if (report.invalid)
          throw coded.failedPrecondition(
            "competition_past_matches_rows_invalid",
            `${report.invalid} row${report.invalid > 1 ? "s have" : " has"} errors — fix them (a dry run lists them) and send the file again`,
          );
        if (!todo.length) return { ...wire, dryRun: false, created: [] };
        const teamById = new Map(prepared.teams.map((t) => [t.id as string, t]));
        const { created, loadedMeanwhile } = await withTenant(orm, a, async (em) => {
          const out: { id: string; competitionId: string }[] = [];
          let skipped = 0;
          // Read the loaded matches again here: a second manager (or a double submit with another
          // key) may have loaded the same file since the first read.
          const loadedNow = await loadExistingKeys(em);
          // One import competition per (team, season, competition name).
          const groups = new Map<string, PastMatchRow[]>();
          for (const r of todo) {
            // Loaded since the first read, or the same match twice in this file (another row id).
            const k = keyOf(r.teamId, r.opponent, r.startsAt);
            if (loadedNow.has(k)) {
              skipped += 1;
              continue;
            }
            loadedNow.add(k);
            const t = teamById.get(r.teamId)!;
            const key = `${r.teamId}|${t.seasonId ?? "current"}|${r.competition}`;
            groups.set(key, [...(groups.get(key) ?? []), r]);
          }
          for (const rows of groups.values()) {
            const first = rows[0]!;
            const team = teamById.get(first.teamId)!;
            const seasonId = team.seasonId ?? "current";
            const starts = rows.map((r) => r.startsAt).sort();
            // This team's own import competition (never one shared with another team's results).
            const candidates = await em.find(
              CompetitionRow,
              {
                organiser: IMPORT_ORGANISER,
                name: first.competition,
                sportKey: team.sportKey,
                seasonId,
                // Never a live competition someone created with the same organiser text.
                status: "completed",
              },
              { filters: { scope: false } },
            );
            const mine = candidates.length
              ? await em.find(EntryRow, {
                  teamId: team.id as never,
                  competitionId: { $in: candidates.map((x) => x.id as string) as never[] },
                })
              : [];
            let c = candidates.find((x) => mine.some((e) => e.competitionId === x.id)) ?? null;
            const entries = new Map<string, Entry>();
            if (!c) {
              c = em.create(CompetitionRow, {
                id: newPublicId("competition"),
                tenantId: a.tenantID as never,
                name: first.competition,
                format: "tournament",
                sportKey: team.sportKey,
                seasonId,
                ageGroup: team.ageGroup,
                organiser: IMPORT_ORGANISER,
                status: "completed",
                startsOn: starts[0]!.slice(0, 10),
                endsOn: starts[starts.length - 1]!.slice(0, 10),
                doubleRoundRobin: false,
                galaEvents: [],
                intervalDays: 7,
                durationMin: 90,
                venue: "TBC",
                createdBy: a.userID as never,
                updatedAt: now,
              });
            } else {
              for (const e of await em.find(EntryRow, { competitionId: c.id as never }))
                entries.set(e.teamId ? `team:${e.teamId}` : `opp:${e.name.toLowerCase()}`, e);
              if (starts[0]!.slice(0, 10) < c.startsOn) c.startsOn = starts[0]!.slice(0, 10);
              if (!c.endsOn || starts[starts.length - 1]!.slice(0, 10) > c.endsOn)
                c.endsOn = starts[starts.length - 1]!.slice(0, 10);
              c.updatedAt = now;
            }
            const entryFor = (key: string, name: string, teamId: string | null) => {
              let e = entries.get(key);
              if (!e) {
                e = em.create(EntryRow, {
                  id: newPublicId("competitionEntry"),
                  tenantId: a.tenantID as never,
                  competitionId: c!.id as never,
                  name,
                  teamId: teamId as never,
                  seed: entries.size + 1,
                  groupName: null,
                  withdrawnAt: null,
                });
                entries.set(key, e);
              }
              return e;
            };
            const ours = entryFor(`team:${team.id}`, team.name, team.id as string);
            const taken = await em.count(FixtureRow, { competitionId: c.id as never });
            let round = taken;
            for (const r of [...rows].sort((x, y) => x.startsAt.localeCompare(y.startsAt))) {
              const opp = entryFor(`opp:${r.opponent.toLowerCase()}`, r.opponent, null);
              const home = r.homeAway === "home" ? ours : opp;
              const away = r.homeAway === "home" ? opp : ours;
              round += 1;
              const f = em.create(FixtureRow, {
                id: newPublicId("fixture"),
                tenantId: a.tenantID as never,
                competitionId: c.id as never,
                round,
                roundLabel: `Match ${round}`,
                homeEntryId: home.id as never,
                awayEntryId: away.id as never,
                teamId: team.id as never,
                startsAt: new Date(r.startsAt),
                endsAt: new Date(r.endsAt),
                venue: r.venue || "TBC",
                eventId: null,
                lineupId: null,
                status: "completed",
                result: {
                  kind: "score",
                  home: r.homeAway === "home" ? r.ourScore : r.theirScore,
                  away: r.homeAway === "home" ? r.theirScore : r.ourScore,
                  decider: null,
                },
                scorers: [],
                swims: [],
                pbKeys: [],
                galaFed: [],
                version: 1,
                resultEnteredBy: a.userID as never,
                resultEnteredAt: now,
              });
              out.push({ id: f.id as string, competitionId: c.id as string });
            }
          }
          await em.flush();
          return { created: out, loadedMeanwhile: skipped };
        });
        // Every row was loaded by another import between the first read and this write: nothing is
        // written, the answer says so (no audit line for an import that changed nothing).
        if (!created.length)
          return {
            ...wire,
            valid: 0,
            existing: wire.existing + loadedMeanwhile,
            dryRun: false,
            created: [],
          };
        // Ids-only live change so open tables refresh; no `fixture-changed` (see the header).
        for (const id of new Set(created.map((c) => c.competitionId)))
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, rootOf(a.grantedPaths), "competition", id, "update"),
            ),
          );
        await recordAudit(a, a.tenantID, {
          action: "competition.saved",
          scopePath: rootOf(a.grantedPaths),
          target: {
            type: "competition",
            id: created[0]!.competitionId,
            label: `${created.length} past matches imported`,
          },
          changes: [
            { field: "source", after: "past_matches_import", class: "internal" },
            { field: "created", after: created.length, class: "internal" },
            { field: "skippedExisting", after: wire.existing + loadedMeanwhile, class: "internal" },
            { field: "rows", after: report.total, class: "internal" },
          ],
          idempotencyKey: req.idempotencyKey,
        });
        return {
          ...wire,
          valid: created.length,
          existing: wire.existing + loadedMeanwhile,
          dryRun: false,
          created: created.map((c) => c.id),
        };
      };
      return req.dryRun
        ? run()
        : idempotent(
            idempotencyStore,
            {
              tenant: a.tenantID,
              actor: idempotencyActor(a),
              op: "importPastMatches",
              key: req.idempotencyKey,
            },
            run,
          );
    }),
);
