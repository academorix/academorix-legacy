import { isApiError, type AdminAthleteQuery, type AdminAthleteRow } from "@academorix/api";
import type { Translate } from "@academorix/i18n";
import {
  useAdminAthletePage,
  useAdminTeams,
  useApi,
  useBulkUpdateAthletes,
  useStartThread,
  useLoadRecordRefs,
  useUpdateAthlete,
} from "@academorix/api/react";
import {
  ATHLETE_STATUS_ACTIONS,
  type AthleteStatus,
  type Athlete,
  boundMoneyLocaleTag,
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
  Envelope,
  Eye,
  Funnel,
  PersonPlus,
  Printer,
} from "@gravity-ui/icons";
import { Button, Card, Checkbox } from "@heroui/react";
import {
  ActionMenu,
  placeActions,
  toBulkActions,
  toRowActions,
  useActionRunner,
  useDeclareActions,
  type ActionDef,
} from "@/components/platform/actions";
import { SHORTCUTS } from "@/components/platform/command-center/shortcuts";
import { useShellV2 } from "@/components/platform/page-info/shell-v2";
import { notify } from "@/components/platform/notify";
import { DisplayId } from "@/components/platform/records/display-id";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { PersonAvatar } from "@academorix/ui/web";
import { clsx } from "clsx";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";

import {
  ATHLETE_STATUS,
  AthleteStatusChip,
  CharacterChip,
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
import { attendanceTone, characterChosen, gridColumns, viewCount } from "./athletes/list-model";
import { useAllowed } from "./athletes/use-allowed";
import { BulkMessageSheet, type MessageTarget } from "./bulk";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";
import { FillMeter } from "@/components/platform/fill-meter";
import { useT } from "@/components/i18n/i18n";
import type { ConsoleMessageKey } from "@/components/i18n/message-key";

import {
  BoardView,
  BulkActionBar,
  CalendarView,
  deleteView,
  downloadCsv,
  EditableCell,
  FilterBar,
  GroupHeading,
  GroupMenu,
  groupRows,
  type InPlaceEdit,
  LayoutControl,
  type ListLayout,
  type ListLayouts,
  orderRowActions,
  readLayoutPref,
  readListAddress,
  readMemory,
  resolveLayout,
  type ResourceColumn,
  ResourcePageHeader,
  ROW_QUICK_REVEAL,
  RowQuick,
  sanitizeLayoutPref,
  SavedViewsMenu,
  saveView,
  splitName,
  type TableView,
  toCsv,
  useIsDesktopTable,
  useListAddress,
  useListKeys,
  viewFromState,
  ViewTabs,
  withDisplayIdColumn,
  writeLayoutPref,
  writeMemory,
} from "./crud";
import { OverlaySheet, ResourceDrawer, usePublishListOrder } from "./drawer";
import { ALL, FilterSelect, SearchFilter, useDebounced } from "./filters";
import { formatDate, percent } from "./format";
import { moneyTotals } from "./labels";
import { SportTag, TeamTag } from "./programme";
import { SpotIllustration } from "./spot-illustration";
import { pickedFace } from "./person-face";
import { BalanceCell, balanceMinWidth } from "./athletes/balance-cell";
import {
  feesText,
  LateFeeCell,
  LateFeeChip,
  NextSessionCell,
  nextSessionLines,
} from "./athletes/next-session-cell";
import { ErrorNote, RowsSkeleton } from "./ui";
import { printOnce } from "./reports/print-lock";
import { useActiveScope, useAllOfLevel } from "@academorix/tenancy";

/*
 * /athletes — the M2 athletes list. Server-paged (cursor) through `useAdminAthletePage`;
 * search and every filter run in the API. Saved views (built-in + your own), row
 * selection across pages with the HeroUI Pro ActionBar (suspend, reactivate, archive,
 * export CSV, message guardians), and row → the profile drawer (/people/athletes/:id).
 * Register (/people/athletes/new) and Import (/people/athletes/import) are route overlays.
 * Buttons follow the role matrix (useCan); the server still decides every write.
 */

const PAGE_SIZE = 25;
/** The layouts Athletes declares (R1-34): a board by status and a calendar by the day they joined. */
const OFFERED_LAYOUTS: readonly ListLayout[] = ["table", "cards", "board", "calendar"];
const savedLayout = (): ListLayout =>
  sanitizeLayoutPref(readLayoutPref("athletes"), OFFERED_LAYOUTS) ?? "table";
const BOARD_STATUSES: readonly AthleteStatus[] = ["active", "suspended", "archived"];
/** The status action that lands an athlete in each board column. */
const ACTION_INTO: Record<AthleteStatus, AthleteStatusAction> = {
  active: "reactivate",
  suspended: "suspend",
  archived: "archive",
};
/** `bulkUpdateAthletes` takes at most this many ids per call. */
const BULK_MAX = 200;

/** The console's `t()`: the shared catalogue's keys and the moved namespaces' (people's character words). */
type T = Translate<ConsoleMessageKey>;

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

/**
 * The athlete's face in the list (CTO, 27 Nov): `PersonAvatar`, never an initials tile. The
 * character the family picked, else their default cast character from their public id. Never a
 * real photo, consented or not (design-map rule 13; CTO ruling on ACA-3346): no photo is passed
 * here, and the server's list rows carry none (`athleteListWire`).
 */
function Photo({ row, size = "size-8" }: { row: AdminAthleteRow; size?: string }) {
  return (
    <PersonAvatar
      {...pickedFace(row.athlete.avatar, 64)}
      className={clsx(size, "shrink-0")}
      kind="athlete"
      name={fullName(row.athlete)}
      publicId={row.athlete.id}
      size="auto"
    />
  );
}

/**
 * Columns: the CSV export, Group and the cards read them all; the grid shows `gridColumns` of them.
 * `currency` is the academy's own (the tenant's settings, `useAcademyDefaults`): the Fees column's
 * floor is sized from an amount in it, so a three-decimal academy (KWD, BHD, OMR) gets the digit more.
 */
/** The Fees column's floor for the late chip's icon and "12 days late" (px, at the table's 14 px). */
const LATE_CHIP_MIN_WIDTH = 160;

const makeColumns = (t: T, currency: string): readonly ResourceColumn<AdminAthleteRow>[] => [
  {
    id: "name",
    header: t("console.athletes.profile.athlete"),
    isPrimary: true,
    minWidth: 220,
    value: (r) => fullName(r.athlete),
    // One line plus "Age n" under the name (ListRows): an open transfer joins that line, never a third.
    cell: (r) => (
      <span className="flex min-w-0 items-center gap-3">
        <Photo row={r} />
        <span className="min-w-0">
          <span className="block truncate font-semibold">{fullName(r.athlete)}</span>
          <span className="type-small block truncate text-muted">
            {[
              t("console.athletes.list.ageN", { age: r.age }),
              r.openTransfer
                ? t(
                    r.openTransfer.status === "requested"
                      ? "console.athletes.enrollments.transferAwaiting"
                      : "console.athletes.enrollments.transferApproved",
                    { team: r.openTransfer.toTeamName },
                  )
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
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
    group: (r) => (r.sports[0] ? sport(r.sports[0]).name : ""),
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
    group: (r) => r.teams[0]?.name ?? "",
    value: (r) => r.teams.map((x) => x.name).join("; "),
    // The first team as its programme-coloured tag; more teams are counted, never wrapped.
    cell: (r) =>
      r.teams[0] ? (
        <span className="flex min-w-0 items-center gap-1.5">
          <TeamTag name={r.teams[0].name} sportKey={r.teams[0].sportKey} />
          {r.teams.length > 1 ? (
            <span className="type-small shrink-0 text-muted">
              {t("console.athletes.list.more", { count: r.teams.length - 1 })}
            </span>
          ) : null}
        </span>
      ) : (
        <span className="text-muted">{t("console.athletes.eligibility.notPlaced")}</span>
      ),
  },
  {
    // Chosen / Not chosen yet (ACA-3346): only the family picks; staff read it here.
    id: "character",
    header: t("console.people.athleteCharacter.column"),
    width: 168,
    group: (r) =>
      t(
        characterChosen(r.athlete.avatar)
          ? "console.people.athleteCharacter.chosen"
          : "console.people.athleteCharacter.notChosen",
      ),
    value: (r) =>
      t(
        characterChosen(r.athlete.avatar)
          ? "console.people.athleteCharacter.chosen"
          : "console.people.athleteCharacter.notChosen",
      ),
    cell: (r) => <CharacterChip chosen={characterChosen(r.athlete.avatar)} />,
  },
  {
    id: "nextSession",
    header: t("console.athletes.list.nextSession"),
    minWidth: 168,
    value: (r) => {
      const n = nextSessionLines(r, t);
      return n ? `${n.when} — ${n.what}` : "";
    },
    cell: (r) => <NextSessionCell row={r} t={t} />,
  },
  {
    id: "attendance",
    header: t("console.athletes.list.attendance"),
    width: 168,
    value: (r) => (r.attendanceRate === null ? "" : percent(r.attendanceRate)),
    cell: (r) =>
      r.attendanceRate === null ? (
        <span className="text-muted">—</span>
      ) : (
        <span className="flex items-center gap-2">
          <FillMeter
            className="w-16"
            label={t("console.athletes.list.attendanceOf", { name: fullName(r.athlete) })}
            max={100}
            tone={attendanceTone(r.attendanceRate)}
            value={r.attendanceRate}
            valueText={percent(r.attendanceRate)}
          />
          <span className="type-data tabular-nums">{percent(r.attendanceRate)}</span>
        </span>
      ),
  },
  {
    id: "status",
    header: t("console.athletes.field.status"),
    group: (r) => t(ATHLETE_STATUS[r.athlete.status].label),
    value: (r) => t(ATHLETE_STATUS[r.athlete.status].label),
    // One line: the status, and the eligibility only when it asks for something.
    cell: (r) => (
      <span className="flex items-center gap-1.5 whitespace-nowrap">
        <AthleteStatusChip status={r.athlete.status} />
        {r.eligibility === "action_needed" || r.eligibility === "ineligible" ? (
          <EligibilityBadge status={r.eligibility} />
        ) : null}
      </span>
    ),
  },
  {
    id: "eligibility",
    header: t("console.athletes.field.eligibility"),
    group: (r) => t(eligibilityLabel(r.eligibility)),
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
    header: t("console.athletes.list.fees"),
    align: "end",
    // Wide enough for the late chip ("12 days late") as well as the amount or the zero wording.
    minWidth: Math.max(
      balanceMinWidth(t("console.athletes.families.nothingOwed"), boundMoneyLocaleTag(), currency),
      LATE_CHIP_MIN_WIDTH,
    ),
    value: (r) => feesText(r, t),
    // A family that is late shows the warning chip and the late total; otherwise the balance.
    cell: (r) =>
      r.feeLate ? (
        <LateFeeCell late={r.feeLate} t={t} />
      ) : (
        <BalanceCell balance={r.balance} t={t} />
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
  // In-place edit (R1-34): the name, through the profile's own update (it carries the version, so
  // a colleague's change is never overwritten). Reversible: Undo puts the old name back.
  const updateAthlete = useUpdateAthlete();
  const canEditInPlace = useAllowed("athletes", "edit");
  const updateMutate = updateAthlete.mutateAsync;
  const nameEdit = useMemo<InPlaceEdit<AdminAthleteRow>>(
    () => ({
      cost: "reversible",
      maxLength: 120,
      value: (r) => fullName(r.athlete),
      label: (r) => t("console.lists.r134.athleteNameOf", { name: fullName(r.athlete) }),
      validate: (v) => (v.trim() ? null : t("console.lists.r134.nameRequired")),
      done: (v) => t("console.lists.r134.nameChanged", { name: v }),
      save: (r, v) => {
        const n = splitName(v, r.athlete);
        if (!n) return Promise.reject(new Error(t("console.lists.r134.nameRequired")));
        return updateMutate({
          athleteId: r.athlete.id as Id<"athlete">,
          patch: { firstName: n.firstName, lastName: n.lastName },
          expectedVersion: r.athlete.version,
        });
      },
      undo: (r, _previous, saved) =>
        updateMutate({
          athleteId: r.athlete.id as Id<"athlete">,
          patch: { firstName: r.athlete.firstName, lastName: r.athlete.lastName },
          expectedVersion: (saved as Athlete).version,
        }),
    }),
    [t, updateMutate],
  );
  const { currency } = useAcademyDefaults();
  const COLUMNS = useMemo(
    () =>
      makeColumns(t, currency).map((c) =>
        c.id === "name" && canEditInPlace ? { ...c, edit: nameEdit } : c,
      ),
    [t, currency, canEditInPlace, nameEdit],
  );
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
  // The new list anatomy (R1-12) rides with the new shell: tabs for views, chips changed in place,
  // Table or Cards, grouping, the quick icons, J / K / X / Esc, and the list in the address.
  const v2 = useShellV2();
  const filterIds = Object.keys(NO_FILTERS);
  const firstTab = BUILT_IN_VIEWS[0]!.id;
  const [initial] = useState(() => (v2 ? readListAddress(filterIds, savedLayout()) : null));
  const [filters, setFilters] = useState<AthleteFilters>(() => {
    if (!initial) return NO_FILTERS;
    // A link with only `?view=` (no filters beside it) opens that view's own filters.
    if (Object.keys(initial.filters).length === 0 && initial.view) {
      const own =
        BUILT_IN_VIEWS.find((v) => v.id === initial.view)?.filters ??
        ((readMemory("athletes").views ?? []).find((v) => v.id === initial.view)?.filters as
          | AthleteFilters
          | undefined);
      if (own) return { ...NO_FILTERS, ...own };
    }
    return { ...NO_FILTERS, ...initial.filters };
  });
  const [text, setText] = useState(initial?.search ?? "");
  const [tab, setTab] = useState(initial?.view ?? firstTab);
  const [layout, setLayout] = useState<ListLayout>(
    resolveLayout(initial?.layout ?? savedLayout(), OFFERED_LAYOUTS),
  );
  const chooseLayout = (next: ListLayout) => {
    setLayout(next);
    writeLayoutPref("athletes", next);
  };
  const [group, setGroup] = useState<string | null>(initial?.group ?? null);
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
  // The tab the list sits on: the chosen one while the filters still match it, else the view the
  // filters now equal, else the chosen one with "Changed".
  const chosen = allViews.find((v) => v.id === tab);
  const effectiveTab =
    chosen && sameFilters(chosen.filters, filters)
      ? chosen.id
      : (activeView?.id ?? chosen?.id ?? firstTab);
  const tabBase = allViews.find((v) => v.id === effectiveTab);
  const tabChanged = v2 && Boolean(tabBase) && !sameFilters(tabBase!.filters, filters);
  const setFilter = (k: keyof AthleteFilters, v: string) => setFilters((f) => ({ ...f, [k]: v }));
  useListAddress({
    enabled: v2,
    fallbackLayout: savedLayout(),
    filterIds,
    value: {
      search: text.trim(),
      filters: { ...filters },
      view: effectiveTab === firstTab ? undefined : effectiveTab,
      layout,
      group: group ?? undefined,
    },
    onChange: (a) => {
      setFilters({ ...NO_FILTERS, ...a.filters });
      setText(a.search);
      setLayout(a.layout);
      setGroup(a.group ?? null);
      setTab(a.view ?? firstTab);
    },
  });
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
  // New filters start at the first page (adjusted while rendering, not in an effect).
  const [pagedKey, setPagedKey] = useState(baseKey);
  if (pagedKey !== baseKey) {
    setPagedKey(baseKey);
    setCursors([undefined]);
    setPageIndex(0);
  }
  const page = useAdminAthletePage({ ...base, cursor: cursors[pageIndex], limit: PAGE_SIZE });
  // A cursor the server no longer recognises (data changed underneath) → start over.
  if (isApiError(page.error, "invalid_argument") && pageIndex > 0) {
    setCursors([undefined]);
    setPageIndex(0);
  }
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
  const [seenBaseKey, setSeenBaseKey] = useState(baseKey);
  if (seenBaseKey !== baseKey) {
    setSeenBaseKey(baseKey);
    setSelected(new Map());
  }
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
  const exportAll = async () => {
    try {
      const all = await fetchAll(2000);
      await exportCsv("athletes", all);
    } catch (e) {
      notify.apiError(e);
    }
  };

  // --- render ---------------------------------------------------------------------------
  const counts = useBuiltInViewCounts();
  // The head's line under the title: how many, and where (the header switcher's scope).
  const { scope, options: scopeOptions } = useActiveScope();
  const scopeLabel = scopeOptions.find((o) => o.id === (scope?.id ?? null))?.label ?? null;
  const activeCount = (Object.keys(NO_FILTERS) as (keyof AthleteFilters)[]).filter(
    (k) => filters[k] !== ALL,
  ).length;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const open = (r: AdminAthleteRow) => void navigate(`${r.athlete.id}${profileTab}`);

  // --- the action system (R1-11): declared once, placed in page, view, row and bulk ---------
  const runner = useActionRunner();
  const statusDef = (action: AthleteStatusAction): ActionDef<AdminAthleteRow> => ({
    id: action,
    label: t(STATUS_ACTION_LABEL[action]),
    needs: "many",
    // Reversible: an archived or suspended athlete is put back by Reactivate.
    cost: "reversible",
    spots: ["row", "bulk"],
    tone: action === "archive" ? "danger" : undefined,
    allowed: canStatus,
    appliesTo: (r) => ATHLETE_STATUS_ACTIONS[r.athlete.status].includes(action),
    // The reason dialog is the confirmation; the runner adds none on top.
    collects: true,
    subject: (list) =>
      list.length === 1
        ? fullName(list[0]!.athlete)
        : t("console.athletes.list.athletesCount", { count: list.length }),
    run: (list) => askStatus(action, list),
  });
  const actionDefs: ActionDef<AdminAthleteRow>[] = [
    {
      id: "register",
      label: t("console.athletes.register.title"),
      needs: "nothing",
      cost: "free",
      creates: "athletes",
      allowed: canCreate,
      shortcut: SHORTCUTS.pageCreate,
      run: () => void navigate("new"),
    },
    {
      id: "quick-add",
      label: t("console.athletes.quickAdd.title"),
      icon: <PersonPlus aria-hidden className="size-4" />,
      needs: "nothing",
      cost: "free",
      creates: "athletes",
      allowed: canCreate,
      run: () => void navigate("quick-add"),
    },
    {
      id: "import",
      label: t("console.athletes.list.importCsv"),
      icon: <ArrowUpFromLine aria-hidden className="size-4" />,
      needs: "nothing",
      cost: "free",
      allowed: canImport,
      shortcut: SHORTCUTS.pageImport,
      run: () => void navigate("import"),
    },
    {
      id: "export",
      label: t("console.athletes.list.exportCsv"),
      icon: <ArrowDownToLine aria-hidden className="size-4" />,
      needs: "nothing",
      cost: "free",
      // In the page's More menu with Quick add and Import (ListToolbar: Export is not a toolbar button).
      spots: ["page"],
      shortcut: SHORTCUTS.pageExport,
      notNow: () => (total === 0 ? t("console.athletes.list.nothingToExport") : null),
      run: () => exportAll(),
    },
    {
      // Board ListAnatomy: "Print this list" in the More menu, beside Export. It prints the rows as
      // the list shows them; the browser's print window can also save them as PDF.
      id: "print",
      label: t("console.lists.rows.print"),
      icon: <Printer aria-hidden className="size-4" />,
      needs: "nothing",
      cost: "free",
      spots: ["page"],
      notNow: () => (total === 0 ? t("console.athletes.list.nothingToExport") : null),
      run: () => printOnce(),
    },
    {
      id: "open",
      label: t("console.athletes.list.openProfile"),
      icon: <Eye aria-hidden className="size-4" />,
      needs: "one",
      cost: "free",
      spots: ["row"],
      run: ([r]) => open(r!),
    },
    statusDef("suspend"),
    statusDef("reactivate"),
    statusDef("archive"),
    {
      id: "message",
      label: t("console.athletes.list.messageGuardians"),
      icon: <Envelope aria-hidden className="size-4" />,
      needs: "many",
      // Reaches families: confirmed in place, naming how many people are reached.
      cost: "people",
      spots: ["row", "bulk"],
      allowed: canMessage,
      collects: true,
      audience: (list) => list.reduce((n, r) => n + r.guardians.length, 0),
      notNow: (list) =>
        list.some((r) => r.guardians.length > 0) ? null : t("console.athletes.list.noGuardiansAny"),
      run: messageGuardians,
    },
  ];
  useDeclareActions(t("console.actions.pageHeading"), actionDefs, runner);
  // Board and calendar (R1-34). A card moves only through the list's own status actions (reversible,
  // each with its reason dialog) run by the action runner; with no right to change status the board
  // is read-only.
  const layouts: ListLayouts<AdminAthleteRow> = {
    board: {
      groupBy: "status",
      columns: BOARD_STATUSES.map((s) => ({
        id: s,
        label: t(ATHLETE_STATUS[s].label),
        tone:
          s === "active"
            ? ("success" as const)
            : s === "suspended"
              ? ("warning" as const)
              : ("default" as const),
      })),
      columnOf: (r) => r.athlete.status,
      title: (r) => (
        <span className="flex min-w-0 items-center gap-2">
          <Photo row={r} size="size-6" />
          <span className="truncate">{fullName(r.athlete)}</span>
        </span>
      ),
      textValue: (r) => fullName(r.athlete),
      facts: [
        (r) =>
          r.teams.length
            ? r.teams.map((x) => x.name).join(", ")
            : t("console.athletes.eligibility.notPlaced"),
        (r) => t(eligibilityLabel(r.eligibility)),
      ],
      move: canStatus
        ? {
            cost: "reversible",
            canMove: (r, to) => {
              const action = ACTION_INTO[to as AthleteStatus];
              return action && ATHLETE_STATUS_ACTIONS[r.athlete.status].includes(action)
                ? null
                : t("console.lists.r134.athleteMoveBlocked", {
                    from: t(ATHLETE_STATUS[r.athlete.status].label),
                    to: t(
                      ATHLETE_STATUS[to as AthleteStatus]?.label ?? ATHLETE_STATUS.active.label,
                    ),
                  });
            },
            run: (r, to) => {
              const placed = placeActions(actionDefs, "row", [r]).find(
                (p) => p.id === ACTION_INTO[to as AthleteStatus],
              );
              return placed ? runner.run(placed, [r], { spot: "row" }) : undefined;
            },
          }
        : undefined,
    },
    calendar: {
      dateField: "joined",
      dateOf: (r) => r.athlete.joinedOn,
      title: (r) => fullName(r.athlete),
    },
  };
  const pageActions = placeActions(actionDefs, "page");
  const registerAction = pageActions.find((p) => p.id === "register");
  // ListToolbar's head: one primary, everything else (Quick add, Import, Export) under More.
  const moreActions = pageActions.filter((p) => p.id !== "register");
  const selectedRows = [...selected.values()];
  const bulkActions = toBulkActions(
    placeActions(actionDefs, "bulk", selectedRows),
    runner,
    t,
    selectedRows,
  );

  // Saved views as tabs (new anatomy): save, update and delete a personal view.
  const saveTabView = (name: string) => {
    const filtersRecord: Record<string, string> = {};
    for (const key of Object.keys(NO_FILTERS) as (keyof AthleteFilters)[]) {
      filtersRecord[key] = filters[key];
    }
    const view = viewFromState(name, { filters: filtersRecord });
    const nextViews = saveView(personalViews, view);
    setPersonalViews(nextViews);
    writeMemory("athletes", { ...readMemory("athletes"), views: nextViews });
    setTab(view.id);
    notify.success(t("console.athletes.list.viewSaved", { name }));
  };
  const updateTabView = () => {
    const baseView = personalViews.find((v) => v.id === effectiveTab);
    if (!baseView) return;
    const nextViews = personalViews.map((v) =>
      v.id === baseView.id ? { ...v, filters: { ...filters } as Record<string, string> } : v,
    );
    setPersonalViews(nextViews);
    writeMemory("athletes", { ...readMemory("athletes"), views: nextViews });
    notify.success(t("console.list.viewUpdated", { name: baseView.label }));
  };
  const deleteTabView = (id: string) => {
    const v = personalViews.find((x) => x.id === id);
    if (!v) return;
    const nextViews = deleteView(personalViews, id);
    setPersonalViews(nextViews);
    writeMemory("athletes", { ...readMemory("athletes"), views: nextViews });
    setTab(firstTab);
    setFilters(NO_FILTERS);
    notify.info(t("console.athletes.list.viewDeleted", { name: v.label }));
  };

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

  // --- keys (R1-12): J / K / X / Enter / Esc, as on every list -----------------------------
  const bodyRef = useRef<HTMLDivElement>(null);
  useListKeys({
    bodyRef,
    hasRows: Boolean(rows?.length),
    selectable: true,
    selectedCount: selected.size,
    isSelected: (id) => selected.has(id),
    onToggle: (id, on) => {
      const r = rows?.find((x) => x.athlete.id === id);
      if (r) toggle([r], on);
    },
    onClear: () => setSelected(new Map()),
  });

  // New anatomy: Table or Cards on a wide screen (phones are always cards), optionally grouped.
  const showTable = desktop && (!v2 || layout === "table");
  const showBoard = v2 && desktop && layout === "board";
  const showCalendar = v2 && desktop && layout === "calendar";
  const groupColumn = v2 && group ? COLUMNS.find((c) => c.id === group && c.group) : undefined;
  const groups =
    groupColumn && rows
      ? groupRows(rows, (r) => groupColumn.group!(r)).map((g) => ({
          ...g,
          label: g.key || t("console.list.groupEmpty"),
        }))
      : null;
  const selectionChange = (list: readonly AdminAthleteRow[]) => (keys: "all" | Set<React.Key>) => {
    const on =
      keys === "all"
        ? new Set(list.map((r) => r.athlete.id as string))
        : new Set([...keys].map(String));
    setSelected((s) => {
      const n = new Map(s);
      for (const r of list) {
        if (on.has(r.athlete.id)) n.set(r.athlete.id, r);
        else n.delete(r.athlete.id);
      }
      return n;
    });
  };
  const renderGrid = (list: readonly AdminAthleteRow[], first: boolean) => {
    const grid: DataGridColumn<AdminAthleteRow>[] = gridColumns(COLUMNS).map((c) => ({
      id: c.id,
      header: c.header,
      isRowHeader: c.isPrimary,
      align: c.align,
      // One grid per group shares fixed widths, so the columns line up from group to group.
      width: groups ? (c.width ?? c.minWidth ?? 160) : c.width,
      minWidth: c.minWidth,
      cellClassName: c.align === "end" ? "type-data" : undefined,
      cell: (row: AdminAthleteRow) => {
        const shown = c.cell ? c.cell(row) : (c.value?.(row) ?? "—");
        const node = c.edit ? (
          <EditableCell edit={c.edit} row={row}>
            {shown}
          </EditableCell>
        ) : (
          shown
        );
        // Board ListRows: an archived athlete's row is faded; its Status column says "Archived".
        return row.athlete.status === "archived" ? (
          <span className="block min-w-0 opacity-60" data-archived="true">
            {node}
          </span>
        ) : (
          node
        );
      },
    }));
    grid.push({
      id: "__actions",
      header: <span className="sr-only">{t("console.athletes.list.actions")}</span>,
      width: v2 ? 112 : 56,
      minWidth: v2 ? 112 : 56,
      align: "end",
      cell: (row) => <RowActions defs={actionDefs} quick={v2} row={row} runner={runner} />,
    });
    return (
      <DataGrid<AdminAthleteRow>
        showSelectionCheckboxes
        aria-label={t("console.athletes.list.gridLabel")}
        className={clsx(
          page.isFetching && "opacity-70 transition-opacity",
          !first && "[&_thead]:sr-only",
        )}
        columns={grid}
        // Five columns fit the list's width at 1440 px: no sideways scroll (ui.md 5g.2).
        contentClassName="min-w-[720px] [&_thead]:sticky [&_thead]:top-0 [&_thead]:z-[2]"
        data={[...list]}
        getRowId={(r) => r.athlete.id}
        scrollContainerClassName={
          groups ? "overflow-x-auto" : "max-h-[min(70vh,760px)] overflow-auto"
        }
        selectedKeys={
          new Set(list.map((r) => r.athlete.id as string).filter((id) => selected.has(id)))
        }
        selectionMode="multiple"
        variant="secondary"
        onRowAction={(key) => void navigate(`${String(key)}${profileTab}`)}
        onSelectionChange={selectionChange(list)}
      />
    );
  };
  const cardList = (list: readonly AdminAthleteRow[], label: string) => (
    <ul
      aria-label={label}
      className={
        v2 && desktop
          ? "grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-3 p-4"
          : "divide-y divide-separator border-t border-separator"
      }
    >
      {list.map((r) => (
        <AthleteCard
          key={r.athlete.id}
          defs={actionDefs}
          isSelected={selected.has(r.athlete.id)}
          quick={v2}
          row={r}
          runner={runner}
          tile={v2 && desktop}
          onOpen={() => open(r)}
          onSelect={(on) => toggle([r], on)}
        />
      ))}
    </ul>
  );

  let body: ReactNode;
  if (page.isError && !rows) {
    body = <ErrorNote error={page.error} onRetry={() => void page.refetch()} />;
  } else if (!rows) {
    body = (
      <div className="px-4 pb-4">
        <RowsSkeleton label={t("console.athletes.list.loading")} rows={8} />
      </div>
    );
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
  } else if (showBoard) {
    body = (
      <BoardView<AdminAthleteRow>
        ariaLabel={t("console.athletes.list.title")}
        board={layouts.board!}
        getRowId={(r) => r.athlete.id}
        rows={rows}
        onOpen={open}
      />
    );
  } else if (showCalendar) {
    body = (
      <CalendarView<AdminAthleteRow>
        ariaLabel={t("console.athletes.list.title")}
        calendar={layouts.calendar!}
        getRowId={(r) => r.athlete.id}
        rows={rows}
        onOpen={open}
      />
    );
  } else if (showTable) {
    body = groups ? (
      <div className="space-y-4 pb-2">
        {groups.map((g, i) => (
          <section key={g.key} aria-label={g.label}>
            <GroupHeading count={g.rows.length} label={g.label} />
            {renderGrid(g.rows, i === 0)}
          </section>
        ))}
      </div>
    ) : (
      renderGrid(rows, true)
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
        {groups
          ? groups.map((g) => (
              <section key={g.key} aria-label={g.label}>
                <GroupHeading count={g.rows.length} label={g.label} />
                {cardList(g.rows, g.label)}
              </section>
            ))
          : cardList(rows, t("console.athletes.list.title"))}
      </div>
    );
  }

  const from = total === 0 ? 0 : pageIndex * PAGE_SIZE + 1;
  const to = Math.min(pageIndex * PAGE_SIZE + (rows?.length ?? 0), total);

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        description={
          page.data
            ? scopeLabel
              ? t("console.athletes.list.countLineScope", {
                  count: page.data.total,
                  scope: scopeLabel,
                })
              : t("console.athletes.list.countLine", { count: page.data.total })
            : t("console.athletes.list.descriptionShort")
        }
        module="M2"
        primary={
          registerAction
            ? {
                label: registerAction.label,
                module: "M2",
                guideId: "athletes.new",
                onPress: () => void runner.run(registerAction, [], { spot: "page" }),
              }
            : undefined
        }
        secondary={
          moreActions.length ? (
            <ActionMenu
              showLabel
              label={t("console.athletes.list.moreActions")}
              placed={moreActions}
              records={[]}
              runner={runner}
              spot="page"
            />
          ) : undefined
        }
        status="live"
        title={t("console.athletes.list.title")}
      />

      <Card
        className={clsx("min-w-0 gap-0 p-0", selected.size > 0 && "mb-24", v2 && ROW_QUICK_REVEAL)}
      >
        <div
          className={clsx("flex flex-wrap gap-3 p-4", v2 ? "items-center" : "items-end")}
          role="search"
        >
          {v2 ? (
            // Band two of three (ListToolbar): the views as chips with their live counts.
            <div className="w-full min-w-0">
              <ViewTabs
                activeId={effectiveTab}
                canSave={tabChanged}
                changed={tabChanged}
                tabs={allViews.map((v) => ({
                  id: v.id,
                  label: v.name,
                  personal: !v.builtIn,
                  count: v.builtIn ? counts[v.id] : undefined,
                }))}
                onApply={(id) => {
                  const v = allViews.find((x) => x.id === id);
                  if (!v) return;
                  setTab(id);
                  setFilters(v.filters);
                }}
                onDelete={deleteTabView}
                onReset={() => tabBase && setFilters(tabBase.filters)}
                onSave={saveTabView}
                onUpdate={updateTabView}
              />
            </div>
          ) : (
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
                  const nextViews = deleteView(personalViews, id);
                  setPersonalViews(nextViews);
                  writeMemory("athletes", { ...readMemory("athletes"), views: nextViews });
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
                const nextViews = saveView(personalViews, view);
                setPersonalViews(nextViews);
                writeMemory("athletes", { ...readMemory("athletes"), views: nextViews });
                notify.success(t("console.athletes.list.viewSaved", { name }));
              }}
            />
          )}
          {/*
           * Band three (ListToolbar "one line"): search, the active filters as chips with
           * "+ Filter", then Layout and Group at the end. On a phone the filters open in a sheet.
           */}
          <div
            className="flex w-full min-w-0 flex-wrap items-center gap-2"
            data-testid="athletes-toolbar"
          >
            <SearchFilter
              bare={v2}
              compact={v2}
              label={t("console.athletes.list.search")}
              placeholder={t("console.athletes.list.searchPlaceholder")}
              value={text}
              onChange={setText}
            />
            {desktop ? (
              <div className="min-w-0 flex-1">
                <FilterBar
                  filters={filterDefs}
                  inPlace={v2}
                  isOpen={pickerOpen}
                  valueOf={(f) => filters[f.id as keyof AthleteFilters]}
                  onChange={(f, v) => setFilter(f.id as keyof AthleteFilters, v)}
                  onClearAll={() => setFilters(NO_FILTERS)}
                  onOpenChange={setPickerOpen}
                />
              </div>
            ) : (
              <Button className="flex-1" variant="secondary" onPress={() => setFiltersOpen(true)}>
                <Funnel aria-hidden className="size-4" />
                {t("console.athletes.list.filters")}
                {activeCount ? ` · ${activeCount}` : ""}
              </Button>
            )}
            {v2 && desktop ? (
              <div className="ms-auto flex shrink-0 items-center gap-1">
                <LayoutControl layouts={OFFERED_LAYOUTS} value={layout} onChange={chooseLayout} />
                <GroupMenu columns={COLUMNS} group={group} onGroup={setGroup} />
              </div>
            ) : null}
          </div>
        </div>
        {page.isError && rows ? (
          <p className="type-small px-4 pb-2 text-danger" role="alert">
            {t("console.athletes.list.refreshFailed")}
          </p>
        ) : null}
        <div ref={bodyRef} aria-busy={page.isFetching || undefined}>
          {body}
        </div>
        <nav
          aria-label={t("console.athletes.list.pages")}
          className="flex flex-wrap items-center justify-between gap-3 border-t border-separator px-4 py-3"
        >
          <span className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span aria-live="polite" className="type-small text-muted tabular-nums">
              {total === 0
                ? t("console.athletes.list.noAthletes")
                : t("console.athletes.list.range", { from, to, total })}
              {v2 && selected.size > 0
                ? ` · ${t("console.bulk.selected", { count: selected.size })}`
                : ""}
            </span>
            {v2 && rows?.length ? (
              <span className="type-small flex items-baseline gap-1.5">
                <span className="text-muted">
                  {selected.size > 0
                    ? t("console.athletes.list.dueSelected")
                    : t("console.athletes.list.duePage")}
                </span>
                <span className="type-data font-semibold tabular-nums">
                  {moneyTotals(
                    (selected.size > 0 ? [...selected.values()] : rows).flatMap((r) =>
                      r.balance ? [r.balance] : [],
                    ),
                  )}
                </span>
              </span>
            ) : null}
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
          rows={selectedRows}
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

      {runner.host}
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

function RowActions({
  row,
  defs,
  runner,
  quick,
}: {
  row: AdminAthleteRow;
  defs: readonly ActionDef<AdminAthleteRow>[];
  runner: ReturnType<typeof useActionRunner>;
  /** New anatomy: the menu in the fixed order, with the two quick icons beside it. */
  quick?: boolean;
}) {
  const t = useT();
  const name = fullName(row.athlete);
  const placed = placeActions(defs, "row", [row]);
  const ordered = quick ? orderRowActions(placed) : placed;
  return (
    <span className="flex items-center justify-end gap-0.5">
      {quick ? (
        <RowQuick
          actions={toRowActions(ordered, row, runner)}
          row={row}
          title={name}
          onRun={(a, r) => void a.onAction(r)}
        />
      ) : null}
      <ActionMenu
        label={t("console.athletes.list.actionsFor", { name })}
        placed={ordered}
        records={[row]}
        runner={runner}
      />
    </span>
  );
}

function AthleteCard({
  row,
  isSelected,
  defs,
  runner,
  quick,
  tile,
  onSelect,
  onOpen,
}: {
  quick?: boolean;
  /** New anatomy, wide screen: each athlete is its own card in a grid. */
  tile?: boolean;
  row: AdminAthleteRow;
  isSelected: boolean;
  defs: readonly ActionDef<AdminAthleteRow>[];
  runner: ReturnType<typeof useActionRunner>;
  onSelect: (on: boolean) => void;
  onOpen: () => void;
}) {
  const t = useT();
  const name = fullName(row.athlete);
  const g = primaryGuardian(row);
  return (
    <li
      data-row-id={row.athlete.id}
      className={clsx(
        "flex items-start gap-3 px-4 py-3",
        tile && "rounded-surface border border-separator bg-surface",
        "transition-colors hover:bg-surface-row-hover focus-within:bg-surface-row-hover",
        isSelected && "bg-surface-selected",
        // Board ListRows: an archived athlete is faded; the status chip on the card says so.
        row.athlete.status === "archived" && "opacity-60",
      )}
    >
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
        className="flex min-w-0 flex-1 gap-3 rounded-control text-start outline-none focus-visible:ring-2 focus-visible:ring-focus"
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
          {nextSessionLines(row, t) ? (
            <span className="type-small mt-1.5 block text-muted">
              {t("console.athletes.list.nextSessionOn", {
                when: nextSessionLines(row, t)?.when ?? "",
              })}
            </span>
          ) : null}
          <span className="type-small mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted">
            <span>{g ? g.name : t("console.athletes.list.noGuardian")}</span>
            {row.feeLate ? (
              <>
                <LateFeeChip late={row.feeLate} t={t} />
                <span className="type-data tabular-nums">
                  {t("console.athletes.list.amountOverdue", {
                    amount: formatMoney(row.feeLate.amount),
                  })}
                </span>
              </>
            ) : null}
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
        <RowActions defs={defs} quick={quick} row={row} runner={runner} />
      </div>
    </li>
  );
}

/**
 * The built-in views' live counts for their chips (ListToolbar: the figures live in the view
 * strip, not in a row of tiles above it). Each is the server's `total` for a one-row page of that
 * view's filters, so a count matches exactly what the view shows; one per built-in view.
 */
function useBuiltInViewCounts(): Record<string, number | null | undefined> {
  const one = (id: string) => {
    const view = BUILT_IN_VIEWS.find((v) => v.id === id);
    return { ...toQuery({ ...NO_FILTERS, ...view?.filters }, ""), limit: 1 };
  };
  const current = useAdminAthletePage(one("current"));
  const action = useAdminAthletePage(one("action"));
  const ineligible = useAdminAthletePage(one("ineligible"));
  const documents = useAdminAthletePage(one("documents"));
  const suspended = useAdminAthletePage(one("suspended"));
  const archived = useAdminAthletePage(one("archived"));
  return {
    current: viewCount(current),
    action: viewCount(action),
    ineligible: viewCount(ineligible),
    documents: viewCount(documents),
    suspended: viewCount(suspended),
    archived: viewCount(archived),
  };
}
