import type {
  AlertListTab,
  AlertRow,
  AlertSignal,
  OversightSession,
  RiskRow,
} from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import { useAcknowledgeAlert, useRiskList } from "@academorix/oversight-api/react";
import { Lock, Sliders } from "@gravity-ui/icons";
import { Button, Chip, Tabs } from "@heroui/react";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { AlertRulesSheet } from "@/components/alert-rules-sheet/alert-rules-sheet";
import { LiveAsOf } from "@/components/live-feed/live-feed";
import {
  AlertWhere,
  AssignAlertSheet,
  DismissAlertSheet,
  useAlertsWords,
} from "@/components/alert-kit/alert-kit";
import { BulkBar } from "@/components/bulk-bar/bulk-bar";
import { EntityLink } from "@/components/entity-link/entity-link";
import { ALL, type ResourceFilter } from "@/components/kit-console/filters";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import {
  ResourceTable,
  type ResourceColumn,
  type RowAction,
} from "@/components/kit-console/resource-table";
import { useCursorList } from "@/components/kit-console/use-cursor-list";
import { AsOfLine, LevelChip, PersonLine } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { useOffices } from "@/components/map-filters/map-filters";
import { RECORD_LISTS, useDrawers, useRouteSheet } from "@/functions/drawer.function";
import { useKeyedState } from "@/functions/keyed-state.function";
import { useFmt, sameDay } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { notify } from "@/components/notify/notify";
import { useTextRef } from "@/functions/text-ref.function";
import { PlanInspectionSheet } from "@/components/plan-inspection-sheet/plan-inspection-sheet";

/*
 * Alerts and risk (design canvas, board CcAlerts): the signals the nightly run and the live
 * counters raised, serious first and then newest, with the four views of the page as tabs (open,
 * assigned to me, inspection priority, dismissed). What an official may do with a row is the row's
 * own `can` flags; a safeguarding alert shows only that it exists to anyone but the safeguarding
 * lead. The views and filters live in the address.
 */

const TABS = ["open", "mine", "priority", "dismissed"] as const;
type Tab = (typeof TABS)[number];
const LEVELS = ["serious", "warning", "info"] as const;
const ALERTS_TABLE = RECORD_LISTS.alert;
const PRIORITY_TABLE = "alerts-priority";
const rowId = (row: AlertRow) => row.id;
/** What the row's own flags allow: the server decides, the page only reads. */
const canAcknowledge = (row: AlertRow) =>
  row.can.acknowledge && !row.restricted && !row.dismissed && !row.acknowledged;

/** The rows chosen for the selection bar belong to the view they were made in: a new view starts with none. */
const noAlertsPicked = (): ReadonlyMap<string, AlertRow> => new Map();

function AlertTabs({ tab, counts }: { tab: Tab; counts?: { open: number; mine: number } }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const count = (value: number | undefined) =>
    value === undefined ? null : (
      <Chip className="ms-1.5" size="sm">
        <Chip.Label>
          <span aria-hidden>{n(value)}</span>
        </Chip.Label>
      </Chip>
    );
  return (
    <Tabs selectedKey={tab}>
      <Tabs.ListContainer className="max-w-full overflow-x-auto">
        <Tabs.List aria-label={t("oversight.alerts.tabs.label")}>
          {TABS.map((x) => (
            <Tabs.Tab key={x} href={x === "open" ? "/alerts" : `/alerts?tab=${x}`} id={x}>
              {t(`oversight.alerts.tab.${x}`)}
              {x === "open" ? count(counts?.open) : x === "mine" ? count(counts?.mine) : null}
              <Tabs.Indicator />
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </Tabs.ListContainer>
    </Tabs>
  );
}

function useColumns(
  session: OversightSession,
  actions: {
    acknowledge: (row: AlertRow) => void;
    pending: string | null;
  },
): ResourceColumn<AlertRow>[] {
  const { t, text } = useI18n();
  const { day, time } = useFmt();
  const words = useAlertsWords();
  return [
    {
      id: "level",
      header: t("oversight.alerts.col.level"),
      card: "status",
      cell: (row) => <LevelChip level={row.level} />,
    },
    {
      id: "signal",
      header: t("oversight.alerts.col.signal"),
      isPrimary: true,
      cell: (row) => (
        <span className="block space-y-0.5">
          <span className="block font-semibold">
            {row.canOpen ? (
              <EntityLink entity={{ kind: "alert", id: row.id }}>{words.title(row)}</EntityLink>
            ) : (
              words.title(row)
            )}
          </span>
          <span className="block text-xs font-normal text-muted">{words.detail(row)}</span>
        </span>
      ),
    },
    {
      id: "academy",
      header: t("oversight.alerts.col.academy"),
      cell: (row) => (
        <AlertWhere
          alert={row}
          link={(children) =>
            row.academy ? (
              <EntityLink entity={{ kind: "academy", id: row.academy.id }}>{children}</EntityLink>
            ) : (
              children
            )
          }
        />
      ),
    },
    {
      id: "since",
      header: t("oversight.alerts.col.since"),
      cell: (row) => (
        <span className="whitespace-nowrap">
          {sameDay(row.since, session.now) ? (
            <span dir="ltr">{time(row.since)}</span>
          ) : (
            day(row.since)
          )}
        </span>
      ),
    },
    {
      id: "assigned",
      header: t("oversight.alerts.col.assigned"),
      cell: (row) =>
        row.assignedTo ? (
          <PersonLine person={row.assignedTo} />
        ) : (
          <span className="text-muted">{t("oversight.alerts.filter.unassigned")}</span>
        ),
    },
    {
      id: "actions",
      header: t("oversight.alerts.col.actions"),
      cell: (row) =>
        row.restricted ? (
          <StatusChip icon={Lock} label={t("oversight.alerts.leadOnly")} tone="default" />
        ) : row.dismissed ? (
          <span className="text-xs text-muted">
            {t("oversight.alerts.dismissedBy", {
              name: text(row.dismissed.by.name),
              reason: words.reason(row.dismissed.reason),
            })}
          </span>
        ) : row.acknowledged ? (
          <span className="text-xs text-muted">
            {t("oversight.alerts.acknowledgedBy", { name: text(row.acknowledged.by.name) })}
          </span>
        ) : row.can.acknowledge ? (
          // The row's quick action: it shows on hover and focus of the row (and while it works),
          // so a list of twenty alerts is not twenty identical buttons. The row menu and the
          // selection bar offer the same action.
          <Button
            aria-label={t("oversight.alerts.acknowledgeFor", { title: words.title(row) })}
            className="row-quick"
            isPending={actions.pending === row.id}
            size="sm"
            variant="secondary"
            onPress={() => actions.acknowledge(row)}
          >
            {t("oversight.alerts.acknowledge")}
          </Button>
        ) : null,
    },
  ];
}

function usePriorityColumns(
  session: OversightSession,
  rows: readonly RiskRow[] | undefined,
  onPlan: (academyId: string) => void,
): ResourceColumn<RiskRow>[] {
  const { t, text } = useI18n();
  const { n, date } = useFmt();
  const names = useNames();
  const sentence = useTextRef();
  const navigate = useNavigate();
  return [
    {
      id: "rank",
      header: t("oversight.alerts.priority.col.rank"),
      card: false,
      cell: (row) => (
        <span className="tabular-nums text-muted">{n((rows?.indexOf(row) ?? 0) + 1)}</span>
      ),
    },
    {
      id: "academy",
      header: t("oversight.alerts.priority.col.academy"),
      isPrimary: true,
      cell: (row) => (
        <span className="block space-y-0.5">
          <EntityLink className="font-semibold" entity={{ kind: "academy", id: row.academy.id }}>
            {text(row.academy.name)}
          </EntityLink>
          <span className="block text-xs font-normal text-muted">
            {names.area(row.areaId)} · {names.office(row.officeId)}
          </span>
        </span>
      ),
    },
    {
      id: "risk",
      header: t("oversight.alerts.priority.col.risk"),
      card: "status",
      cell: (row) => (
        <StatusChip
          icon={Lock}
          label={t(`oversight.risk.level.${row.level}`)}
          tone={row.level === "high" ? "danger" : row.level === "medium" ? "warning" : "default"}
        />
      ),
    },
    {
      id: "why",
      header: t("oversight.alerts.priority.col.why"),
      cell: (row) => (
        <span className="text-sm">
          {row.reasons.map((r) => sentence("oversight.risk.", r)).join(" · ")}
        </span>
      ),
    },
    {
      id: "last",
      header: t("oversight.alerts.priority.col.last"),
      cell: (row) => (
        <span className="whitespace-nowrap">
          {row.lastInspected ? date(row.lastInspected) : t("oversight.register.neverVisited")}
        </span>
      ),
    },
    {
      id: "next",
      header: t("oversight.alerts.priority.col.next"),
      cell: (row) =>
        row.next ? (
          <span className="whitespace-nowrap">
            {row.next.date === session.now.slice(0, 10) ? (
              t("oversight.alerts.priority.today", { time: row.next.time })
            ) : (
              <>
                {date(row.next.date)} <span dir="ltr">{row.next.time}</span>
              </>
            )}
          </span>
        ) : (
          <span className="text-muted">{t("oversight.alerts.priority.notPlanned")}</span>
        ),
    },
    {
      id: "actions",
      header: t("oversight.alerts.priority.col.actions"),
      cell: (row) =>
        row.next ? (
          <Button
            aria-label={t("oversight.alerts.openFor", { title: text(row.academy.name) })}
            size="sm"
            variant="secondary"
            onPress={() => void navigate(`/academies/${encodeURIComponent(row.academy.id)}`)}
          >
            {t("oversight.alerts.open")}
          </Button>
        ) : row.canPlan ? (
          <Button
            aria-label={t("oversight.inspections.risk.planFor", {
              academy: text(row.academy.name),
            })}
            size="sm"
            variant="secondary"
            onPress={() => onPlan(row.academy.id)}
          >
            {t("oversight.inspections.risk.plan")}
          </Button>
        ) : null,
    },
  ];
}

function PriorityTable({
  session,
  scope,
  filters,
  onClear,
  onPlan,
}: {
  session: OversightSession;
  scope: string | undefined;
  filters: readonly ResourceFilter[];
  onClear: () => void;
  onPlan: (academyId: string) => void;
}) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const drawers = useDrawers();
  const risk = useRiskList(scope ? { scope } : {});
  const rows = risk.data;
  const columns = usePriorityColumns(session, rows, onPlan);
  return (
    <div className="space-y-3">
      <p className="max-w-3xl text-sm text-muted">{t("oversight.alerts.priority.note")}</p>
      <ResourceTable
        ariaLabel={t("oversight.alerts.tab.priority")}
        columns={columns}
        empty={{
          title: t("oversight.alerts.empty.title"),
          description: t("oversight.alerts.priority.empty"),
        }}
        filters={filters}
        getRowId={(row) => row.academy.id}
        minWidth={980}
        noMatchHint={t("oversight.alerts.priority.empty")}
        resource={{ query: risk, rows, total: rows?.length }}
        rowTitle={(row) => text(row.academy.name)}
        onRowAction={(row) => drawers.open({ kind: "academy", id: row.academy.id })}
        summary={
          rows
            ? t("oversight.alerts.priority.listed", {
                shown: n(rows.length),
                total: n(rows.length),
              })
            : undefined
        }
        tableId={PRIORITY_TABLE}
        onClearAll={onClear}
      />
    </div>
  );
}

export function AlertsScreen({ session }: { session: OversightSession }) {
  const { t, td, text } = useI18n();
  const { n, time } = useFmt();
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.find((x) => x === params.get("tab")) ?? "open";
  const level = LEVELS.find((x) => x === params.get("level"));
  const signal = params.get("signal") ?? undefined;
  const scope = params.get("scope") ?? undefined;
  const assignee = params.get("assignee") ?? undefined;
  const offices = useOffices(session);
  const words = useAlertsWords();
  const drawers = useDrawers();
  const routeSheet = useRouteSheet();
  const planning = routeSheet.sheet?.name === "plan-inspection" ? routeSheet.sheet : null;
  const [dismissing, setDismissing] = useState<AlertRow | null>(null);
  const rulesOpen = routeSheet.sheet?.name === "alert-rules";
  const [assigning, setAssigning] = useState<AlertRow | null>(null);
  const acknowledge = useAcknowledgeAlert();
  const [pending, setPending] = useState<string | null>(null);

  // A changed filter, tab or word is another query: the list starts over at its first page.
  const set = (changes: Record<string, string | null>) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  };

  // Typing searches after a short pause. What is typed stays in this component: never in the
  // address bar or the history (the other filters are in the address, a typed word is not).
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const searched = typed.trim();
    if (searched === q) return;
    const timer = setTimeout(() => setQ(searched), 250);
    return () => clearTimeout(timer);
  }, [typed, q]);

  const listTab: AlertListTab =
    tab === "mine" ? "mine" : tab === "dismissed" ? "dismissed" : "open";
  const {
    resource,
    paging,
    first: head,
  } = useCursorList(
    "alerts",
    "listAlerts",
    {
      tab: listTab,
      ...(level ? { level } : {}),
      ...(signal ? { signal: signal as AlertSignal } : {}),
      ...(scope ? { scope } : {}),
      ...(assignee ? { assignee } : {}),
      ...(q ? { search: q } : {}),
    },
    { tableId: ALERTS_TABLE, getId: (row) => row.id },
  );
  const counts = head?.counts;
  const assignees = head?.assignees ?? [];

  const scopeFilter: ResourceFilter[] =
    offices.length > 1
      ? [
          {
            id: "scope",
            label: t("oversight.scope.label"),
            allLabel: t("oversight.scope.all"),
            options: offices.map((o) => ({ id: o.id, label: text(o.name) })),
            value: scope ?? ALL,
            onChange: (value) => set({ scope: value === ALL ? null : value }),
          },
        ]
      : [];
  const filters: ResourceFilter[] = [
    {
      id: "level",
      label: t("oversight.alerts.filter.level"),
      allLabel: t("oversight.alerts.filter.allLevels"),
      options: LEVELS.map((x) => ({ id: x, label: t(`oversight.level.${x}`) })),
      value: level ?? ALL,
      onChange: (value) => set({ level: value === ALL ? null : value }),
    },
    {
      id: "signal",
      label: t("oversight.alerts.filter.signal"),
      allLabel: t("oversight.alerts.filter.allSignals"),
      options: (head?.signals ?? []).map((s) => ({
        id: s,
        label: td(`oversight.alerts.title.${s}`, s, { count: 1 }),
      })),
      value: signal ?? ALL,
      onChange: (value) => set({ signal: value === ALL ? null : value }),
    },
    ...scopeFilter,
    {
      id: "assignee",
      label: t("oversight.alerts.filter.assignee"),
      allLabel: t("oversight.alerts.filter.anyone"),
      options: [
        { id: "unassigned", label: t("oversight.alerts.filter.unassigned") },
        ...assignees.map((o) => ({ id: o.id, label: text(o.name) })),
      ],
      value: assignee ?? ALL,
      onChange: (value) => set({ assignee: value === ALL ? null : value }),
    },
  ];
  const clearAll = () => {
    setTyped("");
    setQ("");
    set({ level: null, signal: null, scope: null, assignee: null });
  };

  const columnsActions = {
    pending,
    acknowledge: (row: AlertRow) => {
      setPending(row.id);
      acknowledge.mutate(
        { alertId: row.id },
        {
          onSuccess: () => notify.success(t("oversight.alerts.acknowledgedToast")),
          onError: (error) =>
            notify.error(
              isApiError(error, "not_found")
                ? t("oversight.drawer.notFound.body")
                : t("oversight.alerts.error"),
            ),
          onSettled: () => setPending(null),
        },
      );
    },
  };
  const columns = useColumns(session, columnsActions);

  // The rows chosen for the selection bar, kept across pages and filters (with what the bar needs
  // of them). Only an alert the official may acknowledge counts for "Acknowledge".
  const [picked, setPicked] = useKeyedState(tab, noAlertsPicked);
  const [bulkPending, setBulkPending] = useState(false);
  const acknowledgeable = [...picked.values()].filter(canAcknowledge);
  const onPick = (next: Set<string>) =>
    setPicked((prev) => {
      const kept = new Map<string, AlertRow>();
      for (const id of next) {
        const row = resource.rows?.find((r) => r.id === id) ?? prev.get(id);
        if (row) kept.set(id, row);
      }
      return kept;
    });
  const acknowledgeSelected = () => {
    const rows = acknowledgeable;
    setBulkPending(true);
    void Promise.allSettled(rows.map((row) => acknowledge.mutateAsync({ alertId: row.id }))).then(
      (results) => {
        const failedRows = rows.filter((_, i) => results[i]?.status === "rejected");
        const done = rows.length - failedRows.length;
        if (done > 0) notify.success(t("oversight.alerts.bulk.done", { count: n(done) }));
        if (failedRows.length > 0)
          notify.error(t("oversight.alerts.bulk.failed", { count: n(failedRows.length) }));
        // The rows that failed stay selected, so the next press tries those again.
        setPicked(new Map(failedRows.map((row) => [row.id, row])));
        setBulkPending(false);
      },
    );
  };

  const rowActions: RowAction<AlertRow>[] = [
    {
      id: "acknowledge",
      label: t("oversight.alerts.acknowledge"),
      isAvailable: canAcknowledge,
      onAction: (row) => columnsActions.acknowledge(row),
    },
    {
      id: "assign",
      label: t("oversight.alerts.assign"),
      isAvailable: (row) => row.can.assign,
      onAction: (row) => setAssigning(row),
    },
    {
      id: "dismiss",
      label: t("oversight.alerts.dismiss.action"),
      tone: "danger",
      isAvailable: (row) => row.can.dismiss,
      onAction: (row) => setDismissing(row),
    },
  ];

  const empty =
    tab === "mine"
      ? t("oversight.alerts.empty.mine")
      : tab === "dismissed"
        ? t("oversight.alerts.empty.dismissed")
        : t("oversight.alerts.empty.open");

  return (
    <PageShell variant="list">
      <PageHeader
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <LiveAsOf surface="alerts" />
            <Button size="sm" variant="ghost" onPress={() => routeSheet.open("alert-rules")}>
              <Sliders aria-hidden className="size-4" />
              {t("oversight.alerts.rules.action")}
            </Button>
            {tab === "priority" && session.can.planInspections ? (
              <Button
                size="sm"
                variant="primary"
                onPress={() => routeSheet.open("plan-inspection")}
              >
                {t("oversight.plan.action")}
              </Button>
            ) : null}
          </div>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {counts ? (
              <span>
                {t("oversight.alerts.subtitle", {
                  open: n(counts.open),
                  serious: n(counts.serious),
                  time: time(head?.workedOutAt ?? session.now),
                })}
              </span>
            ) : null}
            {head ? <AsOfLine at={head.workedOutAt} /> : null}
          </span>
        }
        title={t("oversight.nav.alerts")}
      />
      <AlertTabs counts={counts} tab={tab} />

      {tab === "priority" ? (
        <PriorityTable
          filters={scopeFilter}
          scope={scope}
          session={session}
          onClear={() => set({ scope: null })}
          onPlan={(academyId) => routeSheet.open("plan-inspection", academyId)}
        />
      ) : (
        <ResourceTable
          ariaLabel={t(`oversight.alerts.tab.${tab}`)}
          columns={columns}
          empty={{ title: t("oversight.alerts.empty.title"), description: empty }}
          filters={filters}
          getRowId={rowId}
          minWidth={1040}
          noMatchHint={empty}
          paging={paging}
          resource={resource}
          rowActions={rowActions}
          rowTitle={(row) => words.title(row)}
          rowOpens={(row) => row.canOpen}
          selection={
            tab === "dismissed" ? undefined : { selected: new Set(picked.keys()), onChange: onPick }
          }
          onRowAction={(row) => drawers.open({ kind: "alert", id: row.id })}
          search={{ value: typed, onChange: setTyped, label: t("oversight.alerts.search") }}
          summary={
            resource.total !== undefined
              ? t("oversight.alerts.listed", {
                  shown: n(paging.loaded),
                  total: n(resource.total),
                })
              : undefined
          }
          tableId={ALERTS_TABLE}
          onClearAll={clearAll}
        />
      )}

      <BulkBar
        count={picked.size}
        label={t("oversight.alerts.bulk.label")}
        onClear={() => setPicked(new Map())}
      >
        <Button
          isDisabled={acknowledgeable.length === 0}
          isPending={bulkPending}
          size="sm"
          variant="secondary"
          onPress={acknowledgeSelected}
        >
          {t("oversight.alerts.bulk.acknowledge", { count: n(acknowledgeable.length) })}
        </Button>
        {acknowledgeable.length === 0 ? (
          <span className="text-xs">{t("oversight.alerts.bulk.none")}</span>
        ) : null}
      </BulkBar>

      {rulesOpen ? <AlertRulesSheet onClose={routeSheet.close} /> : null}
      {dismissing ? (
        <DismissAlertSheet alert={dismissing} onClose={() => setDismissing(null)} />
      ) : null}
      {assigning ? (
        <AssignAlertSheet
          alert={assigning}
          current={assigning.assignedTo?.id ?? null}
          onClose={() => setAssigning(null)}
        />
      ) : null}
      {planning && session.can.planInspections ? (
        <PlanInspectionSheet academyId={planning.academyId} onClose={routeSheet.close} />
      ) : null}
    </PageShell>
  );
}
