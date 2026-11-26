import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform";
import type { CompetitionDetail } from "@academorix/api";
import { useArchiveCompetition, useCompetition, useCompetitions } from "@academorix/api/react";
import { COMPETITION_FORMAT_LABEL, type Id } from "@academorix/domain";
import { Plus } from "@gravity-ui/icons";
import { Button, Card, Chip } from "@heroui/react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";

import { KpiStrip, MetricKpi } from "../analytics";
import { ResourceDrawer, RouteDrawer } from "../drawer";
import { ConfirmDialog } from "../crud/confirm-dialog";
import { formatDate } from "../format";
import { PageShell, PageTabs } from "../layout";
import { DetailSkeleton, ErrorNote } from "../ui";
import {
  bulkConfirm,
  ResourceTable,
  runBulk,
  useResource,
  type BulkAction,
  type ResourceColumn,
} from "../crud";
import { useT } from "@/lib/i18n";
import { formatLabel, sportLabel } from "../sports-labels";
import { Entries, Rounds } from "./fixtures-rounds";
import { Bracket, StandingsTable } from "./fixtures-standings";
import { whenLabel } from "./fixtures-kit";
import { MeetPanel } from "./meet-panel";
import { MeetTab } from "./meet-tab";
import { RoundsPanel } from "./rounds-panel";

/*
 * Competition
 *   /competition/competitions        competitions (league / cup / gala / tournament) · New competition
 *   /competition/competitions/new    stepped create (focus flow): details → teams → schedule → review
 *   /competition/competitions/:id    rounds, table / bracket, entries, meet (galas) (drawer xl)
 *   /competition/fixtures            fixtures & results (filters: competition, team, when)
 *   /competition/fixtures/:fixtureId fixture drawer: result entry (score + scorers, sets, gala swims), lineup, reschedule
 *   /competition/standings           tables with the sport's points rule and tie-breakers; cups as a bracket
 *   /competition/history             analytics & history (competition-history.tsx)
 * The old "/competition", "/competition/new" and "/competition/:id" redirect (lib/legacy-routes.ts).
 * Our fixtures are match events on the schedule; lineups come from Coach Studio.
 * This file holds the competitions list and its drawer; the rest lives in fixtures-* and meet-*
 * and is re-exported here so the barrel (index.ts) is unchanged.
 */

export { CompetitionCreateRoute } from "./fixtures-create-flow";
export { FixtureDetailRoute } from "./fixtures-drawer";
export { FixturesView } from "./fixtures-list";
export { StandingsView } from "./fixtures-standings";

// --- competitions list ---------------------------------------------------------------------------

export function CompetitionsView() {
  const t = useT();
  const q = useCompetitions();
  const navigate = useNavigate();
  const rows = q.data ?? [];
  // Loading → skeleton; failed → "—".
  const figure = (v: number | null) => (q.data ? v : q.isPending ? undefined : null);

  const list = useResource({
    noun: "competition",
    plural: "competitions",
    module: "M11",
    list: q,
  });
  const archive = useArchiveCompetition();
  // Archive finished competitions in one go; each row's `canManage` (the server's) decides.
  const archivable = (c: (typeof rows)[number]) => c.canManage && c.status !== "archived";
  const bulkActions: readonly BulkAction<(typeof rows)[number]>[] = rows.some((c) => c.canManage)
    ? [
        {
          id: "archive",
          label: t("console.rest.competition.archive"),
          confirm: (picked) =>
            bulkConfirm(t, t("console.rest.competition.archive"), picked.filter(archivable).length),
          onAction: (picked) =>
            runBulk(t, picked, (c) => archive.mutateAsync({ id: c.id }), {
              applies: archivable,
            }),
        },
      ]
    : [];

  const columns: readonly ResourceColumn<(typeof rows)[number]>[] = [
    {
      id: "name",
      header: t("console.rest.competition.col.competition"),
      isPrimary: true,
      minWidth: 200,
      value: (c) => c.name,
      cell: (c) => (
        <span>
          <span className="font-semibold">{c.name}</span>
          <span className="type-small block text-muted">
            {sportLabel(t, c.sportKey)} · {c.ageGroup} · {c.organiser}
          </span>
        </span>
      ),
    },
    {
      id: "format",
      header: t("console.rest.competition.col.format"),
      value: (c) => formatLabel(t, c.format, COMPETITION_FORMAT_LABEL[c.format]),
    },
    {
      id: "teams",
      header: t("console.rest.competition.col.ourTeams"),
      value: (c) => c.ourTeams.map((team) => team.name).join(", "),
    },
    {
      id: "played",
      header: t("console.rest.competition.col.played"),
      align: "end",
      value: (c) => `${c.played} / ${c.fixtures}`,
    },
    {
      id: "position",
      header: t("console.rest.competition.col.position"),
      align: "end",
      value: (c) => c.ourPosition ?? "—",
    },
    {
      id: "next",
      header: t("console.rest.competition.col.next"),
      minWidth: 180,
      value: (c) => (c.nextFixture ? whenLabel(c.nextFixture.startsAt) : null),
      cell: (c) =>
        c.nextFixture ? (
          <span className="type-small">
            {c.nextFixture.away
              ? t("console.rest.competition.versus", {
                  home: c.nextFixture.home.name,
                  away: c.nextFixture.away.name,
                })
              : c.nextFixture.roundLabel}
            <span className="block text-muted">{whenLabel(c.nextFixture.startsAt)}</span>
          </span>
        ) : (
          <span className="type-small text-muted">—</span>
        ),
    },
  ];

  return (
    <PageShell
      actions={
        <Button onPress={() => void navigate("new")}>
          <Plus aria-hidden className="size-4" />
          {t("console.rest.competition.new")}
        </Button>
      }
      description={t("console.rest.competition.listDescription")}
      title={t("console.rest.competition.title")}
      variant="list"
    >
      <div className="space-y-5">
        <KpiStrip label={t("console.rest.competition.figures")}>
          <MetricKpi
            label={t("console.rest.competition.kpi.active")}
            value={figure(rows.filter((c) => c.status === "active").length)}
          />
          <MetricKpi
            label={t("console.rest.competition.kpi.played")}
            value={figure(rows.reduce((n, c) => n + c.played, 0))}
          />
          <MetricKpi
            label={t("console.rest.competition.kpi.toPlay")}
            value={figure(rows.reduce((n, c) => n + c.fixtures - c.played, 0))}
          />
          <MetricKpi
            label={t("console.rest.competition.kpi.bestPosition")}
            value={figure(
              rows
                .map((c) => c.ourPosition)
                .filter((p): p is number => p !== null)
                .sort((a, b) => a - b)[0] ?? null,
            )}
          />
        </KpiStrip>
        <PageState
          error={q.error}
          isPending={q.isPending}
          label={t("console.rest.competition.loadingList")}
          onRetry={() => void q.refetch()}
        >
          {rows.length === 0 ? (
            <Card>
              <EmptyState title={t("console.rest.competition.empty")} />
            </Card>
          ) : (
            <ResourceTable
              ariaLabel={t("console.rest.competition.title")}
              columns={columns}
              csvFilename="competitions"
              empty={{ title: t("console.rest.competition.empty") }}
              getRowId={(c) => c.id}
              onView={(c) => void navigate(c.id)}
              resource={list}
              bulkActions={bulkActions}
            />
          )}
        </PageState>
      </div>
    </PageShell>
  );
}

// --- competition drawer --------------------------------------------------------------------------

export function CompetitionDetailRoute() {
  const t = useT();
  const { competitionId } = useParams();
  const q = useCompetition(competitionId as Id<"competition">);
  return (
    <RouteDrawer
      kind="competition"
      ariaLabel={t("console.rest.competition.col.competition")}
      size="xl"
    >
      {q.isError ? (
        <ResourceDrawer
          cancelLabel={t("console.rest.common.close")}
          title={t("console.rest.competition.col.competition")}
        >
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </ResourceDrawer>
      ) : q.isPending ? (
        <ResourceDrawer
          cancelLabel={t("console.rest.common.close")}
          title={t("console.rest.competition.col.competition")}
        >
          <DetailSkeleton label={t("console.rest.competition.loadingOne")} rows={8} />
        </ResourceDrawer>
      ) : (
        <CompetitionDetailBody d={q.data} />
      )}
    </RouteDrawer>
  );
}

function CompetitionDetailBody({ d }: { d: CompetitionDetail }) {
  const t = useT();
  const c = d.competition;
  const [tab, setTab] = useState<string>(d.standings ? "table" : "rounds");
  const archive = useArchiveCompetition();
  const [archiving, setArchiving] = useState(false);
  return (
    <ResourceDrawer
      secondary={
        c.canManage && c.status !== "archived"
          ? [
              {
                label: t("console.rest.competition.archive"),
                variant: "danger-soft",
                onPress: () => setArchiving(true),
              },
            ]
          : undefined
      }
      cancelLabel={t("console.rest.common.close")}
      meta={
        <>
          <Chip size="sm" variant="soft">
            <Chip.Label>{formatLabel(t, c.format, COMPETITION_FORMAT_LABEL[c.format])}</Chip.Label>
          </Chip>
          <Chip size="sm" variant="soft">
            <Chip.Label>{sportLabel(t, c.sportKey)}</Chip.Label>
          </Chip>
        </>
      }
      subtitle={`${c.organiser} · ${c.ageGroup} · ${t("console.rest.competition.from", { date: formatDate(c.startsOn) })}`}
      title={c.name}
    >
      <PageTabs
        ariaLabel={t("console.rest.competition.views")}
        value={tab}
        onChange={(k) => setTab(String(k))}
        tabs={[
          { id: "table", label: t("console.rest.competition.tab.table") },
          {
            id: "rounds",
            label:
              c.format === "cup"
                ? t("console.rest.competition.tab.bracket")
                : t("console.rest.competition.tab.rounds"),
          },
          { id: "entries", label: t("console.rest.competition.tab.entries") },
          // A gala is read from its format value, not from the sport's name.
          ...(c.format === "gala"
            ? [{ id: "meet", label: t("console.rest.competition.tab.meet") }]
            : []),
          // The order of play: meet days for a gala, rounds in order otherwise.
          { id: "order", label: t("console.rest.competition.tab.order") },
        ]}
      >
        {d.standings ? (
          <PageTabs.Panel className="pt-4" id="table">
            <StandingsTable d={d} />
          </PageTabs.Panel>
        ) : null}
        <PageTabs.Panel className="pt-4" id="rounds">
          {c.format === "cup" ? <Bracket d={d} /> : <Rounds d={d} />}
        </PageTabs.Panel>
        <PageTabs.Panel className="pt-4" id="entries">
          <Entries d={d} />
        </PageTabs.Panel>
        {c.format === "gala" ? (
          <PageTabs.Panel className="pt-4" id="meet">
            <MeetTab d={d} />
          </PageTabs.Panel>
        ) : null}
        <PageTabs.Panel className="pt-4" id="order">
          {c.format === "gala" ? <MeetPanel d={d} /> : <RoundsPanel d={d} />}
        </PageTabs.Panel>
      </PageTabs>
      <ConfirmDialog
        isOpen={archiving}
        spec={{
          title: t("console.rest.competition.archiveTitle", { name: c.name }),
          body: t("console.rest.competition.archiveBody"),
          confirmLabel: t("console.rest.competition.archive"),
        }}
        onConfirm={async () => {
          try {
            await archive.mutateAsync({ id: c.id });
            notify.success(t("console.rest.competition.archived"));
          } catch (e) {
            notify.apiError(e);
          }
        }}
        onOpenChange={setArchiving}
      />
    </ResourceDrawer>
  );
}
