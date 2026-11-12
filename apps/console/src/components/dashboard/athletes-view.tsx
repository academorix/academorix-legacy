import { isApiError, type AdminAthleteQuery, type AdminAthleteRow } from "@academorix/api";
import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import {
  useAdminAthletePage,
  useAdminTeams,
  useApi,
  useBulkUpdateAthletes,
  useStartThread,
  useLoadRecordRefs,
} from "@academorix/api/react";
import {
  ATHLETE_STATUS_ACTIONS,
  formatMoney,
  fullName,
  sport,
  type AthleteStatusAction,
  type Id,
} from "@academorix/domain";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Envelope,
  Funnel,
  PersonPlus,
} from "@gravity-ui/icons";
import { Button, Card, Checkbox, Dropdown, Label, Skeleton } from "@heroui/react";
import { notify } from "@/components/platform/notify";
import { DisplayId } from "@/components/platform/records/display-id";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { clsx } from "clsx";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";

import {
  ATHLETE_STATUS,
  AthleteStatusChip,
  EligibilityBadge,
  eligibilityLabel,
} from "./athletes/chips";
import {
  BUILT_IN_VIEWS,
  importLegacyViews,
  LEGACY_VIEWS_KEY,
  NO_FILTERS,
  sameFilters,
  type AthleteFilters,
} from "./athletes/filters";
import {
  STATUS_ACTION_LABEL,
  STATUS_ACTION_PAST,
  StatusActionDialog,
} from "./athletes/status-dialog";
import { useAllowed } from "./athletes/use-allowed";
import { BulkMessageSheet, type MessageTarget } from "./bulk/bulk-message-sheet";
import { useT } from "@/lib/i18n";

import { KpiStrip, MetricKpi } from "./analytics";
import {
  BulkActionBar,
  downloadCsv,
  ResourcePageHeader,
  SavedViewsMenu,
  toCsv,
  useIsDesktopTable,
  withDisplayIdColumn,
  type BulkAction,
  type ResourceColumn,
  FilterBar,
  ShortcutButton,
} from "./crud";
import {
  deleteView,
  readMemory,
  saveView,
  viewFromState,
  writeMemory,
  type TableView,
} from "./crud/table-memory";
import { OverlaySheet, ResourceDrawer, usePublishListOrder } from "./drawer";
import { ALL, FilterSelect, SearchFilter, useDebounced } from "./filters";
import { formatDate, percent } from "./format";
import { SportTag } from "./programme";
import { SpotIllustration } from "./spot-illustration";
import { RoleAvatar } from "./role-avatar";
import { ErrorNote } from "./ui";
import { useAllOfLevel } from "@academorix/tenancy";

/*
 * /athletes — the M2 athletes list. Server-paged (cursor) through `useAdminAthletePage`;
 * search and every filter run in the API. Saved views (built-in + your own), row
 * selection across pages with the HeroUI Pro ActionBar (suspend, reactivate, archive,
 * export CSV, message guardians), and row → the profile drawer (/people/athletes/:id).
 * Register (/people/athletes/new) and Import (/people/athletes/import) are route overlays.
 * Buttons follow the role matrix (useCan); the server still decides every write.
 */

const PAGE_SIZE = 25;
/** `bulkUpdateAthletes` takes at most this many ids per call. */
const BULK_MAX = 200;

type T = Translate<AcademorixMessageKey>;

const STATUS_OPTIONS = (t: T) => [
  { id: "active", label: t("console.athletes.status.active") },
  { id: "suspended", label: t("console.athletes.status.suspended") },
  { id: "archived", label: t("console.athletes.status.archived") },
  { id: "everyone", label: t("console.athletes.list.statusEveryone") },
];
const ELIGIBILITY_OPTIONS = (t: T) => [
  { id: "eligible", label: t("console.athletes.eligibility.eligible") },
  { id: "action_needed", label: t("console.athletes.eligibility.actionNeeded") },
  { id: "ineligible", label: t("console.athletes.eligibility.ineligible") },
];
const DOCUMENT_OPTIONS = (t: T) => [
  { id: "any", label: t("console.athletes.list.docExpiringOrExpired") },
  { id: "expiring", label: t("console.athletes.list.docExpiring30") },
  { id: "expired", label: t("console.athletes.document.expired") },
];

const val = (v: string) => (v === ALL ? undefined : v);

function toQuery(f: AthleteFilters, q: string): AdminAthleteQuery {
  return {
    q: q || undefined,
    status:
      f.status === "everyone" ? "all" : (val(f.status) as AdminAthleteQuery["status"] | undefined),
    sportKey: val(f.sportKey) as AdminAthleteQuery["sportKey"],
    teamId: val(f.teamId) as AdminAthleteQuery["teamId"],
    branchScopeId: val(f.branchScopeId) as AdminAthleteQuery["branchScopeId"],
    eligibility: val(f.eligibility) as AdminAthleteQuery["eligibility"],
    documentAlert: val(f.documentAlert) as AdminAthleteQuery["documentAlert"],
  };
}

const primaryGuardian = (r: AdminAthleteRow) =>
  r.guardians.find((g) => g.isPrimary) ?? r.guardians[0] ?? null;

function docNote(t: T, r: AdminAthleteRow): string | null {
  const { expired, expiring, missing } = r.documentAlerts;
  const parts = [
    expired ? t("console.athletes.list.docExpired", { count: expired }) : null,
    missing ? t("console.athletes.list.docMissing", { count: missing }) : null,
    expiring ? t("console.athletes.list.docExpiring", { count: expiring }) : null,
  ].filter(Boolean);
  return parts.length ? t("console.athletes.list.docNote", { parts: parts.join(", ") }) : null;
}

function Photo({ row, size = "size-8" }: { row: AdminAthleteRow; size?: string }) {
  return row.athlete.photoUrl ? (
    <img
      alt=""
      className={clsx(size, "shrink-0 rounded-full object-cover")}
      src={row.athlete.photoUrl}
    />
  ) : (
    <RoleAvatar
      className={size}
      name={fullName(row.athlete)}
      avatar={row.athlete.avatar}
      dateOfBirth={row.athlete.dateOfBirth}
      joinedOn={row.athlete.joinedOn}
      role="athlete"
      seed={row.athlete.id}
      sportKey={row.sports[0]}
    />
  );
}

/** Columns: the grid on md+ and the CSV export share them. */
const makeColumns = (t: T): readonly ResourceColumn<AdminAthleteRow>[] => [
  {
    id: "name",
    header: t("console.athletes.profile.athlete"),
    isPrimary: true,
    minWidth: 220,
    value: (r) => fullName(r.athlete),
    cell: (r) => (
      <span className="flex items-center gap-3">
        <Photo row={r} />
        <span className="min-w-0">
          <span className="block truncate font-semibold">{fullName(r.athlete)}</span>
          {r.openTransfer ? (
            <span className="type-small block text-muted">
              {t(
                r.openTransfer.status === "requested"
                  ? "console.athletes.enrollments.transferAwaiting"
                  : "console.athletes.enrollments.transferApproved",
                { team: r.openTransfer.toTeamName },
              )}
            </span>
          ) : null}
        </span>
      </span>
    ),
  },
  {
    id: "displayId",
    header: t("console.records.idColumn"),
    minWidth: 180,
    card: "field",
    csv: false,
    cell: (r) => <DisplayId publicId={r.athlete.id} />,
  },
  {
    id: "age",
    header: t("console.athletes.list.age"),
    align: "end",
    width: 72,
    value: (r) => r.age,
  },
  {
    id: "sport",
    header: t("console.athletes.list.sport"),
    value: (r) => r.sports.map((k) => sport(k).name).join("; "),
    cell: (r) =>
      r.sports.length ? (
        <span className="flex flex-wrap gap-1.5">
          {r.sports.map((k) => (
            <SportTag key={k} sportKey={k} />
          ))}
        </span>
      ) : (
        <span className="text-muted">—</span>
      ),
  },
  {
    id: "team",
    header: t("console.athletes.register.team"),
    value: (r) => r.teams.map((x) => x.name).join("; "),
    cell: (r) =>
      r.teams.length ? (
        <span className="type-small">{r.teams.map((x) => x.name).join(", ")}</span>
      ) : (
        <span className="text-muted">{t("console.athletes.eligibility.notPlaced")}</span>
      ),
  },
  {
    id: "status",
    header: t("console.athletes.field.status"),
    value: (r) => t(ATHLETE_STATUS[r.athlete.status].label),
    cell: (r) => <AthleteStatusChip status={r.athlete.status} />,
  },
  {
    id: "eligibility",
    header: t("console.athletes.field.eligibility"),
    value: (r) => [t(eligibilityLabel(r.eligibility)), docNote(t, r)].filter(Boolean).join(" — "),
    cell: (r) => (
      <span className="flex flex-col items-start gap-1">
        <EligibilityBadge status={r.eligibility} />
        {docNote(t, r) ? <span className="type-small text-muted">{docNote(t, r)}</span> : null}
      </span>
    ),
  },
  {
    id: "guardian",
    header: t("console.athletes.guardian.title"),
    value: (r) => primaryGuardian(r)?.name ?? "",
    cell: (r) => {
      const g = primaryGuardian(r);
      if (!g) return <span className="text-muted">{t("console.athletes.list.none")}</span>;
      return (
        <span className="min-w-0 type-small">
          <span className="block truncate">{g.name}</span>
          {r.guardians.length > 1 ? (
            <span className="type-small text-muted">
              {t("console.athletes.list.more", { count: r.guardians.length - 1 })}
            </span>
          ) : null}
        </span>
      );
    },
  },
  {
    id: "balance",
    header: t("console.athletes.profile.billing.balance"),
    align: "end",
    value: (r) => (r.balance ? formatMoney(r.balance) : ""),
    cell: (r) =>
      r.balance ? (
        <span className="type-data">{formatMoney(r.balance)}</span>
      ) : (
        <span className="text-muted">{t("console.athletes.profile.billing.nothingDue")}</span>
      ),
  },
  {
    id: "lastAttended",
    header: t("console.athletes.list.lastAttended"),
    value: (r) => r.lastAttendedOn ?? "",
    cell: (r) => (
      <span className="type-small">
        {r.lastAttendedOn ? formatDate(r.lastAttendedOn) : <span className="text-muted">—</span>}
        {r.attendanceRate !== null ? (
          <span className="type-small block text-muted">
            {t("console.athletes.list.overall", { rate: percent(r.attendanceRate) })}
          </span>
        ) : null}
      </span>
    ),
  },
];

export function AthletesView() {
  const t = useT();
  const allOf = useAllOfLevel();
  const COLUMNS = useMemo(() => makeColumns(t), [t]);
  const loadRefs = useLoadRecordRefs();
  // CSV exports carry each athlete's display id (the import reads it back).
  const exportCsv = async (name: string, list: readonly AdminAthleteRow[]) => {
    let columns = COLUMNS;
    try {
      const refs = await loadRefs(list.map((r) => r.athlete.id));
      columns = withDisplayIdColumn(COLUMNS, refs, (r) => r.athlete.id);
    } catch (e) {
      // The file still downloads, without the ID column; the toast says why.
      notify.apiError(e);
    }
    downloadCsv(name, toCsv(columns, list));
  };
  const navigate = useNavigate();
  // The Progress and Assessments nav items land here with ?tab=card|assessment: open the profile on
  // its card tab, where the card and the assessment entry live (rows 3.5).
  const [params] = useSearchParams();
  const profileTab = ["card", "assessment"].includes(params.get("tab") ?? "") ? "?tab=card" : "";
  const api = useApi();
  const desktop = useIsDesktopTable();
  const canCreate = useAllowed("athletes", "create");
  const canImport = useAllowed("athletes", "import");
  const canStatus = useAllowed("athletes", "status");

  // --- filters, search, views ---------------------------------------------------------
  const [filters, setFilters] = useState<AthleteFilters>(NO_FILTERS);
  const [text, setText] = useState("");
  const q = useDebounced(text.trim(), 250);

  // --- personal views from table-memory ------------------------------------------------
  const [personalViews, setPersonalViews] = useState<TableView[]>(() => {
    const memory = readMemory("athletes");
    // One-time import from legacy localStorage
    try {
      const legacyRaw = window.localStorage.getItem(LEGACY_VIEWS_KEY);
      if (legacyRaw) {
        const legacy = importLegacyViews(JSON.parse(legacyRaw));
        if (legacy.length > 0) {
          const converted: TableView[] = legacy.map((v) => ({
            id: v.id,
            label: v.label,
            filters: v.filters,
          }));
          const merged = converted.reduce((acc, view) => saveView(acc, view), memory.views ?? []);
          writeMemory("athletes", { ...memory, views: merged });
          try {
            window.localStorage.removeItem(LEGACY_VIEWS_KEY);
          } catch {
            // storage blocked: ignore
          }
          return merged;
        }
      }
    } catch {
      // malformed legacy data: ignore
    }
    return memory.views ?? [];
  });

  const allViews = useMemo(
    () => [
      ...BUILT_IN_VIEWS.map((v) => (v.nameKey ? { ...v, name: t(v.nameKey) } : v)),
      ...personalViews.map((v) => ({
        id: v.id,
        name: v.label,
        filters: { ...NO_FILTERS, ...v.filters } as AthleteFilters,
        builtIn: false,
      })),
    ],
    [personalViews, t],
  );
  const activeView = allViews.find((v) => sameFilters(v.filters, filters)) ?? null;
  const setFilter = (k: keyof AthleteFilters, v: string) => setFilters((f) => ({ ...f, [k]: v }));
  const [pickerOpen, setPickerOpen] = useState(false);

  const teams = useAdminTeams();
  const options = useMemo(() => {
    const list = teams.data ?? [];
    const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label);
    const branches = new Map<string, string>();
    const sports = new Set<string>();
    for (const row of list) {
      branches.set(row.team.branchScopeId, row.branchName);
      sports.add(row.team.sportKey);
    }
    return {
      teams: list.map((row) => ({ id: row.team.id as string, label: row.team.name })).sort(byLabel),
      branches: [...branches].map(([id, label]) => ({ id, label })).sort(byLabel),
      sports: [...sports].map((k) => ({ id: k, label: sport(k).name })).sort(byLabel),
    };
  }, [teams.data]);

  // --- cursor paging --------------------------------------------------------------------
  const base = useMemo(() => toQuery(filters, q), [filters, q]);
  const baseKey = JSON.stringify(base);
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const [pageIndex, setPageIndex] = useState(0);
  useEffect(() => {
    setCursors([undefined]);
    setPageIndex(0);
  }, [baseKey]);
  const page = useAdminAthletePage({ ...base, cursor: cursors[pageIndex], limit: PAGE_SIZE });
  // A cursor the server no longer recognises (data changed underneath) → start over.
  useEffect(() => {
    if (isApiError(page.error, "invalid_argument") && pageIndex > 0) {
      setCursors([undefined]);
      setPageIndex(0);
    }
  }, [page.error, pageIndex]);
  const rows = page.data?.items;
  const total = page.data?.total ?? 0;

  const next = () => {
    const c = page.data?.nextCursor;
    if (!c) return;
    setCursors((cs) => [...cs.slice(0, pageIndex + 1), c]);
    setPageIndex((i) => i + 1);
  };

  /** Every row matching the current filters (for "Select all" and export), up to `cap`. */
  const fetchAll = async (cap: number) => {
    const out: AdminAthleteRow[] = [];
    let cursor: string | undefined;
    do {
      const p = await api.adminAthletePage({ ...base, cursor, limit: 100 });
      out.push(...p.items);
      cursor = p.nextCursor ?? undefined;
    } while (cursor && out.length < cap);
    return out.slice(0, cap);
  };

  // --- selection (kept across pages) -----------------------------------------------------
  const [selected, setSelected] = useState<Map<string, AdminAthleteRow>>(new Map());
  useEffect(() => setSelected(new Map()), [baseKey]);
  const pageIds = useMemo(() => (rows ?? []).map((r) => r.athlete.id as string), [rows]);
  // The athlete drawer steps through this page of the list, as filtered and sorted (T18).
  usePublishListOrder("athletes", pageIds);
  const toggle = (list: readonly AdminAthleteRow[], on: boolean) =>
    setSelected((s) => {
      const n = new Map(s);
      for (const r of list) {
        if (on) n.set(r.athlete.id, r);
        else n.delete(r.athlete.id);
      }
      return n;
    });

  // --- status actions (row + bulk) -------------------------------------------------------
  const bulk = useBulkUpdateAthletes();
  const [pending, setPending] = useState<{
    action: AthleteStatusAction;
    rows: readonly AdminAthleteRow[];
    done: () => void;
  } | null>(null);

  /** Resolves when the reason dialog closes (so the ActionBar clears after it). */
  const askStatus = (action: AthleteStatusAction, list: readonly AdminAthleteRow[]) =>
    new Promise<void>((done) => setPending({ action, rows: list, done }));

  const runStatus = async (reason: string) => {
    if (!pending) return;
    const { action, rows: list } = pending;
    const result = await bulk.mutateAsync({
      athleteIds: list.map((r) => r.athlete.id as Id<"athlete">).slice(0, BULK_MAX),
      action: { kind: "status", action, reason: reason || undefined },
    });
    const verb = t(STATUS_ACTION_PAST[action]);
    const names = new Map(list.map((r) => [r.athlete.id as string, fullName(r.athlete)]));
    if (result.failed.length === 0) {
      notify.success(
        result.updated.length === 1
          ? t("console.athletes.list.bulkOne", {
              name: names.get(result.updated[0]!) ?? t("console.athletes.profile.athlete"),
              status: verb,
            })
          : t("console.athletes.list.bulkMany", { count: result.updated.length, status: verb }),
      );
    } else {
      const first = result.failed[0]!;
      notify.warning(
        t("console.athletes.list.bulkPartial", {
          updated: result.updated.length,
          status: verb,
          failed: result.failed.length,
        }),
        {
          description: `${names.get(first.athleteId) ?? t("console.athletes.list.anAthlete")}: ${first.reason}${
            result.failed.length > 1
              ? ` ${t("console.athletes.list.andMore", { count: result.failed.length - 1 })}`
              : ""
          }`,
        },
      );
    }
  };

  const statusBulk: BulkAction<AdminAthleteRow>[] = canStatus
    ? (["suspend", "reactivate", "archive"] as const).map((action) => ({
        id: action,
        label: t(STATUS_ACTION_LABEL[action]),
        tone: action === "archive" ? ("danger" as const) : undefined,
        onAction: (list: readonly AdminAthleteRow[]) => askStatus(action, list),
      }))
    : [];
  // One private thread per athlete with their guardians (never one thread across families).
  const startThread = useStartThread();
  const canMessage = useAllowed("messages", "list");
  const [messaging, setMessaging] = useState<readonly MessageTarget[] | null>(null);
  const messageGuardians = (list: readonly AdminAthleteRow[]) => {
    const reachable = list.filter((r) => r.guardians.length > 0);
    if (reachable.length < list.length)
      notify.warning(
        t("console.athletes.list.noGuardians", { count: list.length - reachable.length }),
      );
    if (!reachable.length) return;
    setMessaging(
      reachable.map((r) => ({
        id: r.athlete.id,
        label: fullName(r.athlete),
        send: (m) =>
          startThread.mutateAsync({
            ...m,
            userIds: r.guardians.map((g) => g.userId),
            athleteId: r.athlete.id,
          }),
      })),
    );
  };
  const bulkActions: BulkAction<AdminAthleteRow>[] = [
    ...statusBulk,
    ...(canMessage
      ? [
          {
            id: "message",
            label: t("console.athletes.list.messageGuardians"),
            icon: <Envelope aria-hidden className="size-4" />,
            onAction: messageGuardians,
          },
        ]
      : []),
  ];

  const exportAll = async () => {
    try {
      const all = await fetchAll(2000);
      await exportCsv("athletes", all);
    } catch (e) {
      notify.apiError(e);
    }
  };

  // --- render ---------------------------------------------------------------------------
  const activeCount = (Object.keys(NO_FILTERS) as (keyof AthleteFilters)[]).filter(
    (k) => filters[k] !== ALL,
  ).length;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const open = (r: AdminAthleteRow) => void navigate(`${r.athlete.id}${profileTab}`);

  // The desktop toolbar draws these as "+ Filter" and chips (#44); the phone sheet as selects.
  const filterDefs: readonly {
    id: keyof AthleteFilters;
    label: string;
    allLabel: string;
    options: readonly { id: string; label: string }[];
  }[] = [
    {
      id: "status",
      label: t("console.athletes.field.status"),
      allLabel: t("console.athletes.list.currentAthletes"),
      options: STATUS_OPTIONS(t),
    },
    {
      id: "sportKey",
      label: t("console.athletes.list.sport"),
      allLabel: t("console.athletes.list.allSports"),
      options: options.sports,
    },
    {
      id: "branchScopeId",
      label: t("console.athletes.register.branch"),
      allLabel: allOf("branch", t("console.athletes.list.allBranches")),
      options: options.branches,
    },
    {
      id: "teamId",
      label: t("console.athletes.register.team"),
      allLabel: allOf("team", t("console.athletes.list.allTeams")),
      options: options.teams,
    },
    {
      id: "eligibility",
      label: t("console.athletes.field.eligibility"),
      allLabel: t("console.athletes.list.anyEligibility"),
      options: ELIGIBILITY_OPTIONS(t),
    },
    {
      id: "documentAlert",
      label: t("console.athletes.profile.tab.documents"),
      allLabel: t("console.athletes.list.anyDocuments"),
      options: DOCUMENT_OPTIONS(t),
    },
  ];
  const filterControls = (
    <>
      <FilterSelect
        allLabel={t("console.athletes.list.currentAthletes")}
        className="w-full min-w-0 sm:w-48"
        label={t("console.athletes.field.status")}
        options={STATUS_OPTIONS(t)}
        value={filters.status}
        onChange={(v) => setFilter("status", v)}
      />
      <FilterSelect
        allLabel={t("console.athletes.list.allSports")}
        className="w-full min-w-0 sm:w-40"
        label={t("console.athletes.list.sport")}
        options={options.sports}
        value={filters.sportKey}
        onChange={(v) => setFilter("sportKey", v)}
      />
      <FilterSelect
        allLabel={allOf("branch", t("console.athletes.list.allBranches"))}
        className="w-full min-w-0 sm:w-48"
        label={t("console.athletes.register.branch")}
        options={options.branches}
        value={filters.branchScopeId}
        onChange={(v) => setFilter("branchScopeId", v)}
      />
      <FilterSelect
        allLabel={allOf("team", t("console.athletes.list.allTeams"))}
        className="w-full min-w-0 sm:w-48"
        label={t("console.athletes.register.team")}
        options={options.teams}
        value={filters.teamId}
        onChange={(v) => setFilter("teamId", v)}
      />
      <FilterSelect
        allLabel={t("console.athletes.list.anyEligibility")}
        className="w-full min-w-0 sm:w-44"
        label={t("console.athletes.field.eligibility")}
        options={ELIGIBILITY_OPTIONS(t)}
        value={filters.eligibility}
        onChange={(v) => setFilter("eligibility", v)}
      />
      <FilterSelect
        allLabel={t("console.athletes.list.anyDocuments")}
        className="w-full min-w-0 sm:w-48"
        label={t("console.athletes.profile.tab.documents")}
        options={DOCUMENT_OPTIONS(t)}
        value={filters.documentAlert}
        onChange={(v) => setFilter("documentAlert", v)}
      />
    </>
  );

  let body: ReactNode;
  if (page.isError && !rows) {
    body = <ErrorNote error={page.error} onRetry={() => void page.refetch()} />;
  } else if (!rows) {
    body = <LoadingRows />;
  } else if (rows.length === 0) {
    const nothing = !q && activeCount === 0;
    body = (
      <EmptyState className="py-12">
        <EmptyState.Header>
          {nothing ? (
            <EmptyState.Media>
              <SpotIllustration className="max-w-[168px]" name="onboarding" />
            </EmptyState.Media>
          ) : null}
          <EmptyState.Title>
            {nothing
              ? t("console.athletes.list.emptyTitle")
              : t("console.athletes.list.noMatchTitle")}
          </EmptyState.Title>
          <EmptyState.Description>
            {nothing
              ? t("console.athletes.list.emptyBody")
              : t("console.athletes.list.noMatchBody")}
          </EmptyState.Description>
        </EmptyState.Header>
        {!nothing ? (
          <EmptyState.Content>
            <Button
              size="sm"
              variant="secondary"
              onPress={() => {
                setFilters(NO_FILTERS);
                setText("");
              }}
            >
              {t("console.athletes.list.clearFilters")}
            </Button>
          </EmptyState.Content>
        ) : null}
      </EmptyState>
    );
  } else if (desktop) {
    const grid: DataGridColumn<AdminAthleteRow>[] = COLUMNS.map((c) => ({
      id: c.id,
      header: c.header,
      isRowHeader: c.isPrimary,
      align: c.align,
      width: c.width,
      minWidth: c.minWidth,
      cellClassName: c.align === "end" ? "type-data" : undefined,
      cell: (row: AdminAthleteRow) => (c.cell ? c.cell(row) : (c.value?.(row) ?? "—")),
    }));
    grid.push({
      id: "__actions",
      header: <span className="sr-only">{t("console.athletes.list.actions")}</span>,
      width: 56,
      minWidth: 56,
      align: "end",
      cell: (row) => (
        <RowMenu
          canStatus={canStatus}
          row={row}
          onOpen={() => open(row)}
          onStatus={(a) => void askStatus(a, [row])}
        />
      ),
    });
    body = (
      <DataGrid<AdminAthleteRow>
        showSelectionCheckboxes
        aria-label={t("console.athletes.list.gridLabel")}
        className={clsx(page.isFetching && "opacity-70 transition-opacity")}
        columns={grid}
        contentClassName="min-w-[1040px] [&_thead]:sticky [&_thead]:top-0 [&_thead]:z-[2]"
        data={[...rows]}
        getRowId={(r) => r.athlete.id}
        scrollContainerClassName="max-h-[min(70vh,760px)] overflow-auto"
        selectedKeys={new Set(pageIds.filter((id) => selected.has(id)))}
        selectionMode="multiple"
        variant="secondary"
        onRowAction={(key) => void navigate(`${String(key)}${profileTab}`)}
        onSelectionChange={(keys) => {
          const on = keys === "all" ? new Set(pageIds) : new Set([...keys].map(String));
          setSelected((s) => {
            const n = new Map(s);
            for (const r of rows) {
              if (on.has(r.athlete.id)) n.set(r.athlete.id, r);
              else n.delete(r.athlete.id);
            }
            return n;
          });
        }}
      />
    );
  } else {
    body = (
      <div>
        <div className="flex items-center justify-between gap-3 px-4 py-2">
          <Checkbox
            isIndeterminate={
              pageIds.some((id) => selected.has(id)) && !pageIds.every((id) => selected.has(id))
            }
            isSelected={pageIds.length > 0 && pageIds.every((id) => selected.has(id))}
            variant="secondary"
            onChange={(on) => toggle(rows, on)}
          >
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              <span className="type-small">{t("console.athletes.list.selectPage")}</span>
            </Checkbox.Content>
          </Checkbox>
        </div>
        <ul
          aria-label={t("console.athletes.list.title")}
          className="divide-y divide-separator border-t border-separator"
        >
          {rows.map((r) => (
            <AthleteCard
              key={r.athlete.id}
              canStatus={canStatus}
              isSelected={selected.has(r.athlete.id)}
              row={r}
              onOpen={() => open(r)}
              onSelect={(on) => toggle([r], on)}
              onStatus={(a) => void askStatus(a, [r])}
            />
          ))}
        </ul>
      </div>
    );
  }

  const from = total === 0 ? 0 : pageIndex * PAGE_SIZE + 1;
  const to = Math.min(pageIndex * PAGE_SIZE + (rows?.length ?? 0), total);

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={page.data?.total}
        description={t("console.athletes.list.description")}
        module="M2"
        primary={
          canCreate
            ? {
                label: t("console.athletes.register.title"),
                module: "M2",
                onPress: () => void navigate("new"),
              }
            : undefined
        }
        secondary={
          canCreate || canImport ? (
            <>
              {canCreate ? (
                <Button
                  className="max-sm:flex-1"
                  variant="secondary"
                  onPress={() => void navigate("quick-add")}
                >
                  <PersonPlus aria-hidden className="size-4" />
                  {t("console.athletes.quickAdd.title")}
                </Button>
              ) : null}
              {canImport ? (
                <ShortcutButton
                  shortcut="pageImport"
                  className="max-sm:flex-1"
                  variant="secondary"
                  onPress={() => void navigate("import")}
                >
                  <ArrowUpFromLine aria-hidden className="size-4" />
                  {t("console.athletes.list.importCsv")}
                </ShortcutButton>
              ) : null}
            </>
          ) : undefined
        }
        status="live"
        title={t("console.athletes.list.title")}
      />

      <AthleteStrip filters={filters} onFilters={setFilters} />

      <Card className={clsx("min-w-0 gap-0 p-0", selected.size > 0 && "mb-24")}>
        <div className="flex flex-wrap items-end gap-3 p-4" role="search">
          <SavedViewsMenu
            activeId={activeView?.id ?? null}
            canSave={activeView === null && !sameFilters(filters, NO_FILTERS)}
            views={[
              ...BUILT_IN_VIEWS.map((v) => ({
                id: v.id,
                label: v.nameKey ? t(v.nameKey) : v.name,
                group: "builtIn" as const,
              })),
              ...personalViews.map((v) => ({
                id: v.id,
                label: v.label,
                group: "personal" as const,
                deletable: true,
              })),
            ]}
            onApply={(id) => {
              const v = allViews.find((x) => x.id === id);
              if (v) setFilters(v.filters);
            }}
            onDelete={(id) => {
              const v = personalViews.find((x) => x.id === id);
              if (v) {
                const next = deleteView(personalViews, id);
                setPersonalViews(next);
                writeMemory("athletes", { ...readMemory("athletes"), views: next });
                setFilters(NO_FILTERS);
                notify.info(t("console.athletes.list.viewDeleted", { name: v.label }));
              }
            }}
            onSave={(name) => {
              const filtersRecord: Record<string, string> = {};
              for (const key of Object.keys(NO_FILTERS) as (keyof AthleteFilters)[]) {
                filtersRecord[key] = filters[key];
              }
              const view = viewFromState(name, { filters: filtersRecord });
              const next = saveView(personalViews, view);
              setPersonalViews(next);
              writeMemory("athletes", { ...readMemory("athletes"), views: next });
              notify.success(t("console.athletes.list.viewSaved", { name }));
            }}
          />
          <SearchFilter
            label={t("console.athletes.list.search")}
            placeholder={t("console.athletes.list.searchPlaceholder")}
            value={text}
            onChange={setText}
          />
          <div className="ms-auto flex w-full items-center gap-2 sm:w-auto">
            {desktop ? null : (
              <Button className="flex-1" variant="secondary" onPress={() => setFiltersOpen(true)}>
                <Funnel aria-hidden className="size-4" />
                {t("console.athletes.list.filters")}
                {activeCount ? ` · ${activeCount}` : ""}
              </Button>
            )}
            <ShortcutButton
              isDisabled={total === 0}
              shortcut="pageExport"
              size="sm"
              variant="ghost"
              onPress={() => void exportAll()}
            >
              <ArrowDownToLine aria-hidden className="size-4" />
              {t("console.athletes.list.exportCsv")}
            </ShortcutButton>
          </div>
          {desktop ? (
            <div className="w-full">
              <FilterBar
                filters={filterDefs}
                isOpen={pickerOpen}
                valueOf={(f) => filters[f.id as keyof AthleteFilters]}
                onChange={(f, v) => setFilter(f.id as keyof AthleteFilters, v)}
                onClearAll={() => setFilters(NO_FILTERS)}
                onOpenChange={setPickerOpen}
              />
            </div>
          ) : null}
        </div>
        {page.isError && rows ? (
          <p className="type-small px-4 pb-2 text-danger" role="alert">
            {t("console.athletes.list.refreshFailed")}
          </p>
        ) : null}
        {body}
        <nav
          aria-label={t("console.athletes.list.pages")}
          className="flex flex-wrap items-center justify-between gap-3 border-t border-separator px-4 py-3"
        >
          <span aria-live="polite" className="type-small text-muted tabular-nums">
            {total === 0
              ? t("console.athletes.list.noAthletes")
              : t("console.athletes.list.range", { from, to, total })}
          </span>
          <div className="flex items-center gap-1">
            <Button
              isDisabled={pageIndex === 0}
              size="sm"
              variant="ghost"
              onPress={() => setPageIndex((i) => Math.max(0, i - 1))}
            >
              <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
              {t("console.athletes.list.previous")}
            </Button>
            <Button isDisabled={!page.data?.nextCursor} size="sm" variant="ghost" onPress={next}>
              {t("console.athletes.list.next")}
              <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
          </div>
        </nav>

        <BulkActionBar
          actions={bulkActions}
          noun={t("console.athletes.list.noun")}
          plural={t("console.athletes.list.nounPlural")}
          rows={[...selected.values()]}
          total={Math.min(total, BULK_MAX)}
          onClear={() => setSelected(new Map())}
          onExport={() =>
            void exportCsv("athletes-selected", [...selected.values()]).catch((e: unknown) =>
              notify.apiError(e),
            )
          }
          onSelectAll={() => {
            void fetchAll(BULK_MAX)
              .then((all) => setSelected(new Map(all.map((r) => [r.athlete.id as string, r]))))
              .catch((e: unknown) => notify.apiError(e));
          }}
        />
      </Card>

      <OverlaySheet
        ariaLabel={t("console.athletes.list.filterAthletes")}
        isOpen={filtersOpen && !desktop}
        size="sm"
        onOpenChange={setFiltersOpen}
      >
        <ResourceDrawer
          hideCancel
          primary={{
            label: t("console.athletes.list.showAthletes"),
            onPress: () => setFiltersOpen(false),
          }}
          secondary={[
            {
              label: t("console.athletes.list.clear"),
              variant: "ghost",
              onPress: () => setFilters(NO_FILTERS),
            },
          ]}
          title={t("console.athletes.list.filters")}
        >
          <div className="grid grid-cols-1 gap-4">{filterControls}</div>
        </ResourceDrawer>
      </OverlaySheet>

      <BulkMessageSheet
        note={t("console.athletes.list.messageNote")}
        subtitle={t("console.athletes.list.messageThreads", { count: messaging?.length ?? 0 })}
        targets={messaging}
        title={t("console.athletes.list.messageGuardians")}
        onClose={() => setMessaging(null)}
      />
      <StatusActionDialog
        action={pending?.action ?? null}
        isOpen={pending !== null}
        reasonRequired={pending?.action === "suspend" || pending?.action === "archive"}
        subject={
          pending?.rows.length === 1
            ? fullName(pending.rows[0]!.athlete)
            : t("console.athletes.list.athletesCount", { count: pending?.rows.length ?? 0 })
        }
        onConfirm={async (reason) => {
          await runStatus(reason);
          setSelected(new Map());
        }}
        onOpenChange={(isOpen) => {
          if (isOpen) return;
          pending?.done();
          setPending(null);
        }}
      />
    </div>
  );
}

// --- pieces -------------------------------------------------------------------------------

function RowMenu({
  row,
  canStatus,
  onOpen,
  onStatus,
}: {
  row: AdminAthleteRow;
  canStatus: boolean;
  onOpen: () => void;
  onStatus: (a: AthleteStatusAction) => void;
}) {
  const t = useT();
  const name = fullName(row.athlete);
  const actions = canStatus ? ATHLETE_STATUS_ACTIONS[row.athlete.status] : [];
  return (
    <Dropdown>
      <Button
        isIconOnly
        aria-label={t("console.athletes.list.actionsFor", { name })}
        size="sm"
        variant="ghost"
      >
        <Ellipsis aria-hidden className="size-4" />
      </Button>
      <Dropdown.Popover className="min-w-[200px]" placement="bottom end">
        <Dropdown.Menu
          aria-label={t("console.athletes.list.actionsFor", { name })}
          onAction={(key) => {
            if (key === "open") onOpen();
            else onStatus(key as AthleteStatusAction);
          }}
        >
          {[
            <Dropdown.Item key="open" id="open" textValue={t("console.athletes.list.openProfile")}>
              <Label>{t("console.athletes.list.openProfile")}</Label>
            </Dropdown.Item>,
            ...actions.map((a) => (
              <Dropdown.Item
                key={a}
                id={a}
                textValue={t(STATUS_ACTION_LABEL[a])}
                variant={a === "archive" ? "danger" : undefined}
              >
                <Label>{t(STATUS_ACTION_LABEL[a])}…</Label>
              </Dropdown.Item>
            )),
          ]}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

function AthleteCard({
  row,
  isSelected,
  canStatus,
  onSelect,
  onOpen,
  onStatus,
}: {
  row: AdminAthleteRow;
  isSelected: boolean;
  canStatus: boolean;
  onSelect: (on: boolean) => void;
  onOpen: () => void;
  onStatus: (a: AthleteStatusAction) => void;
}) {
  const t = useT();
  const name = fullName(row.athlete);
  const g = primaryGuardian(row);
  return (
    <li className={clsx("flex items-start gap-3 px-4 py-3", isSelected && "bg-surface-secondary")}>
      <Checkbox
        aria-label={t("console.athletes.list.select", { name })}
        className="mt-1.5 min-h-6 min-w-6"
        isSelected={isSelected}
        variant="secondary"
        onChange={onSelect}
      >
        <Checkbox.Content>
          <Checkbox.Control>
            <Checkbox.Indicator />
          </Checkbox.Control>
        </Checkbox.Content>
      </Checkbox>
      <button
        className="flex min-w-0 flex-1 gap-3 rounded-sm text-start outline-none focus-visible:ring-2 focus-visible:ring-focus"
        type="button"
        onClick={onOpen}
      >
        <Photo row={row} size="size-10" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{name}</span>
          <span className="type-small block truncate text-muted">
            {t("console.athletes.list.ageN", { age: row.age })} ·{" "}
            {row.teams.map((x) => x.name).join(", ") || t("console.athletes.eligibility.notPlaced")}
          </span>
          <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <EligibilityBadge status={row.eligibility} />
            {docNote(t, row) ? (
              <span className="type-small text-muted">{docNote(t, row)}</span>
            ) : null}
          </span>
          <span className="type-small mt-1.5 flex flex-wrap gap-x-3 text-muted">
            <span>{g ? g.name : t("console.athletes.list.noGuardian")}</span>
            {row.balance ? (
              <span className="type-data">
                {t("console.athletes.list.amountDue", { amount: formatMoney(row.balance) })}
              </span>
            ) : null}
            {row.lastAttendedOn ? (
              <span>
                {t("console.athletes.list.lastAttendedOn", {
                  date: formatDate(row.lastAttendedOn),
                })}
              </span>
            ) : null}
          </span>
        </span>
      </button>
      <div className="flex shrink-0 flex-col items-end gap-2">
        <AthleteStatusChip status={row.athlete.status} />
        <RowMenu canStatus={canStatus} row={row} onOpen={onOpen} onStatus={onStatus} />
      </div>
    </li>
  );
}

function LoadingRows() {
  const t = useT();
  return (
    <div
      aria-busy="true"
      aria-label={t("console.athletes.list.loading")}
      className="space-y-3 px-4 pb-4"
      role="status"
    >
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="size-8 shrink-0 rounded-full" />
          <Skeleton className="h-3 flex-1 rounded-sm" />
          <Skeleton className="h-3 w-24 rounded-sm" />
        </div>
      ))}
    </div>
  );
}

/**
 * Academy-wide counts above the list (the server's `total` for a one-row page, so each count
 * matches exactly what its filter shows). A tile applies its filter; a second press clears it.
 */
function AthleteStrip({
  filters,
  onFilters,
}: {
  filters: AthleteFilters;
  onFilters: (f: AthleteFilters) => void;
}) {
  const t = useT();
  const one = (f: AthleteFilters) => ({ ...toQuery(f, ""), limit: 1 });
  const current = useAdminAthletePage(one(NO_FILTERS));
  const action = useAdminAthletePage(one({ ...NO_FILTERS, eligibility: "action_needed" }));
  const ineligible = useAdminAthletePage(one({ ...NO_FILTERS, eligibility: "ineligible" }));
  const docs = useAdminAthletePage(one({ ...NO_FILTERS, documentAlert: "any" }));
  const suspended = useAdminAthletePage(one({ ...NO_FILTERS, status: "suspended" }));
  const tile = (f: AthleteFilters) => ({
    isActive: sameFilters(filters, f),
    onPress: () => onFilters(sameFilters(filters, f) ? NO_FILTERS : f),
  });
  const total = (q: { data?: { total: number }; isError: boolean }) =>
    q.isError ? null : q.data?.total;
  return (
    <KpiStrip label={t("console.analytics.list.athletes")}>
      <MetricKpi
        label={t("console.athletes.list.currentAthletes")}
        value={total(current)}
        {...tile(NO_FILTERS)}
      />
      <MetricKpi
        label={t("console.athletes.eligibility.actionNeeded")}
        tone={action.data?.total ? "warning" : undefined}
        value={total(action)}
        {...tile({ ...NO_FILTERS, eligibility: "action_needed" })}
      />
      <MetricKpi
        label={t("console.athletes.eligibility.ineligible")}
        tone={ineligible.data?.total ? "danger" : undefined}
        value={total(ineligible)}
        {...tile({ ...NO_FILTERS, eligibility: "ineligible" })}
      />
      <MetricKpi
        label={t("console.analytics.list.documentAlerts")}
        tone={docs.data?.total ? "warning" : undefined}
        value={total(docs)}
        {...tile({ ...NO_FILTERS, documentAlert: "any" })}
      />
      <MetricKpi
        label={t("console.athletes.status.suspended")}
        value={total(suspended)}
        {...tile({ ...NO_FILTERS, status: "suspended" })}
      />
    </KpiStrip>
  );
}
