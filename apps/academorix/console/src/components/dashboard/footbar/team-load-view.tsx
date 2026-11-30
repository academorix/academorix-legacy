import { EmptyState } from "@/components/platform/empty-state";
import type { TeamLoadReport } from "@academorix/api";
import { useAdminTeams, useTeamLoad } from "@academorix/api/react";
import { WEARABLE_PROVIDERS, type Id } from "@academorix/domain";

import { useMemo, useState } from "react";
import { Link } from "react-router";

import { SummaryTable } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { formatShortDate } from "../format";
import { ErrorNote, PageHeader, Panel, RowsSkeleton } from "../ui";
import { WeeklyMiniBars } from "./charts";
import { ConnectionChip } from "./chips";
import { useUnitFormat } from "./use-units";
import { TeamCombobox } from "../pickers";
import { ViewSegment } from "../layout";

/*
 * /development/team-load — Footbar load per player for one team over 4 / 6 / 8 weeks.
 * Teams offered are those whose sport the provider declares (WEARABLE_PROVIDERS), never
 * a hard-coded sport name. Players without a connection still list (zeros), so the
 * "3 of 16 connected" count reads against the whole roster.
 */

const PROVIDER = WEARABLE_PROVIDERS.footbar;
const WEEK_OPTIONS = [4, 6, 8] as const;

export function TeamLoadView() {
  const t = useT();
  const teams = useAdminTeams();
  const options = useMemo(
    () =>
      (teams.data ?? [])
        .filter((x) => x.team.status === "active" && PROVIDER.sports.includes(x.team.sportKey))
        .map((x) => ({
          id: x.team.id,
          name: x.team.name,
          sportKey: x.team.sportKey,
          ageGroup: x.team.ageGroup,
          group: x.branchName,
        })),
    [teams.data],
  );
  const [teamId, setTeamId] = useState<Id<"team"> | null>(null);
  const [weeks, setWeeks] = useState<number>(6);
  // The first team is picked once the list loads (a guarded reset while rendering).
  if (!teamId && options[0]) setTeamId(options[0].id);

  const report = useTeamLoad(teamId ?? undefined, weeks);

  return (
    <div className="space-y-6">
      <PageHeader
        description={t("console.development.footbar.teamLoad.description", {
          provider: PROVIDER.label,
        })}
        title={t("console.development.footbar.teamLoad.title")}
      />
      <div className="flex flex-wrap items-end gap-4">
        <TeamCombobox
          className="w-full sm:w-64"
          clearable={false}
          isDisabled={!options.length}
          isLoading={teams.isPending}
          label={t("console.development.footbar.teamLoad.team")}
          teams={options}
          placeholder={
            teams.isPending
              ? t("console.development.footbar.teamLoad.loadingTeams")
              : t("console.development.footbar.teamLoad.pickTeam")
          }
          value={teamId}
          onChange={(k) => setTeamId((k as Id<"team"> | null) ?? null)}
        />
        <div className="flex flex-col gap-1">
          <span className="type-label text-muted" id="team-load-weeks">
            {t("console.development.footbar.teamLoad.weeks")}
          </span>
          <ViewSegment
            ariaLabel={t("console.development.footbar.teamLoad.weeks")}
            options={WEEK_OPTIONS.map((w) => ({ id: String(w), label: w }))}
            value={String(weeks)}
            onChange={(k) => setWeeks(Number(k))}
          />
        </div>
      </div>

      {teams.isError ? (
        <Panel title={t("console.development.footbar.teamLoad.title")}>
          <ErrorNote error={teams.error} onRetry={() => void teams.refetch()} />
        </Panel>
      ) : teams.data && !options.length ? (
        <Panel title={t("console.development.footbar.teamLoad.title")}>
          <EmptyState
            title={t("console.development.footbar.teamLoad.noTeams")}
            why={t("console.development.footbar.teamLoad.noTeamsBody", {
              provider: PROVIDER.label,
              count: PROVIDER.sports.length,
            })}
          />
        </Panel>
      ) : report.isError ? (
        <Panel title={t("console.development.footbar.teamLoad.title")}>
          <ErrorNote error={report.error} onRetry={() => void report.refetch()} />
        </Panel>
      ) : !report.data ? (
        <Panel title={t("console.development.footbar.teamLoad.title")}>
          <RowsSkeleton label={t("console.development.footbar.teamLoad.loading")} rows={8} />
        </Panel>
      ) : (
        <LoadTable report={report.data} />
      )}
    </div>
  );
}

function LoadTable({ report: r }: { report: TeamLoadReport }) {
  const { formatDistance, formatSpeed } = useUnitFormat();
  const rows = useMemo(
    () =>
      [...r.rows].sort(
        (a, b) =>
          Number(b.connection === "connected") - Number(a.connection === "connected") ||
          b.distanceM - a.distanceM ||
          a.athleteName.localeCompare(b.athleteName),
      ),
    [r.rows],
  );
  const t = useT();
  const first = r.weekStarts[0];
  return (
    <Panel
      bodyClassName="px-0 pb-0"
      description={
        <span className="tabular-nums">
          {t("console.development.footbar.teamLoad.summary", {
            connected: r.connectedCount,
            roster: r.rosterCount,
            weeks: r.weeks,
          })}
          {first
            ? t("console.development.footbar.teamLoad.fromDate", { date: formatShortDate(first) })
            : ""}
        </span>
      }
      title={r.teamName}
    >
      {rows.length === 0 ? (
        <EmptyState title={t("console.development.footbar.teamLoad.noPlayers")} />
      ) : (
        <SummaryTable
          caption={t("console.development.footbar.teamLoad.caption", {
            team: r.teamName,
            weeks: r.weeks,
          })}
          columns={[
            {
              id: "player",
              header: t("console.development.footbar.teamLoad.colPlayer"),
              cell: (p) => (
                <>
                  <Link
                    className="font-medium underline-offset-4 hover:underline"
                    to={`/people/athletes/${p.athleteId}`}
                  >
                    {p.athleteName}
                  </Link>
                  <span className="mt-1 block">
                    <ConnectionChip status={p.connection} />
                  </span>
                </>
              ),
            },
            {
              id: "sessions",
              header: t("console.development.footbar.teamLoad.colSessions"),
              align: "end",
              cell: (p) => p.sessions,
            },
            {
              id: "distance",
              header: t("console.development.footbar.teamLoad.colDistance"),
              align: "end",
              cell: (p) => (p.sessions === 0 ? "—" : formatDistance(p.distanceM)),
            },
            {
              id: "hsr",
              header: "HSR+",
              align: "end",
              cell: (p) => (p.sessions === 0 ? "—" : formatDistance(p.hsrPlusM)),
            },
            {
              id: "sprints",
              header: t("console.development.footbar.teamLoad.colSprints"),
              align: "end",
              cell: (p) => (p.sessions === 0 ? "—" : p.sprints),
            },
            {
              id: "maxSpeed",
              header: t("console.development.footbar.teamLoad.colMaxSpeed"),
              align: "end",
              cell: (p) => formatSpeed(p.maxSprintSpeedMps),
            },
            {
              id: "weekly",
              header: t("console.development.footbar.teamLoad.colWeekly"),
              cell: (p) =>
                p.sessions === 0 ? (
                  <span className="text-muted">—</span>
                ) : (
                  <WeeklyMiniBars weeks={p.weekly} />
                ),
            },
          ]}
          getRowId={(p) => p.athleteId}
          minWidth={760}
          rows={rows}
        />
      )}
    </Panel>
  );
}
