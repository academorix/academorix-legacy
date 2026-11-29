import { PageState } from "@/components/platform/page-states";
import type { SeasonStatus } from "@academorix/domain";
import { useUpdate, type HttpError } from "@refinedev/core";
import { useMemo } from "react";
import { useT } from "@/components/i18n/i18n";
import { useNavigate } from "react-router";

import { ResourceKpis } from "@/components/platform";

import {
  bulkConfirm,
  ResourcePageHeader,
  ResourceTable,
  runBulk,
  useResource,
  type BulkAction,
  type ResourceColumn,
} from "./crud";
import { formatDate } from "./format";
import { useSeasonList } from "./refine";
import { RegistrationChip, SeasonChip, ViewOnlyNote } from "./structure-kit";
import { SeasonTimeline } from "./settings-r178/season-timeline";

type SeasonRow = NonNullable<ReturnType<typeof useSeasonList>["data"]>["seasons"][number];

function useColumns(): readonly ResourceColumn<SeasonRow>[] {
  const t = useT();
  return useMemo(
    () => [
      {
        id: "name",
        header: t("console.athletes.rosters.season"),
        isPrimary: true,
        sortable: true,
        card: "subtitle",
        value: (r) => r.season.name,
        cell: (r) => (
          <span>
            <span className="block font-semibold">{r.season.name}</span>
            <span className="type-small text-muted">{r.organizationName}</span>
          </span>
        ),
      },
      {
        id: "status",
        header: t("console.goals.fact.status"),
        sortable: true,
        card: "field",
        value: (r) => r.season.status,
        cell: (r) => <SeasonChip status={r.season.status} />,
      },
      {
        id: "dates",
        header: t("console.seasons.dates"),
        sortable: true,
        card: "field",
        value: (r) => `${r.season.startsOn}–${r.season.endsOn}`,
        cell: (r) => (
          <span className="type-data type-small">
            {formatDate(r.season.startsOn)} – {formatDate(r.season.endsOn)}
          </span>
        ),
      },
      {
        id: "registration",
        header: t("console.enrollment.leads.registration"),
        card: "field",
        value: (r) => r.registration,
        cell: (r) => (
          <span className="flex items-center gap-2">
            <RegistrationChip state={r.registration} />
            {r.windowCount ? (
              <span className="type-small text-muted">
                {r.windowCount} window{r.windowCount === 1 ? "" : "s"}
              </span>
            ) : null}
          </span>
        ),
      },
      {
        id: "teams",
        header: t("console.analytics.coach.teams"),
        align: "end",
        sortable: true,
        card: "field",
        value: (r) => r.teamCount,
        cell: (r) => <span className="type-data text-end">{r.teamCount}</span>,
      },
      {
        id: "athletes",
        header: t("console.athletes.list.title"),
        align: "end",
        sortable: true,
        card: "field",
        value: (r) => r.athleteCount,
        cell: (r) => <span className="type-data text-end">{r.athleteCount}</span>,
      },
    ],
    [t],
  );
}

/** All seasons. "New season" is the stepped focus flow at /seasons/new (routes/seasons.tsx). */
export function SeasonsView() {
  const columns = useColumns();
  const t = useT();
  const q = useSeasonList();
  const navigate = useNavigate();
  const data = q.data;

  const resource = useResource<SeasonRow>({
    noun: "season",
    plural: "seasons",
    module: "M1",
    list: { ...q, data: data?.seasons },
  });

  // Bulk moves follow the season machine one step: close an active season, archive a closed one.
  // Activating stays on the season page (one active season per organization). The server re-checks.
  const update = useUpdate<{ name: string; status: SeasonStatus }, HttpError>();
  const move = (from: SeasonStatus, to: SeasonStatus, label: string): BulkAction<SeasonRow> => ({
    id: to,
    label,
    tone: "danger",
    confirm: (rows) =>
      bulkConfirm(t, label, rows.filter((r) => r.season.status === from).length, "danger"),
    onAction: (rows) =>
      runBulk(
        t,
        rows,
        (r) =>
          update.mutateAsync({
            resource: "seasons",
            id: r.season.id,
            values: { status: to },
            successNotification: false,
            errorNotification: false,
          }),
        { applies: (r) => r.season.status === from },
      ),
  });
  const bulkActions: readonly BulkAction<SeasonRow>[] = data?.canManage
    ? [
        move("active", "closed", t("console.seasonDetail.action.closed")),
        move("closed", "archived", t("console.seasonDetail.action.archived")),
      ]
    : [];

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={data?.seasons.length}
        description={t("console.seasons.description")}
        help="seasons"
        module="M1"
        primary={
          data?.canManage
            ? {
                label: t("console.seasons.new"),
                module: "M1",
                onPress: () => void navigate("/academy/seasons/new"),
              }
            : undefined
        }
        secondary={data && !data.canManage ? <ViewOnlyNote /> : undefined}
        status="live"
        title={t("console.seasons.title")}
      />
      <PageState
        error={q.error}
        isPending={!data}
        label={t("console.common.loading.seasons")}
        onRetry={() => void q.refetch()}
        rows={5}
      >
        {data ? (
          <>
            <ResourceKpis
              items={[
                { id: "total", label: t("console.seasons.kpi.total"), value: (r) => r.length },
                {
                  id: "active",
                  label: t("console.seasons.kpi.active"),
                  value: (r) => r.filter((x) => x.season.status === "active").length,
                },
                {
                  id: "upcoming",
                  label: t("console.seasons.kpi.upcoming"),
                  value: (r) => r.filter((x) => x.season.status === "upcoming").length,
                },
                {
                  id: "open",
                  label: t("console.seasons.kpi.registrationOpen"),
                  value: (r) => r.filter((x) => x.registration === "open").length,
                },
                {
                  id: "full",
                  label: t("console.seasons.kpi.registrationFull"),
                  warn: "warning",
                  value: (r) => r.filter((x) => x.registration === "full").length,
                },
              ]}
              label={t("console.seasons.kpi.label")}
              rows={resource.rows}
            />
            <SeasonTimeline
              rows={data.seasons.map((r) => ({
                id: r.season.id,
                name: r.season.name,
                status: r.season.status,
                startsOn: r.season.startsOn,
                endsOn: r.season.endsOn,
                organizationName: r.organizationName,
              }))}
            />
            <ResourceTable
              ariaLabel={t("console.seasons.title")}
              bulkActions={bulkActions}
              columns={columns}
              csvFilename="seasons"
              empty={{
                title: t("console.seasons.noSeasonsYet"),
                description: t("console.seasons.createTheFirstSeasonTo"),
              }}
              displayId={(r) => r.season.id}
              getRowId={(r) => r.season.id}
              resource={resource}
              onView={(r) => void navigate(`/academy/seasons/${r.season.id}`)}
            />
          </>
        ) : null}
      </PageState>
    </div>
  );
}
