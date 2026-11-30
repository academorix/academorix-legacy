import type {
  AcademiesQuery,
  Band,
  OversightSession,
  RegisterFigure,
  RegisterLicenceFilter,
  RegisterRow,
  RegisterSortKey,
  RegisterSummary,
  ReportsThrough,
} from "@academorix/oversight-api";
import { COMPARE_MAX } from "@academorix/oversight-api";
import { useRegisterSummary } from "@academorix/oversight-api/react";
import { CircleInfo, Clock, Plus } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { AcademiesSwitch } from "@/components/academies-switch/academies-switch";
import { ApprovalStateChip } from "@/components/approval-kit/approval-kit";
import { StartRegistrationSheet } from "@/components/start-registration-sheet/start-registration-sheet";
import { BulkBar } from "@/components/bulk-bar/bulk-bar";
import { GateChip, Ltr } from "@/components/case-kit/case-kit";
import { EntityLink } from "@/components/entity-link/entity-link";
import { ExportMenu, type ExportTable } from "@/components/export-menu/export-menu";
import { ALL, type ResourceFilter } from "@/components/kit-console/filters";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import {
  ResourceTable,
  type ResourceColumn,
  type RowAction,
  type SortState,
} from "@/components/kit-console/resource-table";
import { useCursorList } from "@/components/kit-console/use-cursor-list";
import { KpiTile, KpiTiles } from "@/components/kpi/kpi";
import {
  AsOfLine,
  BandChip,
  CountValue,
  OrgTile,
  LicenceChip,
  QueryState,
  usePrivacyText,
  useFindingsText,
  useLicenceLine,
} from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { SPORTS, useOffices } from "@/components/map-filters/map-filters";
import { PlanInspectionSheet } from "@/components/plan-inspection-sheet/plan-inspection-sheet";
import { RECORD_LISTS, useDrawers, useRouteSheet } from "@/functions/drawer.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";

/*
 * The academies register (design canvas, board CcRegister): every academy inside the official's
 * reach, lowest band first. The figures of the head are the server's and each one filters the
 * list; the filters live in the address, so a link from the overview ("?status=expiring") lands
 * on the same list. Athletes are a count, never a list.
 */

const BANDS: readonly Band[] = ["meets", "improving", "below", "provisional", "none"];
const ROUTES: readonly ReportsThrough[] = ["academorix", "portal", "import"];
const STATUSES: readonly RegisterLicenceFilter[] = [
  "any_licensed",
  "licensed",
  "conditions",
  "expiring",
  "lapsed",
  "paused_or_suspended",
  "paused",
  "suspended",
  "revoked",
  "applicant",
];
/** The table's key: its saved layout, and the order an academy's drawer steps through. */
const ACADEMIES_TABLE = RECORD_LISTS.academy;
/** The column a header sorts by, and what the server calls that order. */
const SORTS: Record<string, RegisterSortKey> = {
  academy: "name",
  licence: "licenceExpiry",
  band: "band",
  inspection: "lastInspection",
};

const oneOf = <T extends string>(list: readonly T[], value: string | null): T | undefined =>
  list.find((x) => x === value);

/** The register's filters, read from and written to the address. */
function useRegisterFilters() {
  const [params, setParams] = useSearchParams();
  const filters = {
    scope: params.get("scope") ?? undefined,
    sport: oneOf(SPORTS, params.get("sport")),
    band: oneOf(BANDS, params.get("band")),
    status: oneOf(STATUSES, params.get("status")),
    through: oneOf(ROUTES, params.get("through")),
    sort: Object.keys(SORTS).find((id) => id === params.get("sort")),
    descending: params.get("dir") === "desc",
  };
  const set = (changes: Record<string, string | null | undefined>) =>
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
  return { filters, set };
}

function Figures({
  summary,
  band,
  status,
  onPick,
}: {
  summary: RegisterSummary;
  band: Band | undefined;
  status: RegisterLicenceFilter | undefined;
  onPick: (figure: RegisterFigure) => void;
}) {
  const { t, band: bandWord } = useI18n();
  const { n } = useFmt();
  const label = (f: RegisterFigure) =>
    f.key === "below" ? bandWord("below") : t(`oversight.register.figure.${f.key}`);
  return (
    <KpiTiles
      className="grid-cols-2 @min-[560px]:grid-cols-4 @min-[1100px]:grid-cols-7 [&>*:last-child]:col-span-2 @min-[1100px]:[&>*:last-child]:col-span-1"
      label={t("oversight.register.figures")}
      layout="grid"
    >
      {summary.figures.map((f) => (
        <KpiTile
          key={f.key}
          hint={t(`oversight.register.figureHint.${f.key}`, { detail: n(f.detail ?? 0) })}
          isSelected={(f.filter.band ?? undefined) === band && f.filter.licenceStatus === status}
          label={label(f)}
          value={n(f.count)}
          onPress={() => onPick(f)}
        />
      ))}
    </KpiTiles>
  );
}

const rowId = (row: RegisterRow) => row.academy.id;

function useColumns(): ResourceColumn<RegisterRow>[] {
  const { t, td, text } = useI18n();
  const { n, date } = useFmt();
  const names = useNames();
  const licenceLine = useLicenceLine();
  const findings = useFindingsText();
  return [
    {
      id: "academy",
      header: t("oversight.drawer.academy.label"),
      isPrimary: true,
      sortable: true,
      minWidth: 210,
      cell: (row) => (
        <span className="flex min-w-0 items-center gap-2.5">
          <OrgTile initials={row.initials} />
          <span className="min-w-0">
            <EntityLink className="font-semibold" entity={{ kind: "academy", id: row.academy.id }}>
              {text(row.academy.name)}
            </EntityLink>
            <span className="block text-xs font-normal text-muted">
              {row.place ? `${text(row.place)} · ` : ""}
              {names.office(row.officeId)}
            </span>
            {row.approvalPending ? (
              <span className="mt-1 block">
                <ApprovalStateChip state="pending" />
              </span>
            ) : null}
          </span>
        </span>
      ),
    },
    {
      id: "sports",
      header: t("oversight.drawer.sports"),
      cell: (row) => {
        const [first, ...rest] = row.sports;
        return (
          <span>
            {first ? td(`oversight.sport.${first}`, first) : ""}
            {rest.length ? (
              <span className="text-muted">
                {" "}
                {t("oversight.register.more", { count: rest.length })}
              </span>
            ) : null}
          </span>
        );
      },
    },
    {
      id: "athletes",
      header: t("oversight.overview.kpi.athletes"),
      align: "end",
      cell: (row) =>
        row.athletes ? <CountValue value={row.athletes} /> : t("oversight.drawer.noneYet"),
    },
    {
      id: "licence",
      header: t("oversight.register.col.licence"),
      sortable: true,
      minWidth: 150,
      cell: (row) => (
        <span className="block space-y-1">
          <LicenceChip status={row.licence.status} />
          <span className="block text-xs text-muted">{licenceLine(row.licence)}</span>
          <span className="block text-xs text-muted">
            <Ltr>{row.licence.number}</Ltr>
          </span>
        </span>
      ),
    },
    {
      id: "band",
      header: t("oversight.register.col.band"),
      sortable: true,
      minWidth: 150,
      cell: (row) => (
        <span className="flex min-w-0 flex-col items-start gap-1">
          <BandChip band={row.band} score={row.score} />
          {row.gateFailed ? <GateChip failed /> : null}
          {row.selfDeclared ? (
            <StatusChip
              icon={CircleInfo}
              label={t("oversight.register.selfDeclared", { count: row.selfDeclaredItems ?? 0 })}
              tone="default"
            />
          ) : null}
          {row.figuresFrom ? (
            <StatusChip
              icon={Clock}
              label={t("oversight.register.from", { date: date(row.figuresFrom) })}
              tone="warning"
            />
          ) : null}
        </span>
      ),
    },
    {
      id: "inspection",
      header: t("oversight.drawer.lastInspection"),
      sortable: true,
      cell: (row) => (
        <span className="block space-y-0.5">
          <span className="block whitespace-nowrap">
            {row.lastInspection
              ? date(row.lastInspection.date)
              : t("oversight.register.neverVisited")}
          </span>
          <span className="block text-xs text-muted">
            {row.licence.status === "applicant"
              ? t("oversight.register.beforeLicence")
              : row.openFindings === 0
                ? t("oversight.register.noOpenFindings")
                : t("oversight.register.openFindings", {
                    findings: findings(row.openFindingsBySeverity),
                  })}
            {row.correctiveOverdue > 0
              ? ` · ${t("oversight.register.overdue", { count: n(row.correctiveOverdue) })}`
              : ""}
          </span>
        </span>
      ),
    },
    {
      id: "through",
      header: t("oversight.drawer.reportsThrough"),
      cell: (row) => td(`oversight.through.${row.reportsThrough}`, row.reportsThrough),
    },
  ];
}

/** The register as a file: the rows on the screen, a figure about children as the screen words it. */
function useRegisterExport(rows: readonly RegisterRow[] | undefined): (() => ExportTable) | null {
  const { t, td, text, band: bandWord } = useI18n();
  const { date } = useFmt();
  const names = useNames();
  const privacy = usePrivacyText();
  const licenceLine = useLicenceLine();
  const findings = useFindingsText();
  if (!rows) return null;
  return () => ({
    head: [
      t("oversight.drawer.academy.label"),
      t("oversight.export.col.office"),
      t("oversight.drawer.sports"),
      t("oversight.overview.kpi.athletes"),
      t("oversight.export.col.licenceNumber"),
      t("oversight.register.col.licence"),
      t("oversight.export.col.licenceDate"),
      t("oversight.register.col.band"),
      t("oversight.export.col.score"),
      t("oversight.drawer.lastInspection"),
      t("oversight.export.col.openFindings"),
      t("oversight.export.col.overdue"),
      t("oversight.drawer.reportsThrough"),
    ],
    rows: rows.map((row) => [
      text(row.academy.name),
      names.office(row.officeId),
      row.sports.map((s) => td(`oversight.sport.${s}`, s)).join("; "),
      row.athletes ? privacy.count(row.athletes) : t("oversight.drawer.noneYet"),
      row.licence.number,
      td(`oversight.licence.status.${row.licence.status}`, row.licence.status),
      licenceLine(row.licence),
      bandWord(row.band),
      String(row.score ?? ""),
      row.lastInspection ? date(row.lastInspection.date) : t("oversight.register.neverVisited"),
      findings(row.openFindingsBySeverity),
      String(row.correctiveOverdue),
      td(`oversight.through.${row.reportsThrough}`, row.reportsThrough),
    ]),
  });
}

export function AcademiesScreen({ session }: { session: OversightSession }) {
  const { t, td, text, band: bandWord } = useI18n();
  const { n } = useFmt();
  const navigate = useNavigate();
  const drawers = useDrawers();
  const { filters, set: write } = useRegisterFilters();
  const names = useNames();
  // The sheet is in the address, opened from a row's menu.
  const routeSheet = useRouteSheet();
  const planning = routeSheet.sheet?.name === "plan-inspection" ? routeSheet.sheet : null;
  const adding = routeSheet.sheet?.name === "start-registration";
  const offices = useOffices(session);
  // A link may arrive with an area as its scope: it shows as a chip and can be removed.
  const scopeIsArea = Boolean(filters.scope && !offices.some((o) => o.id === filters.scope));
  // A changed filter or order is another query: the list starts over at its first page.
  const set = write;
  const columns = useColumns();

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

  const sort: SortState | undefined = filters.sort
    ? { column: filters.sort, direction: filters.descending ? "descending" : "ascending" }
    : undefined;
  const query: AcademiesQuery = {
    ...(q ? { q } : {}),
    ...(filters.scope ? { scope: filters.scope } : {}),
    ...(filters.sport ? { sport: filters.sport } : {}),
    ...(filters.band ? { band: filters.band } : {}),
    ...(filters.status ? { licenceStatus: filters.status } : {}),
    ...(filters.through ? { reportsThrough: filters.through } : {}),
    ...(filters.sort ? { sort: SORTS[filters.sort] } : {}),
    ...(filters.descending ? { order: "desc" as const } : {}),
  };
  const summary = useRegisterSummary(filters.scope ? { scope: filters.scope } : {});
  const { resource, paging } = useCursorList("academies", "listAcademies", query, {
    tableId: ACADEMIES_TABLE,
    getId: rowId,
  });

  // The rows chosen for the bulk bar, kept across pages and filters (with what the bar needs of
  // them), and the run of visits being planned for them one academy after another.
  const [picked, setPicked] = useState<ReadonlyMap<string, RegisterRow>>(new Map());
  const [run, setRun] = useState<readonly string[] | null>(null);
  const pickedRows = [...picked.values()];
  const plannable = pickedRows.filter((r) => r.canPlanInspection);
  const onPick = (next: Set<string>) =>
    setPicked((prev) => {
      const kept = new Map<string, RegisterRow>();
      for (const id of next) {
        const row = resource.rows?.find((r) => r.academy.id === id) ?? prev.get(id);
        if (row) kept.set(id, row);
      }
      return kept;
    });
  const nextOfRun = run?.[0];
  const nextRow = nextOfRun ? picked.get(nextOfRun) : undefined;
  const exportRegister = useRegisterExport(resource.rows);

  const pick = (key: string) => (value: string) => set({ [key]: value === ALL ? null : value });
  const tableFilters: ResourceFilter[] = [
    ...(offices.length > 1 || scopeIsArea
      ? [
          {
            id: "scope",
            label: t("oversight.scope.label"),
            allLabel: t("oversight.scope.all"),
            options: [
              ...offices.map((o) => ({ id: o.id, label: text(o.name) })),
              ...(scopeIsArea && filters.scope
                ? [{ id: filters.scope, label: names.area(filters.scope) }]
                : []),
            ],
            value: filters.scope ?? ALL,
            onChange: pick("scope"),
          },
        ]
      : []),
    {
      id: "sport",
      label: t("oversight.map.filter.sport"),
      allLabel: t("oversight.map.filter.allSports"),
      options: SPORTS.map((s) => ({ id: s, label: td(`oversight.sport.${s}`, s) })),
      value: filters.sport ?? ALL,
      onChange: pick("sport"),
    },
    {
      id: "band",
      label: t("oversight.register.col.band"),
      allLabel: t("oversight.register.allBands"),
      options: BANDS.map((b) => ({ id: b, label: bandWord(b) })),
      value: filters.band ?? ALL,
      onChange: pick("band"),
    },
    {
      id: "status",
      label: t("oversight.register.col.licence"),
      allLabel: t("oversight.map.filter.all"),
      options: STATUSES.map((s) => ({
        id: s,
        label:
          s === "any_licensed"
            ? t("oversight.map.status.anyLicensed")
            : s === "paused_or_suspended"
              ? t("oversight.register.figure.paused_or_suspended")
              : td(`oversight.licence.status.${s}`, s),
      })),
      value: filters.status ?? ALL,
      onChange: pick("status"),
    },
    {
      id: "through",
      label: t("oversight.map.filter.through"),
      allLabel: t("oversight.map.filter.allRoutes"),
      options: ROUTES.map((r) => ({ id: r, label: td(`oversight.through.${r}`, r) })),
      value: filters.through ?? ALL,
      onChange: pick("through"),
    },
  ];

  const rowActions: RowAction<RegisterRow>[] = [
    {
      id: "page",
      label: t("oversight.drawer.openPage"),
      isAvailable: (row) => row.canOpen,
      onAction: (row) => void navigate(`/academies/${encodeURIComponent(row.academy.id)}`),
    },
    {
      id: "plan",
      label: t("oversight.plan.action"),
      isAvailable: (row) => row.canPlanInspection,
      onAction: (row) => {
        setRun(null);
        routeSheet.open("plan-inspection", row.academy.id);
      },
    },
    {
      id: "compare",
      label: t("oversight.compare.rowAction"),
      onAction: (row) =>
        void navigate(`/academies/compare?ids=${encodeURIComponent(row.academy.id)}`),
    },
    {
      id: "request",
      label: t("oversight.academy.requestRecords"),
      isAvailable: () => session.can.requestRecords,
      onAction: (row) =>
        void navigate(`/requests/new?academy=${encodeURIComponent(row.academy.id)}`),
    },
  ];

  return (
    <PageShell variant="list">
      <PageHeader
        actions={
          <>
            <Button
              size="sm"
              variant="secondary"
              onPress={() => void navigate("/academies/compare")}
            >
              {t("oversight.compare.action")}
            </Button>
            <ExportMenu
              build={exportRegister}
              filters={{
                ...(query.q ? { q: query.q } : {}),
                ...(query.scope ? { scope: query.scope } : {}),
                ...(query.sport ? { sport: query.sport } : {}),
                ...(query.band ? { band: query.band } : {}),
                ...(query.licenceStatus ? { licenceStatus: query.licenceStatus } : {}),
                ...(query.reportsThrough ? { reportsThrough: query.reportsThrough } : {}),
              }}
              session={session}
              surface="register"
            />
            <Button
              size="sm"
              variant="secondary"
              onPress={() => void navigate("/academies/applications")}
            >
              {t("oversight.applications.action")}
            </Button>
            {summary.data?.canAdd ? (
              <Button
                size="sm"
                variant="primary"
                onPress={() => routeSheet.open("start-registration")}
              >
                <Plus aria-hidden className="size-4" />
                {t("oversight.registration.action")}
              </Button>
            ) : null}
            <AcademiesSwitch current="register" session={session} />
          </>
        }
        count={summary.data ? n(summary.data.total) : undefined}
        description={
          summary.data ? (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                {t("oversight.register.through", {
                  academorix: n(summary.data.reportsThrough.academorix),
                  portal: n(summary.data.reportsThrough.portal),
                  import: n(summary.data.reportsThrough.import),
                })}
              </span>
              <AsOfLine at={summary.data.workedOutAt} />
            </span>
          ) : undefined
        }
        title={t("oversight.nav.academies")}
      />

      <QueryState query={summary} rows={2}>
        {(data) => (
          <Figures
            band={filters.band}
            status={filters.status}
            summary={data}
            onPick={(f) =>
              set({ band: f.filter.band ?? null, status: f.filter.licenceStatus ?? null })
            }
          />
        )}
      </QueryState>

      <ResourceTable
        ariaLabel={t("oversight.nav.academies")}
        columns={columns}
        filters={tableFilters}
        getRowId={rowId}
        minWidth={1040}
        noMatchHint={
          resource.total !== undefined && resource.total > 0
            ? t("oversight.register.empty.counted", { total: n(resource.total) })
            : undefined
        }
        paging={paging}
        resource={resource}
        rowActions={rowActions}
        rowTitle={(row) => text(row.academy.name)}
        onRowAction={(row) => drawers.open({ kind: "academy", id: row.academy.id })}
        search={{ value: typed, onChange: setTyped, label: t("oversight.register.search") }}
        selection={{ selected: new Set(picked.keys()), onChange: onPick }}
        sort={sort}
        summary={
          !sort && resource.total !== undefined
            ? t("oversight.register.listed", {
                shown: n(paging.loaded),
                total: n(resource.total),
              })
            : undefined
        }
        tableId={ACADEMIES_TABLE}
        onClearAll={() => {
          setTyped("");
          setQ("");
          set({ scope: null, sport: null, band: null, status: null, through: null });
        }}
        onSortChange={(next) =>
          set({ sort: next.column, dir: next.direction === "descending" ? "desc" : null })
        }
      />

      <BulkBar
        count={picked.size}
        label={t("oversight.bulk.label")}
        onClear={() => setPicked(new Map())}
      >
        <Button
          isDisabled={picked.size > COMPARE_MAX}
          size="sm"
          variant="secondary"
          onPress={() =>
            void navigate(
              `/academies/compare?ids=${[...picked.keys()].map(encodeURIComponent).join(",")}`,
            )
          }
        >
          {t("oversight.bulk.compare", { count: n(picked.size) })}
        </Button>
        {picked.size > COMPARE_MAX ? (
          <span className="text-xs">{t("oversight.bulk.compareMax", { max: n(COMPARE_MAX) })}</span>
        ) : null}
        {session.can.planInspections ? (
          <Button
            isDisabled={plannable.length === 0}
            size="sm"
            variant="ghost"
            onPress={() => {
              const [first, ...rest] = plannable;
              if (!first) return;
              setRun(rest.map((r) => r.academy.id));
              routeSheet.open("plan-inspection", first.academy.id);
            }}
          >
            {t("oversight.bulk.plan")}
          </Button>
        ) : null}
        {session.can.planInspections && plannable.length === 0 ? (
          <span className="text-xs">{t("oversight.bulk.planNone")}</span>
        ) : null}
      </BulkBar>

      {planning && session.can.planInspections ? (
        <PlanInspectionSheet
          key={planning.academyId ?? "none"}
          academyId={planning.academyId}
          finishNote={
            run && nextRow
              ? t("oversight.bulk.planNext", { academy: text(nextRow.academy.name) })
              : undefined
          }
          onClose={() => {
            setRun(null);
            routeSheet.close();
          }}
          onFinished={
            run
              ? () => {
                  const [next, ...rest] = run;
                  if (next) {
                    setRun(rest);
                    routeSheet.replace("plan-inspection", next);
                  } else {
                    setRun(null);
                    setPicked(new Map());
                    routeSheet.close();
                  }
                }
              : undefined
          }
        />
      ) : null}
      {adding && summary.data?.canAdd ? (
        <StartRegistrationSheet onClose={routeSheet.close} />
      ) : null}
    </PageShell>
  );
}
