import type { TeamLoadReport } from "@academorix/api";
import { useAdminTeams, useTeamLoad } from "@academorix/api/react";
import { WEARABLE_PROVIDERS, type Id } from "@academorix/domain";
import { Label, ListBox, Select, ToggleButton, ToggleButtonGroup } from "@heroui/react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";

import { formatShortDate } from "../format";
import { EmptyNote, ErrorNote, PageHeader, Panel, RowsSkeleton } from "../ui";
import { WeeklyMiniBars } from "./charts";
import { ConnectionChip } from "./chips";
import { formatDistance, formatSpeed } from "./units";

/*
 * /development/team-load — Footbar load per player for one team over 4 / 6 / 8 weeks.
 * Teams offered are those whose sport the provider declares (WEARABLE_PROVIDERS), never
 * a hard-coded sport name. Players without a connection still list (zeros), so the
 * "3 of 16 connected" count reads against the whole roster.
 */

const PROVIDER = WEARABLE_PROVIDERS.footbar;
const WEEK_OPTIONS = [4, 6, 8] as const;

export function TeamLoadView() {
  const teams = useAdminTeams();
  const options = useMemo(
    () =>
      (teams.data ?? [])
        .filter((t) => t.team.status === "active" && PROVIDER.sports.includes(t.team.sportKey))
        .map((t) => ({ id: t.team.id, label: t.team.name, branch: t.branchName })),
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
        description={`Load from ${PROVIDER.label} trackers per player. Only connected players have data.`}
        title="Team load"
      />
      <div className="flex flex-wrap items-end gap-4">
        <Select
          className="w-full sm:w-64"
          isDisabled={!options.length}
          placeholder={teams.isPending ? "Loading teams…" : "Pick a team"}
          value={teamId}
          onChange={(k) => setTeamId((k as Id<"team"> | null) ?? null)}
        >
          <Label>Team</Label>
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              {options.map((o) => (
                <ListBox.Item key={o.id} id={o.id} textValue={o.label}>
                  {o.label}
                  <span className="type-small ms-1 text-muted">· {o.branch}</span>
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
        <div className="flex flex-col gap-1">
          <span className="type-label text-muted" id="team-load-weeks">
            Weeks
          </span>
          <ToggleButtonGroup
            disallowEmptySelection
            aria-labelledby="team-load-weeks"
            selectedKeys={new Set([String(weeks)])}
            selectionMode="single"
            size="sm"
            onSelectionChange={(keys) => {
              const k = [...keys][0];
              if (k !== undefined) setWeeks(Number(k));
            }}
          >
            {WEEK_OPTIONS.map((w) => (
              <ToggleButton key={w} className="tabular-nums" id={String(w)}>
                {w}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        </div>
      </div>

      {teams.isError ? (
        <Panel title="Team load">
          <ErrorNote error={teams.error} onRetry={() => void teams.refetch()} />
        </Panel>
      ) : teams.data && !options.length ? (
        <Panel title="Team load">
          <EmptyNote title="No teams for Footbar">
            {PROVIDER.label} is available to{" "}
            {PROVIDER.sports.length === 1 ? "one sport" : `${PROVIDER.sports.length} sports`} —
            there are no active teams in {PROVIDER.sports.length === 1 ? "it" : "them"} yet.
          </EmptyNote>
        </Panel>
      ) : report.isError ? (
        <Panel title="Team load">
          <ErrorNote error={report.error} onRetry={() => void report.refetch()} />
        </Panel>
      ) : !report.data ? (
        <Panel title="Team load">
          <RowsSkeleton label="Loading team load" rows={8} />
        </Panel>
      ) : (
        <LoadTable report={report.data} />
      )}
    </div>
  );
}

function LoadTable({ report: r }: { report: TeamLoadReport }) {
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
  const first = r.weekStarts[0];
  return (
    <Panel
      bodyClassName="px-0 pb-0"
      description={
        <span className="tabular-nums">
          {r.connectedCount} of {r.rosterCount} players connected · last {r.weeks} weeks
          {first ? ` (from ${formatShortDate(first)})` : ""}
        </span>
      }
      title={r.teamName}
    >
      {rows.length === 0 ? (
        <EmptyNote title="No players on this roster" />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <caption className="sr-only">
              Footbar load for {r.teamName}, last {r.weeks} weeks
            </caption>
            <thead>
              <tr className="type-label border-t border-separator text-muted">
                <th className="px-4 py-2 text-start font-semibold" scope="col">
                  Player
                </th>
                <th className="px-2 py-2 text-end font-semibold" scope="col">
                  Sessions
                </th>
                <th className="px-2 py-2 text-end font-semibold" scope="col">
                  Distance
                </th>
                <th className="px-2 py-2 text-end font-semibold" scope="col">
                  HSR+
                </th>
                <th className="px-2 py-2 text-end font-semibold" scope="col">
                  Sprints
                </th>
                <th className="px-2 py-2 text-end font-semibold" scope="col">
                  Max speed
                </th>
                <th className="px-4 py-2 text-start font-semibold" scope="col">
                  Weekly distance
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
