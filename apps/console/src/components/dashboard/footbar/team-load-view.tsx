import type { TeamLoadReport } from "@academorix/api";
import { useAdminTeams, useTeamLoad } from "@academorix/api/react";
import { WEARABLE_PROVIDERS, type Id } from "@academorix/domain";

import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";

import { useT } from "@/lib/i18n";

import { formatShortDate } from "../format";
import { EmptyNote, ErrorNote, PageHeader, Panel, RowsSkeleton } from "../ui";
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
  useEffect(() => {
    if (!teamId && options[0]) setTeamId(options[0].id);
  }, [options, teamId]);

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
          <EmptyNote title={t("console.development.footbar.teamLoad.noTeams")}>
            {t("console.development.footbar.teamLoad.noTeamsBody", {
              provider: PROVIDER.label,
              count: PROVIDER.sports.length,
            })}
          </EmptyNote>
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
        <EmptyNote title={t("console.development.footbar.teamLoad.noPlayers")} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <caption className="sr-only">
              {t("console.development.footbar.teamLoad.caption", {
                team: r.teamName,
                weeks: r.weeks,
              })}
            </caption>
            <thead>
              <tr className="type-label border-t border-separator text-muted">
                <th className="px-4 py-2 text-start font-semibold" scope="col">
                  {t("console.development.footbar.teamLoad.colPlayer")}
                </th>
                <th className="px-2 py-2 text-end font-semibold" scope="col">
                  {t("console.development.footbar.teamLoad.colSessions")}
                </th>
                <th className="px-2 py-2 text-end font-semibold" scope="col">
                  {t("console.development.footbar.teamLoad.colDistance")}
                </th>
                <th className="px-2 py-2 text-end font-semibold" scope="col">
                  HSR+
                </th>
                <th className="px-2 py-2 text-end font-semibold" scope="col">
                  {t("console.development.footbar.teamLoad.colSprints")}
                </th>
                <th className="px-2 py-2 text-end font-semibold" scope="col">
                  {t("console.development.footbar.teamLoad.colMaxSpeed")}
                </th>
                <th className="px-4 py-2 text-start font-semibold" scope="col">
                  {t("console.development.footbar.teamLoad.colWeekly")}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const none = p.sessions === 0;
                return (
                  <tr key={p.athleteId} className="border-t border-separator">
                    <th className="px-4 py-2.5 text-start font-normal" scope="row">
                      <Link
                        className="font-medium underline-offset-4 hover:underline"
                        to={`/athletes/${p.athleteId}`}
                      >
                        {p.athleteName}
                      </Link>
                      <span className="mt-1 block">
                        <ConnectionChip status={p.connection} />
                      </span>
                    </th>
                    <td className="px-2 py-2.5 text-end tabular-nums">{p.sessions}</td>
                    <td className="px-2 py-2.5 text-end tabular-nums">
                      {none ? "—" : formatDistance(p.distanceM)}
                    </td>
                    <td className="px-2 py-2.5 text-end tabular-nums">
                      {none ? "—" : formatDistance(p.hsrPlusM)}
                    </td>
                    <td className="px-2 py-2.5 text-end tabular-nums">{none ? "—" : p.sprints}</td>
                    <td className="px-2 py-2.5 text-end tabular-nums">
                      {formatSpeed(p.maxSprintSpeedMps)}
                    </td>
                    <td className="px-4 py-2.5">
                      {none ? (
                        <span className="text-muted">—</span>
                      ) : (
                        <WeeklyMiniBars weeks={p.weekly} />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
