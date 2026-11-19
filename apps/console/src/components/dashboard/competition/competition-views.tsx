import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform";
import type {
  CompetitionDetail,
  FixtureDetail,
  FixtureView,
  StandingRowView,
} from "@academorix/api";
import {
  useAddCompetitionEntry,
  useAdminTeams,
  useArchiveCompetition,
  useCancelFixture,
  useCompetition,
  useCompetitions,
  useCreateCompetition,
  useEnterFixtureResult,
  useWithdrawCompetitionEntry,
  useFixture,
  useFixtures,
  useSessionStudio,
} from "@academorix/api/react";
import {
  COMPETITION_FORMAT_LABEL,
  GALA_EVENTS,
  MAX_GROUPS,
  REGISTRY_SPORTS,
  sport,
  type CompetitionFormat,
  type FixtureResult,
  type GalaSwim,
  type Id,
  type SportKey,
} from "@academorix/domain";
import {
  ArrowUpRightFromSquare,
  Ban,
  CircleCheck,
  CircleMinus,
  CircleXmark,
  Clock,
  Plus,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { StatusChip } from "@/components/platform/status";
import { Button, Card, Chip, Description, Input, Label, TextField } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { FocusModeButton, FocusModeShell, fixtureDayFocus } from "@/components/platform/focus-mode";
import { SummaryTable } from "@/components/platform/summary-table";
import { KpiStrip, MetricKpi } from "../analytics";
import {
  DrawerFacts,
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  RouteOverlayForm,
} from "../drawer";
import { ConfirmDialog } from "../crud/confirm-dialog";
import { CreateFlow, defineCreateFlow } from "../flows";
import { ALL, FilterSelect } from "../filters";
import { formatDate, formatTime } from "../format";
import { PageShell, PageTabs, ViewSegment } from "../layout";
import { DetailSkeleton, ErrorNote } from "../ui";
import { PickSelect } from "../development/kit";
import {
  bulkConfirm,
  ResourceTable,
  runBulk,
  useResource,
  type BulkAction,
  type ResourceColumn,
} from "../crud";
import { useT } from "@/lib/i18n";
import { useAllOfLevel } from "@academorix/tenancy";
import { useNow } from "@/lib/use-now";
import { MeetPanel } from "./meet-panel";
import { RoundsPanel } from "./rounds-panel";
import { academyToday } from "../datetime";

/*
 * Competition
 *   /competition/competitions        competitions (league / cup / gala / tournament) · New competition
 *   /competition/competitions/new    stepped create (focus flow): details → teams → schedule → review
 *   /competition/competitions/:id    rounds, table / bracket, entries (drawer xl)
 *   /competition/fixtures            fixtures & results (filters: competition, team, when)
 *   /competition/fixtures/:fixtureId fixture drawer: result entry (score + scorers, sets, gala swims), lineup
 *   /competition/standings           tables with the sport's points rule and tie-breakers; cups as a bracket
 *   /competition/history             analytics & history (competition-history.tsx)
 * The old "/competition", "/competition/new" and "/competition/:id" redirect (lib/legacy-routes.ts).
 * Our fixtures are match events on the schedule; lineups come from Coach Studio.
 */

const whenLabel = (iso: string) => `${formatDate(iso.slice(0, 10))} · ${formatTime(iso)}`;

/** A fixture's state or result: tone + icon + word, never colour alone (S7). */
function OutcomeChip({ f }: { f: Pick<FixtureView, "outcome" | "status"> }) {
  const t = useT();
  if (f.status === "cancelled")
    return <StatusChip icon={Ban} label={t("console.rest.competition.cancelled")} tone="default" />;
  if (f.status === "postponed")
    return (
      <StatusChip icon={Clock} label={t("console.rest.competition.postponed")} tone="warning" />
    );
  if (!f.outcome) return null;
  if (f.outcome === "win")
    return (
      <StatusChip
        icon={CircleCheck}
        label={t("console.rest.competition.outcome.win")}
        tone="success"
      />
    );
  if (f.outcome === "loss")
    return (
      <StatusChip
        icon={CircleXmark}
        label={t("console.rest.competition.outcome.loss")}
        tone="danger"
      />
    );
  return (
    <StatusChip
      icon={CircleMinus}
      label={t("console.rest.competition.outcome.draw")}
      tone="default"
    />
  );
}

function Side({ name, ours, withdrawn }: { name: string; ours: boolean; withdrawn?: boolean }) {
  const t = useT();
  return (
    <span className={clsx(ours && "font-semibold", withdrawn && "text-muted")}>
      {name}
      {withdrawn ? ` · ${t("console.rest.competition.withdrawn")}` : null}
    </span>
  );
}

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
            {sport(c.sportKey).name} · {c.ageGroup} · {c.organiser}
          </span>
        </span>
      ),
    },
    {
      id: "format",
      header: t("console.rest.competition.col.format"),
      value: (c) => COMPETITION_FORMAT_LABEL[c.format],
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
            <Chip.Label>{COMPETITION_FORMAT_LABEL[c.format]}</Chip.Label>
          </Chip>
          <Chip size="sm" variant="soft">
            <Chip.Label>{sport(c.sportKey).name}</Chip.Label>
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
          ...(c.format === "gala"
            ? [{ id: "meet", label: t("console.rest.competition.tab.meet") }]
            : [{ id: "order", label: t("console.rest.competition.tab.order") }]),
          { id: "entries", label: t("console.rest.competition.tab.entries") },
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
        <PageTabs.Panel className="pt-4" id={c.format === "gala" ? "meet" : "order"}>
          {c.format === "gala" ? <MeetPanel d={d} /> : <RoundsPanel d={d} />}
        </PageTabs.Panel>
        <PageTabs.Panel className="pt-4" id="entries">
          <Entries d={d} />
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

/** Entries; managers add one to a running league / tournament / gala, or withdraw one. */
function Entries({ d }: { d: CompetitionDetail }) {
  const t = useT();
  const c = d.competition;
  const add = useAddCompetitionEntry();
  const withdraw = useWithdrawCompetitionEntry();
  const [name, setName] = useState("");
  const [leaving, setLeaving] = useState<CompetitionDetail["entries"][number] | null>(null);
  const editable = c.canManage && c.status === "active" && c.format !== "cup";
  const submit = async () => {
    try {
      await add.mutateAsync({ id: c.id, name: name.trim(), teamId: null });
      setName("");
      notify.success(t("console.rest.competition.entryAdded"));
    } catch (e) {
      notify.apiError(e);
    }
  };
  return (
    <div className="space-y-4">
      <ul className="divide-y divide-separator">
        {d.entries.map((e) => (
          <li key={e.id} className="flex items-center gap-2 py-2 type-small">
            <span className="w-6 text-muted tabular-nums">{e.seed}</span>
            <span className="min-w-0 flex-1">
              <Side name={e.name} ours={e.ours} withdrawn={e.withdrawn} />
            </span>
            {e.ours ? (
              <Chip color="accent" size="sm" variant="soft">
                <Chip.Label>{t("console.rest.competition.ourTeam")}</Chip.Label>
              </Chip>
            ) : null}
            {editable && !e.withdrawn ? (
              <Button size="sm" variant="ghost" onPress={() => setLeaving(e)}>
                {t("console.rest.competition.withdraw")}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {editable ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (name.trim()) void submit();
          }}
        >
          <TextField className="min-w-0 flex-1" value={name} onChange={setName}>
            <Label>{t("console.rest.competition.entryName")}</Label>
            <Input />
            <Description>{t("console.rest.competition.addEntryHint")}</Description>
          </TextField>
          <Button
            isDisabled={!name.trim()}
            isPending={add.isPending}
            type="submit"
            variant="secondary"
          >
            <Plus aria-hidden />
            {t("console.rest.competition.addEntry")}
          </Button>
        </form>
      ) : null}
      <ConfirmDialog
        isOpen={leaving !== null}
        spec={
          leaving
            ? {
                title: t("console.rest.competition.withdrawTitle", { name: leaving.name }),
                body: t("console.rest.competition.withdrawBody"),
                confirmLabel: t("console.rest.competition.withdraw"),
              }
            : null
        }
        onConfirm={async () => {
          if (!leaving) return;
          try {
            await withdraw.mutateAsync({ id: c.id, entryId: leaving.id });
            notify.success(t("console.rest.competition.withdrawnToast"));
          } catch (e) {
            notify.apiError(e);
          }
        }}
        onOpenChange={(open) => !open && setLeaving(null)}
      />
    </div>
  );
}

function FixtureLine({ f }: { f: FixtureView }) {
  const t = useT();
  return (
    <Link
      className="flex flex-wrap items-center gap-2 rounded-control px-2 py-1.5 type-small hover:bg-surface-secondary"
      to={`/competition/fixtures/${f.id}`}
    >
      <span className="type-small w-36 shrink-0 text-muted">{whenLabel(f.startsAt)}</span>
      {f.away ? (
        <span className="min-w-0 flex-1">
          <Side name={f.home.name} ours={f.home.ours} />{" "}
          <span className="text-muted">{t("console.rest.competition.v")}</span>{" "}
          <Side name={f.away.name} ours={f.away.ours} />
        </span>
      ) : (
        <span className="min-w-0 flex-1">
          {f.format === "gala"
            ? `${f.roundLabel} · ${f.venue}`
            : t("console.rest.competition.withBye", { team: f.home.name })}
        </span>
      )}
      <span className="font-semibold tabular-nums">
        {f.scoreLabel ??
          (f.status === "completed" && f.format === "gala"
            ? t("console.rest.competition.resultsIn")
            : "")}
      </span>
      <OutcomeChip f={f} />
    </Link>
  );
}

function Rounds({ d }: { d: CompetitionDetail }) {
  return (
    <div className="space-y-4">
      {d.rounds.map((r) => (
        <section key={r.round} aria-label={r.label}>
          <h3 className="type-label mb-1 text-muted">{r.label}</h3>
          <div>
            {r.fixtures.map((f) => (
              <FixtureLine key={f.id} f={f} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function Bracket({ d }: { d: CompetitionDetail }) {
  const t = useT();
  return (
    <div className="space-y-3">
      {d.rules.decider ? (
        <p className="type-small text-muted">
          {t("console.rest.competition.decidedBy", { decider: d.rules.decider.toLowerCase() })}
        </p>
      ) : null}
      <div className="flex gap-4 overflow-x-auto pb-2">
        {d.rounds.map((r) => (
          <section key={r.round} aria-label={r.label} className="w-64 shrink-0 space-y-2">
            <h3 className="type-label text-muted">{r.label}</h3>
            {r.fixtures.map((f) => (
              <Link key={f.id} className="block" to={`/competition/fixtures/${f.id}`}>
                <Card className="space-y-1 p-3 type-small hover:bg-surface-secondary">
                  {[f.home, f.away].map((s, i) =>
                    s ? (
                      <p key={i} className="flex items-center justify-between gap-2">
                        <Side name={s.name} ours={s.ours} />
                        {f.result?.kind === "score" ? (
                          <span className="tabular-nums">
                            {i === 0 ? f.result.home : f.result.away}
                          </span>
                        ) : null}
                      </p>
                    ) : (
                      <p key={i} className="type-small text-muted">
                        {t("console.rest.competition.bye")}
                      </p>
                    ),
                  )}
                  <p className="type-small text-muted">
                    {f.status === "completed"
                      ? (f.scoreLabel ?? t("console.rest.competition.through"))
                      : whenLabel(f.startsAt)}
                  </p>
                </Card>
              </Link>
            ))}
          </section>
        ))}
        {d.rounds.length < Math.log2(Math.max(2, d.entries.length)) ? (
          <section aria-label={t("console.rest.competition.laterRounds")} className="w-64 shrink-0">
            <h3 className="type-label text-muted">{t("console.rest.competition.nextRounds")}</h3>
            <p className="type-small mt-2 text-muted">
              {t("console.rest.competition.nextRoundsHint")}
            </p>
          </section>
        ) : null}
      </div>
    </div>
  );
}

function StandingsTable({ d }: { d: CompetitionDetail }) {
  const t = useT();
  const cfg = sport(d.competition.sportKey).competition;
  const rows = d.standings ?? [];
  const gala = d.competition.format === "gala";
  // A tournament's group stage: rows come grouped (A, B, …) with positions per group.
  const groupOf = new Map(d.entries.map((e) => [e.id as string, e.group]));
  const grouped = d.entries.some((e) => e.group);

  const columns = gala
    ? ([
        {
          id: "pos",
          header: "#",
          cell: (r: StandingRowView) => (
            <>
              {r.position}
              {r.tied ? "=" : ""}
            </>
          ),
        },
        {
          id: "team",
          header: t("console.rest.competition.col.team"),
          cell: (r: StandingRowView) => (
            <Side name={r.name} ours={r.ours} withdrawn={r.withdrawn} />
          ),
        },
        {
          id: "swims",
          header: t("console.rest.competition.col.swims"),
          align: "end" as const,
          cell: (r: StandingRowView) => r.played,
        },
        {
          id: "wins",
          header: t("console.rest.competition.col.wins"),
          align: "end" as const,
          cell: (r: StandingRowView) => r.firstPlaces,
        },
        {
          id: "pts",
          header: t("console.rest.competition.col.points"),
          align: "end" as const,
          cell: (r: StandingRowView) => <span className="font-semibold">{r.points}</span>,
        },
      ] as const)
    : ([
        ...(grouped
          ? [
              {
                id: "group" as const,
                header: t("console.rest.competition.col.group"),
                cell: (r: StandingRowView) => groupOf.get(r.entryId) ?? "—",
              },
            ]
          : []),
        {
          id: "pos",
          header: "#",
          cell: (r: StandingRowView) => (
            <>
              {r.position}
              {r.tied ? "=" : ""}
            </>
          ),
        },
        {
          id: "team",
          header: t("console.rest.competition.col.team"),
          cell: (r: StandingRowView) => (
            <Side name={r.name} ours={r.ours} withdrawn={r.withdrawn} />
          ),
        },
        {
          id: "p",
          header: t("console.rest.competition.col.p"),
          align: "end" as const,
          cell: (r: StandingRowView) => r.played,
        },
        {
          id: "w",
          header: t("console.rest.competition.outcome.win"),
          align: "end" as const,
          cell: (r: StandingRowView) => r.won,
        },
        ...(cfg.points.draw !== null
          ? [
              {
                id: "d" as const,
                header: t("console.rest.competition.outcome.draw"),
                align: "end" as const,
                cell: (r: StandingRowView) => r.drawn,
              },
            ]
          : []),
        {
          id: "l",
          header: t("console.rest.competition.outcome.loss"),
          align: "end" as const,
          cell: (r: StandingRowView) => r.lost,
        },
        {
          id: "for",
          header: cfg.forLabel,
          align: "end" as const,
          cell: (r: StandingRowView) => r.for,
        },
        {
          id: "against",
          header: cfg.againstLabel,
          align: "end" as const,
          cell: (r: StandingRowView) => r.against,
        },
        {
          id: "diff",
          header: "+/−",
          align: "end" as const,
          cell: (r: StandingRowView) => (r.diff > 0 ? `+${r.diff}` : r.diff),
        },
        {
          id: "pts",
          header: t("console.rest.competition.col.pts"),
          align: "end" as const,
          cell: (r: StandingRowView) => <span className="font-semibold">{r.points}</span>,
        },
        {
          id: "form",
          header: t("console.rest.competition.col.form"),
          cell: (r: StandingRowView) => (
            <span
              className="flex gap-0.5"
              aria-label={t("console.rest.competition.formOf", { form: r.form.join(" ") })}
            >
              {r.form.map((f, i) => (
                <span
                  key={i}
                  aria-hidden
                  className={clsx(
                    "flex size-5 items-center justify-center rounded-control text-[10px] font-semibold",
                    f === "W"
                      ? "bg-success/20 text-success"
                      : f === "L"
                        ? "bg-danger/15 text-danger"
                        : "bg-surface-secondary text-muted",
                  )}
                >
                  {f}
                </span>
              ))}
            </span>
          ),
        },
      ] as const);

  return (
    <div className="space-y-3">
      <p className="type-small text-muted">
        {d.rules.points}
        {d.rules.tieBreakers.length
          ? ` · ${t("console.rest.competition.ties", { rules: d.rules.tieBreakers.join(t("console.rest.competition.thenSeparator")) })}`
          : ""}
      </p>
      <SummaryTable
        caption={t("console.rest.competition.tableOf", { name: d.competition.name })}
        rows={rows}
        getRowId={(r) => r.entryId}
        columns={columns}
      />
    </div>
  );
}

// --- standings page ------------------------------------------------------------------------------

export function StandingsView() {
  const t = useT();
  const list = useCompetitions();
  const [params, setParams] = useSearchParams();
  const id = (params.get("competition") ??
    list.data?.find((c) => c.format !== "cup")?.id ??
    list.data?.[0]?.id ??
    null) as Id<"competition"> | null;
  const d = useCompetition(id);
  return (
    <PageShell
      description={t("console.rest.competition.standingsDescription")}
      title={t("console.rest.competition.standings")}
      variant="list"
    >
      <div className="space-y-5">
        {list.isError ? (
          <ErrorNote error={list.error} />
        ) : (
          <PickSelect
            className="w-full sm:w-80"
            label={t("console.rest.competition.col.competition")}
            options={(list.data ?? []).map((c) => ({
              id: c.id,
              label: `${c.name} · ${COMPETITION_FORMAT_LABEL[c.format]}`,
            }))}
            value={id}
            onChange={(v) => setParams({ competition: v }, { replace: true })}
          />
        )}
        <PageState
          error={d.error}
          isPending={!id || d.isPending}
          label={t("console.rest.competition.loadingTable")}
          onRetry={() => void d.refetch()}
          rows={6}
        >
          {d.data ? (
            d.data.standings ? (
              <StandingsTable d={d.data} />
            ) : (
              <Bracket d={d.data} />
            )
          ) : null}
        </PageState>
      </div>
    </PageShell>
  );
}

// --- fixtures page -------------------------------------------------------------------------------

export function FixturesView() {
  const t = useT();
  const allOf = useAllOfLevel();
  const [competition, setCompetition] = useState(ALL);
  const [team, setTeam] = useState(ALL);
  const [when, setWhen] = useState<"upcoming" | "results">("upcoming");
  const list = useCompetitions();
  const teams = useAdminTeams();
  const q = useFixtures({
    when,
    competitionId: competition === ALL ? undefined : (competition as Id<"competition">),
    teamId: team === ALL ? undefined : (team as Id<"team">),
    oursOnly: false,
  });
  const navigate = useNavigate();
  const [focus, setFocus] = useState(false);

  const rows = q.data ?? [];
  const resource = useResource({
    noun: "fixture",
    plural: "fixtures",
    module: "M11",
    list: q,
  });

  const columns: readonly ResourceColumn<(typeof rows)[number]>[] = [
    {
      id: "fixture",
      header: t("console.rest.competition.fixture"),
      isPrimary: true,
      minWidth: 180,
      value: (f) => (f.away ? `${f.home.name} v ${f.away.name}` : f.roundLabel),
      cell: (f) =>
        f.away ? (
          <>
            <Side name={f.home.name} ours={f.home.ours} />{" "}
            <span className="text-muted">{t("console.rest.competition.v")}</span>{" "}
            <Side name={f.away.name} ours={f.away.ours} />
          </>
        ) : (
          <span className="font-semibold">{f.roundLabel}</span>
        ),
    },
    {
      id: "competition",
      header: t("console.rest.competition.col.competition"),
      minWidth: 160,
      value: (f) => f.competitionName,
      cell: (f) => (
        <span>
          {f.competitionName}
          <span className="type-small block text-muted">{f.roundLabel}</span>
        </span>
      ),
    },
    {
      id: "when",
      header: t("console.rest.competition.col.when"),
      minWidth: 140,
      value: (f) => f.startsAt,
      cell: (f) => whenLabel(f.startsAt),
    },
    {
      id: "venue",
      header: t("console.rest.competition.col.venue"),
      minWidth: 120,
      value: (f) => f.venue,
      cell: (f) => <span className="type-small">{f.venue}</span>,
    },
    {
      id: "result",
      header: t("console.rest.competition.col.result"),
      minWidth: 140,
      value: (f) => f.scoreLabel ?? "",
      cell: (f) => (
        <span className="flex items-center gap-2">
          <span className="font-semibold tabular-nums">
            {f.scoreLabel ?? (f.status === "completed" ? "✓" : "")}
          </span>
          <OutcomeChip f={f} />
          {f.status === "scheduled" && f.canEnterResult && Date.parse(f.startsAt) < Date.now() ? (
            <StatusChip
              icon={TriangleExclamation}
              label={t("console.rest.competition.resultDue")}
              tone="warning"
            />
          ) : null}
        </span>
      ),
    },
  ];

  const filters = (
    <>
      <FilterSelect
        allLabel={t("console.rest.competition.allCompetitions")}
        label={t("console.rest.competition.col.competition")}
        options={(list.data ?? []).map((c) => ({ id: c.id, label: c.name }))}
        value={competition}
        onChange={setCompetition}
      />
      <FilterSelect
        allLabel={allOf("team", t("console.rest.competition.allTeams"))}
        label={t("console.rest.competition.col.team")}
        options={(teams.data ?? []).map((r) => ({ id: r.team.id, label: r.team.name }))}
        value={team}
        onChange={setTeam}
      />
    </>
  );

  return (
    <PageShell
      actions={<FocusModeButton onPress={() => setFocus(true)} />}
      description={t("console.rest.competition.fixturesDescription")}
      filterCount={(competition !== ALL ? 1 : 0) + (team !== ALL ? 1 : 0)}
      filters={filters}
      title={t("console.rest.competition.fixtures")}
      variant="list"
    >
      <div className="space-y-4">
        <ViewSegment
          ariaLabel={t("console.rest.competition.fixtures")}
          options={[
            { id: "upcoming", label: t("console.rest.competition.upcoming") },
            { id: "results", label: t("console.rest.competition.results") },
          ]}
          value={when}
          onChange={setWhen}
        />
        <PageState
          error={q.error}
          isPending={q.isPending}
          label={t("console.rest.competition.loadingFixtures")}
          onRetry={() => void q.refetch()}
          rows={8}
        >
          {rows.length === 0 ? (
            <Card>
              <EmptyState
                title={
                  when === "upcoming"
                    ? t("console.rest.competition.noUpcoming")
                    : t("console.rest.competition.noResults")
                }
              />
            </Card>
          ) : (
            <ResourceTable
              ariaLabel={t("console.rest.competition.fixtures")}
              columns={columns}
              csvFilename="fixtures"
              empty={{
                title:
                  when === "upcoming"
                    ? t("console.rest.competition.noUpcoming")
                    : t("console.rest.competition.noResults"),
              }}
              getRowId={(f) => f.id}
              onView={(f) => void navigate(f.id)}
              resource={resource}
              searchPlaceholder={t("console.rest.competition.search")}
            />
          )}
        </PageState>
      </div>
      {focus ? <FixtureDayFocus onClose={() => setFocus(false)} /> : null}
    </PageShell>
  );
}

/**
 * Competition → fixture day in Focus Mode: today's fixtures across every competition — played,
 * results due, how ours went — one bar per competition. Mounted only while open, so the two
 * extra queries (today spans "upcoming" and "results") run only on the wall screen.
 */
function FixtureDayFocus({ onClose }: { onClose: () => void }) {
  const openedAt = useNow();
  const t = useT();
  const upcoming = useFixtures({ when: "upcoming", oursOnly: false });
  const results = useFixtures({ when: "results", oursOnly: false });
  const f = useMemo(() => {
    const all = [...(results.data ?? []), ...(upcoming.data ?? [])];
    const byId = new Map(all.map((x) => [x.id, x]));
    const now = new Date(openedAt);
    return fixtureDayFocus([...byId.values()], academyToday(now), now.getTime());
  }, [openedAt, upcoming.data, results.data]);
  return (
    <FocusModeShell
      empty={<p className="type-small text-muted">{t("console.focus.fixtures.empty")}</p>}
      isOpen
      kpis={
        <KpiStrip label={t("console.focus.fixtures.title")}>
          <MetricKpi
            detail={t("console.focus.ofExpected", { expected: f.fixtures })}
            label={t("console.focus.fixtures.played")}
            progress={f.fixtures ? f.completed / f.fixtures : null}
            size="lg"
            value={f.completed}
          />
          <MetricKpi
            label={t("console.rest.competition.resultDue")}
            size="lg"
            tone={f.resultDue ? "warning" : undefined}
            value={f.resultDue}
          />
          <MetricKpi
            display={`${f.wins}–${f.draws}–${f.losses}`}
            label={t("console.focus.fixtures.record")}
            size="lg"
            value={f.wins}
          />
        </KpiStrip>
      }
      progress={f.progress}
      progressLabel={t("console.focus.fixtures.competitions")}
      title={t("console.focus.fixtures.title")}
      updatedAt={Math.max(upcoming.dataUpdatedAt, results.dataUpdatedAt)}
      onClose={onClose}
    />
  );
}

// --- fixture drawer + result entry ---------------------------------------------------------------

export function FixtureDetailRoute() {
  const t = useT();
  const { fixtureId } = useParams();
  const q = useFixture(fixtureId as Id<"fixture">);
  return (
    <RouteDrawer kind="fixture" ariaLabel={t("console.rest.competition.fixture")} size="lg">
      {q.isError ? (
        <ResourceDrawer
          cancelLabel={t("console.rest.common.close")}
          title={t("console.rest.competition.fixture")}
        >
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </ResourceDrawer>
      ) : q.isPending ? (
        <ResourceDrawer
          cancelLabel={t("console.rest.common.close")}
          title={t("console.rest.competition.fixture")}
        >
          <DetailSkeleton label={t("console.rest.competition.loadingFixture")} rows={6} />
        </ResourceDrawer>
      ) : (
        <FixtureBody key={`${q.data.id}:${q.data.version}`} f={q.data} />
      )}
    </RouteDrawer>
  );
}

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

function FixtureBody({ f }: { f: FixtureDetail }) {
  const openedAt = useNow();
  const t = useT();
  const enter = useEnterFixtureResult();
  const cancel = useCancelFixture();
  const [cancelling, setCancelling] = useState(false);
  const studio = useSessionStudio(f.eventId);
  const gala = f.format === "gala";
  const sets = sport(f.sportKey).competition.result === "sets";
  const started = Date.parse(f.startsAt) <= openedAt;
  const canEnter = f.canEnterResult && started && f.status !== "cancelled";

  const [home, setHome] = useState(f.result?.kind === "score" ? String(f.result.home) : "");
  const [away, setAway] = useState(f.result?.kind === "score" ? String(f.result.away) : "");
  const [dHome, setDHome] = useState(
    f.result?.kind === "score" && f.result.decider ? String(f.result.decider.home) : "",
  );
  const [dAway, setDAway] = useState(
    f.result?.kind === "score" && f.result.decider ? String(f.result.decider.away) : "",
  );
  const [setRows, setSetRows] = useState<string[][]>(
    f.result?.kind === "sets"
      ? f.result.sets.map((s) => [String(s.home), String(s.away)])
      : [
          ["", ""],
          ["", ""],
          ["", ""],
        ],
  );
  const [scorers, setScorers] = useState<Record<string, string>>(
    Object.fromEntries(f.scorers.map((s) => [s.athleteId, String(s.count)])),
  );
  const [swims, setSwims] = useState<Record<string, string>>(
    Object.fromEntries(
      f.swims
        .filter((s) => s.athleteId)
        .map((s) => [`${s.eventKey}:${s.athleteId}`, s.timeS === null ? "DQ" : String(s.timeS)]),
    ),
  );
  const [error, setError] = useState<string | null>(null);

  // Unsaved result entry: closing the drawer or navigating away asks first. Blank cells
  // don't count, so an untouched (or cleared back) form stays clean.
  const snapshot = resultSnapshot({ home, away, dHome, dAway, setRows, scorers, swims });
  const [saved, setSaved] = useState(snapshot);
  const isDirty = canEnter && snapshot !== saved;

  const ourEntry = f.home.ours ? f.home.entryId : f.away?.ours ? f.away.entryId : null;
  const level = home !== "" && home === away;

  const save = async () => {
    setError(null);
    try {
      let result: FixtureResult | undefined;
      let galaSwims: GalaSwim[] | undefined;
      if (gala) {
        // Keep the other clubs' swims; replace ours with what's typed here.
        const others = f.swims
          .filter((s) => s.entryId !== ourEntry)
          .map(({ eventKey, entryId, athleteId, swimmerName, timeS }) => ({
            eventKey,
            entryId,
            athleteId,
            swimmerName,
            timeS,
          }));
        const ours: GalaSwim[] = [];
        for (const [k, raw] of Object.entries(swims)) {
          if (!raw.trim()) continue;
          const [eventKey, athleteId] = k.split(":") as [string, string];
          const r = f.roster.find((x) => x.athleteId === athleteId);
          const time = raw.trim().toUpperCase() === "DQ" ? null : parseTime(raw);
          if (time === undefined)
            throw new Error(
              t("console.rest.competition.error.time", {
                raw,
                name: r?.name ?? t("console.rest.competition.aSwimmer"),
              }),
            );
          ours.push({
            eventKey,
            entryId: ourEntry!,
            athleteId: athleteId as Id<"athlete">,
            swimmerName: r?.name ?? "",
            timeS: time,
          });
        }
        galaSwims = [...others, ...ours];
      } else if (sets) {
        const filled = setRows.filter((r) => r[0] !== "" || r[1] !== "");
        result = {
          kind: "sets",
          sets: filled.map(([h, a]) => ({ home: num(h ?? ""), away: num(a ?? "") })),
        };
      } else {
        result = {
          kind: "score",
          home: num(home),
          away: num(away),
          decider:
            level && (dHome !== "" || dAway !== "") ? { home: num(dHome), away: num(dAway) } : null,
        };
      }
      const out = await enter.mutateAsync({
        fixtureId: f.id,
        version: f.version,
        result,
        swims: galaSwims,
        scorers: Object.entries(scorers)
          .filter(([, v]) => Number(v) > 0)
          .map(([athleteId, v]) => ({ athleteId: athleteId as Id<"athlete">, count: Number(v) })),
      });
      setSaved(snapshot);
      notify.success(t("console.rest.competition.saved"), {
        description: out.personalBests.length
          ? t("console.rest.competition.savedPbs", { count: out.personalBests.length })
          : t("console.rest.competition.savedHint"),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : t("console.rest.competition.error.save"));
    }
  };

  return (
    <ResourceDrawer
      secondary={
        // A cup tie is decided by its result, so it can't be cancelled (the server agrees).
        f.canManage && f.format !== "cup" && (f.status === "scheduled" || f.status === "postponed")
          ? [
              {
                label: t("console.rest.competition.cancelFixture"),
                variant: "danger-soft",
                onPress: () => setCancelling(true),
              },
            ]
          : undefined
      }
      cancelLabel={t("console.rest.common.close")}
      meta={
        <>
          <Chip size="sm" variant="soft">
            <Chip.Label>{f.roundLabel}</Chip.Label>
          </Chip>
          <OutcomeChip f={f} />
        </>
      }
      primary={
        f.canEnterResult
          ? {
              label:
                f.status === "completed"
                  ? t("console.rest.competition.updateResult")
                  : t("console.rest.competition.saveResult"),
              onPress: () => void save(),
              isPending: enter.isPending,
              isDisabled: !canEnter,
              access: { resource: "fixture-results", action: "edit" },
            }
          : undefined
      }
      subtitle={`${f.competitionName} · ${whenLabel(f.startsAt)}`}
      title={
        f.away
          ? t("console.rest.competition.versus", { home: f.home.name, away: f.away.name })
          : `${f.competitionName} — ${f.roundLabel}`
      }
    >
      <ConfirmDialog
        isOpen={cancelling}
        spec={{
          title: t("console.rest.competition.cancelFixtureTitle"),
          body: t("console.rest.competition.cancelFixtureBody"),
          confirmLabel: t("console.rest.competition.cancelFixture"),
        }}
        onConfirm={async () => {
          try {
            await cancel.mutateAsync({ fixtureId: f.id });
            notify.success(t("console.rest.competition.fixtureCancelled"));
          } catch (e) {
            notify.apiError(e);
          }
        }}
        onOpenChange={setCancelling}
      />
      {/* Enter doesn't save: the primary button is the only submit. */}
      <RouteOverlayForm
        className="space-y-6"
        id="fixture-result"
        isDirty={isDirty}
        onSubmit={() => undefined}
      >
        <DrawerFacts
          items={[
            { label: t("console.rest.competition.col.venue"), value: f.venue },
            {
              label: t("console.rest.competition.col.result"),
              value:
                f.scoreLabel ??
                (f.status === "completed"
                  ? t("console.rest.competition.recorded")
                  : t("console.rest.competition.toPlay")),
            },
            {
              label: t("console.rest.competition.schedule"),
              value: f.eventId ? (
                <Link
                  className="inline-flex items-center gap-1 text-accent hover:underline"
                  to="/schedule/training"
                >
                  {t("console.rest.competition.onSchedule")}{" "}
                  <ArrowUpRightFromSquare aria-hidden className="size-3 rtl:-scale-x-100" />
                </Link>
              ) : (
                t("console.rest.competition.notOnSchedule")
              ),
            },
            {
              label: t("console.rest.competition.lineup"),
              value: f.lineupId ? (
                <Link
                  className="inline-flex items-center gap-1 text-accent hover:underline"
                  to={`/studio/lineups/${f.lineupId}`}
                >
                  {t("console.rest.competition.openInStudio")}{" "}
                  <ArrowUpRightFromSquare aria-hidden className="size-3 rtl:-scale-x-100" />
                </Link>
              ) : studio.data?.attachable.lineups.length ? (
                <span className="type-small">
                  {t("console.rest.competition.lineupsToAttach", {
                    count: studio.data.attachable.lineups.length,
                  })}
                </span>
              ) : f.eventId ? (
                <Link className="text-accent hover:underline" to="/studio">
                  {t("console.rest.competition.buildInStudio")}
                </Link>
              ) : (
                "—"
              ),
            },
          ]}
        />
        {!started && f.canEnterResult ? (
          <p className="type-small text-muted">{t("console.rest.competition.notStarted")}</p>
        ) : null}
        {f.canEnterResult || f.status === "completed" ? (
          gala ? (
            <GalaEntry disabled={!canEnter} f={f} swims={swims} onChange={setSwims} />
          ) : sets ? (
            <DrawerSection title={t("console.rest.competition.sets")}>
              <div className="space-y-2">
                {setRows.map((r, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <span className="type-small w-12 text-muted">
                      {t("console.rest.competition.setN", { n: i + 1 })}
                    </span>
                    {[0, 1].map((j) => (
                      <TextField
                        key={j}
                        aria-label={t("console.rest.competition.setScore", {
                          n: i + 1,
                          team: (j === 0 ? f.home.name : f.away?.name) ?? "",
                        })}
                        isDisabled={!canEnter}
                        value={r[j] ?? ""}
                        onChange={(v) =>
                          setSetRows((rows) =>
                            rows.map((x, k) =>
                              k === i ? (j === 0 ? [v, x[1] ?? ""] : [x[0] ?? "", v]) : x,
                            ),
                          )
                        }
                      >
                        <Input className="w-16 tabular-nums" inputMode="numeric" />
                      </TextField>
                    ))}
                  </div>
                ))}
              </div>
            </DrawerSection>
          ) : (
            <>
              <DrawerSection title={t("console.rest.competition.score")}>
                <div className="flex flex-wrap items-end gap-3">
                  <TextField isDisabled={!canEnter} value={home} onChange={setHome}>
                    <span className="type-label">{f.home.name}</span>
                    <Input
                      aria-label={t("console.rest.competition.teamScore", { team: f.home.name })}
                      className="w-20 tabular-nums"
                      inputMode="numeric"
                    />
                  </TextField>
                  <span className="pb-2 text-muted">–</span>
                  <TextField isDisabled={!canEnter} value={away} onChange={setAway}>
                    <span className="type-label">{f.away?.name}</span>
                    <Input
                      aria-label={t("console.rest.competition.teamScore", {
                        team: f.away?.name ?? "",
                      })}
                      className="w-20 tabular-nums"
                      inputMode="numeric"
                    />
                  </TextField>
                </div>
                {level && f.decider ? (
                  <div className="mt-3 flex flex-wrap items-end gap-3">
                    <span className="type-small w-full text-muted">
                      {t("console.rest.competition.deciderHint", { decider: f.decider })}
                    </span>
                    <TextField isDisabled={!canEnter} value={dHome} onChange={setDHome}>
                      <Input
                        aria-label={`${f.home.name} ${f.decider}`}
                        className="w-20 tabular-nums"
                        inputMode="numeric"
                      />
                    </TextField>
                    <span className="pb-2 text-muted">–</span>
                    <TextField isDisabled={!canEnter} value={dAway} onChange={setDAway}>
                      <Input
                        aria-label={`${f.away?.name} ${f.decider}`}
                        className="w-20 tabular-nums"
                        inputMode="numeric"
                      />
                    </TextField>
                  </div>
                ) : null}
              </DrawerSection>
              {f.scorerLabel && f.roster.length ? (
                <DrawerSection
                  title={t("console.rest.competition.scorers", {
                    label: f.scorerLabel.toLowerCase(),
                  })}
                >
                  <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
                    {f.roster.map((r) => (
                      <label
                        key={r.athleteId}
                        className="flex items-center justify-between gap-2 type-small"
                      >
                        <span className="truncate">
                          {r.jersey !== null ? (
                            <span className="me-1 text-muted tabular-nums">#{r.jersey}</span>
                          ) : null}
                          {r.name}
                        </span>
                        <TextField
                          aria-label={`${r.name} ${f.scorerLabel}`}
                          isDisabled={!canEnter}
                          value={scorers[r.athleteId] ?? ""}
                          onChange={(v) => setScorers((s) => ({ ...s, [r.athleteId]: v }))}
                        >
                          <Input
                            className="w-14 tabular-nums"
                            inputMode="numeric"
                            placeholder="0"
                          />
                        </TextField>
                      </label>
                    ))}
                  </div>
                </DrawerSection>
              ) : null}
            </>
          )
        ) : null}
        {error ? (
          <p className="type-small text-danger" role="alert">
            {error}
          </p>
        ) : null}
      </RouteOverlayForm>
    </ResourceDrawer>
  );
}

/** A comparable view of the result entry: trimmed, blanks dropped, keys sorted. */
function resultSnapshot(v: {
  home: string;
  away: string;
  dHome: string;
  dAway: string;
  setRows: string[][];
  scorers: Record<string, string>;
  swims: Record<string, string>;
}): string {
  const filled = (r: Record<string, string>) =>
    Object.entries(r)
      .map(([k, x]) => [k, x.trim()] as const)
      .filter(([, x]) => x !== "")
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify([
    v.home.trim(),
    v.away.trim(),
    v.dHome.trim(),
    v.dAway.trim(),
    v.setRows.map((r) => r.map((x) => x.trim())),
    filled(v.scorers),
    filled(v.swims),
  ]);
}

/** "31.42", "1:04.10" → seconds; undefined when unreadable. */
function parseTime(raw: string): number | undefined {
  const m = /^(?:(\d{1,2}):)?(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(raw.trim());
  if (!m) return undefined;
  return (
    Math.round(
      ((m[1] ? Number(m[1]) * 60 : 0) +
        Number(m[2]) +
        (m[3] ? Number(m[3].padEnd(2, "0")) / 100 : 0)) *
        100,
    ) / 100
  );
}

function GalaEntry({
  f,
  swims,
  onChange,
  disabled,
}: {
  f: FixtureDetail;
  swims: Record<string, string>;
  onChange: (v: Record<string, string>) => void;
  disabled: boolean;
}) {
  const t = useT();
  return (
    <div className="space-y-5">
      {f.galaEvents.map((ev) => {
        const placings = f.swims
          .filter((s) => s.eventKey === ev.key)
          .sort((a, b) => (a.place ?? 99) - (b.place ?? 99));
        return (
          <DrawerSection key={ev.key} title={ev.label}>
            {placings.length ? (
              <ol className="type-small mb-2 space-y-0.5">
                {placings.map((p, i) => (
                  <li key={i} className={clsx("flex gap-2", p.athleteId && "font-medium")}>
                    <span className="w-6 text-muted tabular-nums">{p.place ?? "—"}</span>
                    <span className="flex-1 truncate">{p.swimmerName}</span>
                    <span className="tabular-nums">{p.formatted}</span>
                    <span className="w-8 text-end text-muted tabular-nums">{p.points}</span>
                    {p.pb ? (
                      <Chip color="success" size="sm" variant="soft">
                        <Chip.Label>{t("console.rest.competition.pb")}</Chip.Label>
                      </Chip>
                    ) : null}
                  </li>
                ))}
              </ol>
            ) : null}
            <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
              {f.roster.map((r) => (
                <label
                  key={r.athleteId}
                  className="flex items-center justify-between gap-2 type-small"
                >
                  <span className="truncate">{r.name}</span>
                  <TextField
                    aria-label={t("console.rest.competition.swimTime", {
                      name: r.name,
                      event: ev.label,
                    })}
                    isDisabled={disabled}
                    value={swims[`${ev.key}:${r.athleteId}`] ?? ""}
                    onChange={(v) => onChange({ ...swims, [`${ev.key}:${r.athleteId}`]: v })}
                  >
                    <Input
                      className="w-24 tabular-nums"
                      placeholder={t("console.rest.competition.timePlaceholder")}
                    />
                  </TextField>
                </label>
              ))}
            </div>
          </DrawerSection>
        );
      })}
    </div>
  );
}

// --- new competition (focus flow) ----------------------------------------------------------------

type CompetitionValues = {
  name: string;
  sportKey: string | null;
  format: string | null;
  ageGroup: string;
  organiser: string;
  ourTeams: string[];
  otherClubs: string;
  firstFixtureAt: string | null;
  intervalDays: number | null;
  durationMin: number | null;
  venue: string;
  doubleRoundRobin: boolean;
  galaEvents: string[];
  groups: number | null;
};

interface CompetitionData {
  teams: readonly { id: string; name: string; sportKey: SportKey; ageGroup: string }[];
}

const clubsOf = (v: CompetitionValues) =>
  v.otherClubs
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

function useCompetitionFlow() {
  const t = useT();
  return useMemo(
    () =>
      defineCreateFlow<CompetitionValues, CompetitionData>({
        id: "competition.create",
        resource: "competition-admin",
        tier: "focus",
        module: "M11",
        title: t("console.rest.competition.new"),
        description: t("console.rest.competition.flowDescription"),
        submitLabel: t("console.rest.competition.create"),
        review: true,
        initialValues: () => ({
          name: "",
          sportKey: "football",
          format: "league",
          ageGroup: "",
          organiser: "",
          ourTeams: [],
          otherClubs: "",
          firstFixtureAt: null,
          intervalDays: 7,
          durationMin: 90,
          venue: "",
          doubleRoundRobin: false,
          galaEvents: ["50_free", "50_back", "50_breast", "50_fly"],
          groups: 1,
        }),
        steps: [
          {
            id: "details",
            title: t("console.rest.competition.step.details"),
            fields: (_d, v) => [
              {
                kind: "text",
                name: "name",
                label: t("console.rest.competition.field.name"),
                required: true,
                placeholder: t("console.rest.competition.field.namePlaceholder"),
              },
              {
                kind: "select",
                name: "sportKey",
                label: t("console.rest.competition.field.sport"),
                required: true,
                options: REGISTRY_SPORTS.map((k) => ({ id: k, label: sport(k).name })),
              },
              {
                kind: "select",
                name: "format",
                label: t("console.rest.competition.col.format"),
                required: true,
                options: sport(v.sportKey ?? "generic").competition.formats.map((f) => ({
                  id: f,
                  label: COMPETITION_FORMAT_LABEL[f],
                })),
              },
              {
                kind: "text",
                name: "ageGroup",
                label: t("console.rest.competition.field.ageGroup"),
                placeholder: "U10",
              },
              {
                kind: "text",
                name: "organiser",
                label: t("console.rest.competition.field.organiser"),
                placeholder: t("console.rest.competition.field.organiserPlaceholder"),
              },
            ],
            validate: (v): Record<string, string> =>
              v.sportKey &&
              v.format &&
              !(sport(v.sportKey).competition.formats as readonly string[]).includes(v.format)
                ? {
                    format: t("console.rest.competition.error.format", {
                      sport: sport(v.sportKey).name,
                      format: v.format,
                    }),
                  }
                : {},
          },
          {
            id: "teams",
            title: t("console.rest.competition.step.teams"),
            fields: (d, v) => [
              {
                kind: "multiselect",
                name: "ourTeams",
                label: t("console.rest.competition.col.ourTeams"),
                required: true,
                options: d.teams
                  .filter((team) => team.sportKey === v.sportKey)
                  .map((team) => ({ id: team.id, label: `${team.name} · ${team.ageGroup}` })),
              },
              {
                kind: "textarea",
                name: "otherClubs",
                label: t("console.rest.competition.field.otherClubs"),
                description: t("console.rest.competition.field.otherClubsHint"),
              },
            ],
            validate: (v): Record<string, string> => {
              const clubs = clubsOf(v);
              if (v.ourTeams.length === 0)
                return { ourTeams: t("console.rest.competition.error.ourTeams") };
              if (v.format !== "gala" && v.ourTeams.length + clubs.length < 2)
                return { otherClubs: t("console.rest.competition.error.otherClubs") };
              if (new Set(clubs.map((c) => c.toLowerCase())).size !== clubs.length)
                return { otherClubs: t("console.rest.competition.error.clubOnce") };
              return {};
            },
            summarize: (v, d) => [
              {
                label: t("console.rest.competition.col.ourTeams"),
                value: v.ourTeams
                  .map((id) => d.teams.find((team) => team.id === id)?.name ?? id)
                  .join(", "),
              },
              {
                label: t("console.rest.competition.otherClubs"),
                value: clubsOf(v).join(", ") || "—",
              },
            ],
          },
          {
            id: "schedule",
            title: t("console.rest.competition.schedule"),
            fields: (_d, v) => [
              {
                kind: "datetime",
                name: "firstFixtureAt",
                label: t("console.rest.competition.field.firstFixture"),
                required: true,
              },
              {
                kind: "number",
                name: "intervalDays",
                label: t("console.rest.competition.field.interval"),
                min: 1,
                max: 60,
                required: true,
              },
              {
                kind: "number",
                name: "durationMin",
                label: t("console.rest.competition.field.duration"),
                min: 20,
                max: 600,
                required: true,
              },
              {
                kind: "text",
                name: "venue",
                label: t("console.rest.competition.field.venue"),
                placeholder: t("console.rest.competition.field.venuePlaceholder"),
              },
              ...(v.format === "league"
                ? [
                    {
                      kind: "switch" as const,
                      name: "doubleRoundRobin",
                      label: t("console.rest.competition.field.homeAway"),
                    },
                  ]
                : []),
              ...(v.format === "tournament"
                ? [
                    {
                      kind: "number" as const,
                      name: "groups",
                      label: t("console.rest.competition.field.groups"),
                      description: t("console.rest.competition.field.groupsHint"),
                      min: 1,
                      max: MAX_GROUPS,
                    },
                  ]
                : []),
              ...(v.format === "gala"
                ? [
                    {
                      kind: "multiselect" as const,
                      name: "galaEvents",
                      label: t("console.rest.competition.field.galaEvents"),
                      options: Object.entries(GALA_EVENTS).map(([k, e]) => ({
                        id: k,
                        label: e.label,
                      })),
                    },
                  ]
                : []),
            ],
          },
        ],
      }),
    [t],
  );
}

export function CompetitionCreateRoute() {
  const t = useT();
  const competitionFlow = useCompetitionFlow();
  const teams = useAdminTeams();
  const create = useCreateCompetition();
  const data = useMemo(
    (): CompetitionData | undefined =>
      teams.data
        ? {
            teams: teams.data
              .filter((r) => r.team.status === "active")
              .map((r) => ({
                id: r.team.id,
                name: r.team.name,
                sportKey: r.team.sportKey,
                ageGroup: r.team.ageGroup,
              })),
          }
        : undefined,
    [teams.data],
  );
  return (
    <CreateFlow
      data={data}
      flow={competitionFlow}
      onSubmit={async (v: CompetitionValues, { idempotencyKey }) => {
        const first = new Date(v.firstFixtureAt!).toISOString();
        const d = await create.mutateAsync({
          idempotencyKey,
          name: v.name,
          format: v.format as CompetitionFormat,
          sportKey: v.sportKey as SportKey,
          ageGroup:
            v.ageGroup.trim() ||
            (data!.teams.find((team) => team.id === v.ourTeams[0])?.ageGroup ?? ""),
          organiser: v.organiser,
          startsOn: first.slice(0, 10),
          endsOn: null,
          doubleRoundRobin: v.doubleRoundRobin,
          entries: [
            ...v.ourTeams.map((id) => ({
              name: data!.teams.find((team) => team.id === id)?.name ?? id,
              teamId: id as Id<"team">,
            })),
            ...clubsOf(v).map((name) => ({ name, teamId: null })),
          ],
          galaEvents: v.format === "gala" ? v.galaEvents : undefined,
          groups: v.format === "tournament" ? (v.groups ?? 1) : undefined,
          firstFixtureAt: first,
          intervalDays: v.intervalDays ?? 7,
          durationMin: v.durationMin ?? 90,
          venue: v.venue,
        });
        notify.success(t("console.rest.competition.created", { name: d.competition.name }), {
          description: t("console.rest.competition.createdHint", {
            count: d.competition.fixtures,
          }),
        });
        return { to: `/competition/competitions/${d.competition.id}` };
      }}
    />
  );
}
