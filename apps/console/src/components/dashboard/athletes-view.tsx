import { isApiError, type AdminAthleteQuery, type AdminAthleteRow } from "@academorix/api";
import {
  useAdminAthletePage,
  useAdminTeams,
  useApi,
  useBulkUpdateAthletes,
} from "@academorix/api/react";
import {
  ATHLETE_STATUS_ACTIONS,
  formatMoney,
  fullName,
  initials,
  sport,
  type AthleteStatusAction,
  type Id,
} from "@academorix/domain";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Envelope,
  Funnel,
  TrashBin,
} from "@gravity-ui/icons";
import {
  Button,
  Card,
  Checkbox,
  Dropdown,
  Input,
  Label,
  Popover,
  Skeleton,
  TextField,
  toast,
} from "@heroui/react";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { clsx } from "clsx";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import {
  ATHLETE_STATUS,
  AthleteStatusChip,
  EligibilityBadge,
  eligibilityLabel,
} from "./athletes/chips";
import {
  BUILT_IN_VIEWS,
  NO_FILTERS,
  sameFilters,
  useSavedViews,
  type AthleteFilters,
  type SavedView,
} from "./athletes/saved-views";
import { STATUS_ACTION_LABEL, StatusActionDialog } from "./athletes/status-dialog";
import { useAllowed } from "./athletes/use-allowed";
import { useT } from "@/lib/i18n";

import { KpiStrip, MetricKpi } from "./analytics";
import {
  BulkActionBar,
  downloadCsv,
  ResourcePageHeader,
  toCsv,
  useIsDesktopTable,
  type BulkAction,
  type ResourceColumn,
} from "./crud";
import { OverlaySheet, ResourceDrawer } from "./drawer";
import { ALL, FilterSelect, SearchFilter, useDebounced } from "./filters";
import { formatDate, percent } from "./format";
import { SportTag } from "./programme";
import { describeError } from "./refine/http-error";
import { SpotIllustration } from "./spot-illustration";
import { ErrorNote, InitialsAvatar } from "./ui";
import { EnumCombobox } from "./pickers";

/*
 * /athletes — the M2 athletes list. Server-paged (cursor) through `useAdminAthletePage`;
 * search and every filter run in the API. Saved views (built-in + your own), row
 * selection across pages with the HeroUI Pro ActionBar (suspend, reactivate, archive,
 * export CSV, message guardians), and row → the profile drawer (/athletes/:id).
 * Register (/athletes/new) and Import (/athletes/import) are route overlays.
 * Buttons follow the role matrix (useCan); the server still decides every write.
 */

const PAGE_SIZE = 25;
/** `bulkUpdateAthletes` takes at most this many ids per call. */
const BULK_MAX = 200;

const STATUS_OPTIONS = [
  { id: "active", label: "Active" },
  { id: "suspended", label: "Suspended" },
  { id: "archived", label: "Archived" },
  { id: "everyone", label: "Everyone (incl. archived)" },
];
const ELIGIBILITY_OPTIONS = [
  { id: "eligible", label: "Eligible" },
  { id: "action_needed", label: "Action needed" },
  { id: "ineligible", label: "Ineligible" },
];
const DOCUMENT_OPTIONS = [
  { id: "any", label: "Expiring or expired" },
  { id: "expiring", label: "Expiring (30 days)" },
  { id: "expired", label: "Expired" },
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

function docNote(r: AdminAthleteRow): string | null {
  const { expired, expiring, missing } = r.documentAlerts;
  const parts = [
    expired ? `${expired} expired` : null,
    missing ? `${missing} missing` : null,
    expiring ? `${expiring} expiring` : null,
  ].filter(Boolean);
  return parts.length ? `Documents: ${parts.join(", ")}` : null;
}

function Photo({ row, size = "size-8" }: { row: AdminAthleteRow; size?: string }) {
  return row.athlete.photoUrl ? (
    <img
      alt=""
      className={clsx(size, "shrink-0 rounded-full object-cover")}
      src={row.athlete.photoUrl}
    />
  ) : (
    <InitialsAvatar className={size} text={initials(row.athlete)} />
  );
}

/** Columns: the grid on md+ and the CSV export share them. */
const COLUMNS: readonly ResourceColumn<AdminAthleteRow>[] = [
  {
    id: "name",
    header: "Athlete",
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
              Transfer to {r.openTransfer.toTeamName} ·{" "}
              {r.openTransfer.status === "requested" ? "awaiting approval" : "approved"}
            </span>
          ) : null}
        </span>
      </span>
    ),
  },
  { id: "age", header: "Age", align: "end", width: 72, value: (r) => r.age },
  {
    id: "sport",
    header: "Sport",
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
    header: "Team",
    value: (r) => r.teams.map((t) => t.name).join("; "),
    cell: (r) =>
      r.teams.length ? (
        <span className="text-sm">{r.teams.map((t) => t.name).join(", ")}</span>
      ) : (
        <span className="text-muted">Not placed</span>
      ),
  },
  {
    id: "status",
    header: "Status",
    value: (r) => ATHLETE_STATUS[r.athlete.status].label,
    cell: (r) => <AthleteStatusChip status={r.athlete.status} />,
  },
  {
    id: "eligibility",
    header: "Eligibility",
    value: (r) => [eligibilityLabel(r.eligibility), docNote(r)].filter(Boolean).join(" — "),
    cell: (r) => (
      <span className="flex flex-col items-start gap-1">
        <EligibilityBadge status={r.eligibility} />
        {docNote(r) ? <span className="type-small text-muted">{docNote(r)}</span> : null}
      </span>
    ),
  },
  {
    id: "guardian",
    header: "Guardian",
    value: (r) => primaryGuardian(r)?.name ?? "",
    cell: (r) => {
      const g = primaryGuardian(r);
      if (!g) return <span className="text-muted">None</span>;
      return (
        <span className="min-w-0 text-sm">
          <span className="block truncate">{g.name}</span>
          {r.guardians.length > 1 ? (
            <span className="type-small text-muted">+{r.guardians.length - 1} more</span>
          ) : null}
        </span>
      );
    },
  },
  {
    id: "balance",
    header: "Balance",
    align: "end",
    value: (r) => (r.balance ? formatMoney(r.balance) : ""),
    cell: (r) =>
      r.balance ? (
        <span className="type-data">{formatMoney(r.balance)}</span>
      ) : (
        <span className="text-muted">Nothing due</span>
      ),
  },
  {
    id: "lastAttended",
    header: "Last attended",
    value: (r) => r.lastAttendedOn ?? "",
    cell: (r) => (
      <span className="text-sm">
        {r.lastAttendedOn ? formatDate(r.lastAttendedOn) : <span className="text-muted">—</span>}
        {r.attendanceRate !== null ? (
          <span className="type-small block text-muted">{percent(r.attendanceRate)} overall</span>
        ) : null}
      </span>
    ),
  },
];

const pastTense: Readonly<Record<AthleteStatusAction, string>> = {
  suspend: "suspended",
  reactivate: "reactivated",
  archive: "archived",
};

export function AthletesView() {
  const navigate = useNavigate();
  const api = useApi();
  const desktop = useIsDesktopTable();
  const canCreate = useAllowed("athletes", "create");
  const canImport = useAllowed("athletes", "import");
  const canStatus = useAllowed("athletes", "status");

  // --- filters, search, views ---------------------------------------------------------
  const [filters, setFilters] = useState<AthleteFilters>(NO_FILTERS);
  const [text, setText] = useState("");
  const q = useDebounced(text.trim(), 250);
  const saved = useSavedViews();
  const allViews = useMemo(() => [...BUILT_IN_VIEWS, ...saved.views], [saved.views]);
  const activeView = allViews.find((v) => sameFilters(v.filters, filters)) ?? null;
  const setFilter = (k: keyof AthleteFilters, v: string) => setFilters((f) => ({ ...f, [k]: v }));

  const teams = useAdminTeams();
  const options = useMemo(() => {
    const list = teams.data ?? [];
    const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label);
    const branches = new Map<string, string>();
    const sports = new Set<string>();
    for (const t of list) {
      branches.set(t.team.branchScopeId, t.branchName);
      sports.add(t.team.sportKey);
    }
    return {
      teams: list.map((t) => ({ id: t.team.id as string, label: t.team.name })).sort(byLabel),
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
  const pageIds = (rows ?? []).map((r) => r.athlete.id as string);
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
    const verb = pastTense[action];
    const names = new Map(list.map((r) => [r.athlete.id as string, fullName(r.athlete)]));
    if (result.failed.length === 0) {
      toast.success(
        result.updated.length === 1
          ? `${names.get(result.updated[0]!) ?? "Athlete"} ${verb}`
          : `${result.updated.length} athletes ${verb}`,
      );
    } else {
      const first = result.failed[0]!;
      toast.warning(`${result.updated.length} ${verb}, ${result.failed.length} not changed`, {
        description: `${names.get(first.athleteId) ?? "An athlete"}: ${first.reason}${
          result.failed.length > 1 ? ` (and ${result.failed.length - 1} more)` : ""
        }`,
      });
    }
  };

  const statusBulk: BulkAction<AdminAthleteRow>[] = canStatus
    ? (["suspend", "reactivate", "archive"] as const).map((action) => ({
        id: action,
        label: STATUS_ACTION_LABEL[action],
        tone: action === "archive" ? ("danger" as const) : undefined,
        onAction: (list: readonly AdminAthleteRow[]) => askStatus(action, list),
      }))
    : [];
  const bulkActions: BulkAction<AdminAthleteRow>[] = [
    ...statusBulk,
    {
      id: "message",
      label: "Message guardians",
      icon: <Envelope aria-hidden className="size-4" />,
      availableIn: "M10",
    },
  ];

  const exportAll = async () => {
    try {
      const all = await fetchAll(2000);
      downloadCsv("athletes", toCsv(COLUMNS, all));
    } catch (e) {
      toast.danger(describeError(e));
    }
  };

  // --- render ---------------------------------------------------------------------------
  const activeCount = (Object.keys(NO_FILTERS) as (keyof AthleteFilters)[]).filter(
    (k) => filters[k] !== ALL,
  ).length;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const open = (r: AdminAthleteRow) => void navigate(r.athlete.id);

  const filterControls = (
    <>
      <FilterSelect
        allLabel="Current athletes"
        className="w-full min-w-0 sm:w-48"
        label="Status"
        options={STATUS_OPTIONS}
        value={filters.status}
        onChange={(v) => setFilter("status", v)}
      />
      <FilterSelect
        allLabel="All sports"
        className="w-full min-w-0 sm:w-40"
        label="Sport"
        options={options.sports}
        value={filters.sportKey}
        onChange={(v) => setFilter("sportKey", v)}
      />
      <FilterSelect
        allLabel="All branches"
        className="w-full min-w-0 sm:w-48"
        label="Branch"
        options={options.branches}
        value={filters.branchScopeId}
        onChange={(v) => setFilter("branchScopeId", v)}
      />
      <FilterSelect
        allLabel="All teams"
        className="w-full min-w-0 sm:w-48"
        label="Team"
        options={options.teams}
        value={filters.teamId}
        onChange={(v) => setFilter("teamId", v)}
      />
      <FilterSelect
        allLabel="Any eligibility"
        className="w-full min-w-0 sm:w-44"
        label="Eligibility"
        options={ELIGIBILITY_OPTIONS}
        value={filters.eligibility}
        onChange={(v) => setFilter("eligibility", v)}
      />
      <FilterSelect
        allLabel="Any documents"
        className="w-full min-w-0 sm:w-48"
        label="Documents"
        options={DOCUMENT_OPTIONS}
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
              <SpotIllustration className="max-w-[220px]" name="onboarding" />
            </EmptyState.Media>
          ) : null}
          <EmptyState.Title>{nothing ? "No athletes yet" : "No athletes match"}</EmptyState.Title>
          <EmptyState.Description>
            {nothing
              ? "Register your first athlete, or import a roster from a CSV file."
              : "Try another search, or clear the filters."}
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
              Clear filters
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
      header: <span className="sr-only">Actions</span>,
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
        aria-label="Athletes — press a row to open the profile"
        className={clsx(page.isFetching && "opacity-70 transition-opacity")}
        columns={grid}
        contentClassName="min-w-[1040px] [&_thead]:sticky [&_thead]:top-0 [&_thead]:z-[2]"
        data={[...rows]}
        getRowId={(r) => r.athlete.id}
        scrollContainerClassName="max-h-[min(70vh,760px)] overflow-auto"
        selectedKeys={new Set(pageIds.filter((id) => selected.has(id)))}
        selectionMode="multiple"
        variant="secondary"
        onRowAction={(key) => void navigate(String(key))}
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
              <span className="text-sm">Select page</span>
            </Checkbox.Content>
          </Checkbox>
        </div>
        <ul aria-label="Athletes" className="divide-y divide-separator border-t border-separator">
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
        description="Everyone at the academy — teams, eligibility, guardians, balance and attendance."
        module="M2"
        primary={
          canCreate
            ? { label: "Register athlete", module: "M2", onPress: () => void navigate("new") }
            : undefined
        }
        secondary={
          canImport ? (
            <Button
              className="max-sm:flex-1"
              variant="secondary"
              onPress={() => void navigate("import")}
            >
              <ArrowUpFromLine aria-hidden className="size-4" />
              Import CSV
            </Button>
          ) : undefined
        }
        status="live"
        title="Athletes"
      />

      <AthleteStrip filters={filters} onFilters={setFilters} />

      <Card className={clsx("min-w-0 gap-0 p-0", selected.size > 0 && "mb-24")}>
        <div className="flex flex-wrap items-end gap-3 p-4" role="search">
          <ViewPicker
            active={activeView}
            filters={filters}
            views={allViews}
            onApply={(v) => setFilters(v.filters)}
            onDelete={(v) => {
              saved.remove(v.id);
              setFilters(NO_FILTERS);
              toast(`View “${v.name}” deleted`);
            }}
            onSave={(name) => {
              const v = saved.save(name, filters);
              toast.success(`View “${v.name}” saved`);
            }}
          />
          <SearchFilter
            label="Search"
            placeholder="Athlete, guardian or email"
            value={text}
            onChange={setText}
          />
          <div className="ms-auto flex w-full items-center gap-2 sm:w-auto">
            {desktop ? null : (
              <Button className="flex-1" variant="secondary" onPress={() => setFiltersOpen(true)}>
                <Funnel aria-hidden className="size-4" />
                Filters{activeCount ? ` · ${activeCount}` : ""}
              </Button>
            )}
            <Button
              isDisabled={total === 0}
              size="sm"
              variant="ghost"
              onPress={() => void exportAll()}
            >
              <ArrowDownToLine aria-hidden className="size-4" />
              Export CSV
            </Button>
          </div>
          {desktop ? (
            <div className="flex w-full flex-wrap items-end gap-3">{filterControls}</div>
          ) : null}
        </div>
        {page.isError && rows ? (
          <p className="type-small px-4 pb-2 text-danger" role="alert">
            Couldn&apos;t refresh — showing the last loaded page.
          </p>
        ) : null}
        {body}
        <nav
          aria-label="Pages"
          className="flex flex-wrap items-center justify-between gap-3 border-t border-separator px-4 py-3"
        >
          <span aria-live="polite" className="type-small text-muted tabular-nums">
            {total === 0 ? "No athletes" : `${from}–${to} of ${total}`}
          </span>
          <div className="flex items-center gap-1">
            <Button
              isDisabled={pageIndex === 0}
              size="sm"
              variant="ghost"
              onPress={() => setPageIndex((i) => Math.max(0, i - 1))}
            >
              <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
              Previous
            </Button>
            <Button isDisabled={!page.data?.nextCursor} size="sm" variant="ghost" onPress={next}>
              Next
              <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
          </div>
        </nav>

        <BulkActionBar
          actions={bulkActions}
          noun="athlete"
          plural="athletes"
          rows={[...selected.values()]}
          total={Math.min(total, BULK_MAX)}
          onClear={() => setSelected(new Map())}
          onExport={() => downloadCsv("athletes-selected", toCsv(COLUMNS, [...selected.values()]))}
          onSelectAll={() => {
            void fetchAll(BULK_MAX)
              .then((all) => setSelected(new Map(all.map((r) => [r.athlete.id as string, r]))))
              .catch((e: unknown) => toast.danger(describeError(e)));
          }}
        />
      </Card>

      <OverlaySheet
        ariaLabel="Filter athletes"
        isOpen={filtersOpen && !desktop}
        size="sm"
        onOpenChange={setFiltersOpen}
      >
        <ResourceDrawer
          hideCancel
          primary={{ label: "Show athletes", onPress: () => setFiltersOpen(false) }}
          secondary={[{ label: "Clear", variant: "ghost", onPress: () => setFilters(NO_FILTERS) }]}
          title="Filters"
        >
          <div className="grid grid-cols-1 gap-4">{filterControls}</div>
        </ResourceDrawer>
      </OverlaySheet>

      <StatusActionDialog
        action={pending?.action ?? null}
        isOpen={pending !== null}
        reasonRequired={pending?.action === "suspend" || pending?.action === "archive"}
        subject={
          pending?.rows.length === 1
            ? fullName(pending.rows[0]!.athlete)
            : `${pending?.rows.length ?? 0} athletes`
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
  const name = fullName(row.athlete);
  const actions = canStatus ? ATHLETE_STATUS_ACTIONS[row.athlete.status] : [];
  return (
    <Dropdown>
      <Button isIconOnly aria-label={`Actions for ${name}`} size="sm" variant="ghost">
        <Ellipsis aria-hidden className="size-4" />
      </Button>
      <Dropdown.Popover className="min-w-[200px]" placement="bottom end">
        <Dropdown.Menu
          aria-label={`Actions for ${name}`}
          onAction={(key) => {
            if (key === "open") onOpen();
            else onStatus(key as AthleteStatusAction);
          }}
        >
          {[
            <Dropdown.Item key="open" id="open" textValue="Open profile">
              <Label>Open profile</Label>
            </Dropdown.Item>,
            ...actions.map((a) => (
              <Dropdown.Item
                key={a}
                id={a}
                textValue={STATUS_ACTION_LABEL[a]}
                variant={a === "archive" ? "danger" : undefined}
              >
                <Label>{STATUS_ACTION_LABEL[a]}…</Label>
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
  const name = fullName(row.athlete);
  const g = primaryGuardian(row);
  return (
    <li className={clsx("flex items-start gap-3 px-4 py-3", isSelected && "bg-surface-secondary")}>
      <Checkbox
        aria-label={`Select ${name}`}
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
            Age {row.age} · {row.teams.map((t) => t.name).join(", ") || "Not placed"}
          </span>
          <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <EligibilityBadge status={row.eligibility} />
            {docNote(row) ? <span className="type-small text-muted">{docNote(row)}</span> : null}
          </span>
          <span className="type-small mt-1.5 flex flex-wrap gap-x-3 text-muted">
            <span>{g ? g.name : "No guardian"}</span>
            {row.balance ? <span className="type-data">{formatMoney(row.balance)} due</span> : null}
            {row.lastAttendedOn ? (
              <span>Last attended {formatDate(row.lastAttendedOn)}</span>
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

function ViewPicker({
  views,
  active,
  filters,
  onApply,
  onSave,
  onDelete,
}: {
  views: readonly SavedView[];
  active: SavedView | null;
  filters: AthleteFilters;
  onApply: (v: SavedView) => void;
  onSave: (name: string) => void;
  onDelete: (v: SavedView) => void;
}) {
  const [name, setName] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const custom = active && !active.builtIn ? active : null;
  const unsaved = active === null && !sameFilters(filters, NO_FILTERS);
  return (
    <div className="flex w-full items-end gap-1 sm:w-auto">
      <EnumCombobox
        className="w-full min-w-0 sm:w-52"
        label="View"
        options={views.map((v) => ({
          id: v.id,
          label: v.name,
          description: v.builtIn ? undefined : "Your view",
          group: v.builtIn ? "Built-in views" : "Your views",
        }))}
        placeholder="Custom filters"
        value={active?.id ?? null}
        onChange={(k) => {
          const v = views.find((x) => x.id === k);
          if (v) onApply(v);
        }}
      />
      {custom ? (
        <Button
          isIconOnly
          aria-label={`Delete view ${custom.name}`}
          variant="ghost"
          onPress={() => onDelete(custom)}
        >
          <TrashBin aria-hidden className="size-4" />
        </Button>
      ) : null}
      {unsaved ? (
        <Popover isOpen={isOpen} onOpenChange={setIsOpen}>
          <Popover.Trigger>
            <Button isIconOnly aria-label="Save these filters as a view" variant="ghost">
              <Bookmark aria-hidden className="size-4" />
            </Button>
          </Popover.Trigger>
          <Popover.Content className="w-72" placement="bottom start">
            <Popover.Dialog aria-label="Save view">
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!name.trim()) return;
                  onSave(name);
                  setName("");
                  setIsOpen(false);
                }}
              >
                <TextField autoFocus className="w-full" name="view" value={name} onChange={setName}>
                  <Label>View name</Label>
                  <Input className="w-full" placeholder="U12 swimmers missing forms" />
                </TextField>
                <div className="flex justify-end">
                  <Button isDisabled={!name.trim()} size="sm" type="submit" variant="secondary">
                    Save view
                  </Button>
                </div>
              </form>
            </Popover.Dialog>
          </Popover.Content>
        </Popover>
      ) : null}
    </div>
  );
}

function LoadingRows() {
  return (
    <div aria-busy="true" aria-label="Loading" className="space-y-3 px-4 pb-4" role="status">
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
      <MetricKpi label="Current athletes" value={total(current)} {...tile(NO_FILTERS)} />
      <MetricKpi
        label="Action needed"
        tone={action.data?.total ? "warning" : undefined}
        value={total(action)}
        {...tile({ ...NO_FILTERS, eligibility: "action_needed" })}
      />
      <MetricKpi
        label="Ineligible"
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
        label="Suspended"
        value={total(suspended)}
        {...tile({ ...NO_FILTERS, status: "suspended" })}
      />
    </KpiStrip>
  );
}
