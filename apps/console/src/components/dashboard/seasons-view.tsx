import { useMemo } from "react";
import { useT } from "@/lib/i18n";
import { Plus } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useNavigate } from "react-router";

import { ResourceTable, useResource, type ResourceColumn } from "./crud";
import { formatDate } from "./format";
import { useSeasonList } from "./refine";
import { RegistrationChip, SeasonChip, ViewOnlyNote } from "./structure-kit";
import { ErrorNote, PageHeader, Panel, RowsSkeleton } from "./ui";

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
          <span className="type-data text-sm">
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
  const active = data?.seasons.filter((s) => s.season.status === "active") ?? [];

  const resource = useResource<SeasonRow>({
    noun: "season",
    plural: "seasons",
    module: "M1",
    list: { ...q, data: data?.seasons },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          data?.canManage ? (
            <Button onPress={() => void navigate("/seasons/new")}>
              <Plus aria-hidden className="size-4" />
              {t("console.flows.m1.newSeason")}
            </Button>
          ) : data ? (
            <ViewOnlyNote />
          ) : null
        }
        description={
          data ? (
            <span className="type-data">
              {data.seasons.length} seasons · active:{" "}
              {active.map((s) => `${s.season.name} (${s.organizationName})`).join(", ") || "none"}
            </span>
          ) : (
            "Seasons, registration windows and age cut-offs"
          )
        }
        help="seasons"
        title={t("console.settings.specs.seasons.manageTitle")}
      />

      <Panel
        bodyClassName="px-0 pb-0"
        description={t("console.seasons.upcomingActiveClosedArchivedOne")}
        title={t("console.seasons.allSeasons")}
      >
        {q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : !data ? (
          <div className="px-4 pb-4">
            <RowsSkeleton label={t("console.common.loading.seasons")} rows={5} />
          </div>
        ) : (
          <ResourceTable
            ariaLabel={t("console.settings.specs.seasons.manageTitle")}
            columns={columns}
            csvFilename="seasons"
            empty={{
              title: t("console.seasons.noSeasonsYet"),
              description: t("console.seasons.createTheFirstSeasonTo"),
            }}
            getRowId={(r) => r.season.id}
            resource={resource}
            selectable={false}
            onView={(r) => void navigate(`/seasons/${r.season.id}`)}
          />
        )}
      </Panel>
    </div>
  );
}
