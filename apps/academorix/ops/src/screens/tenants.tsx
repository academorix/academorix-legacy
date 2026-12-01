import type { OperatorTenant } from "@academorix/api";
import { ListScreen } from "@/components/list-screen/list-screen";
import { OpsDialogFrame } from "@/components/ops-dialog/ops-dialog";
import { OpsGrid } from "@/components/ops-grid/ops-grid";
import { reasonOkFor } from "@/functions/reason-rule.function";
import { useReasonRule } from "@/components/reason-rule/reason-rule";
import {
  useOperatorFoundingPlaces,
  useOperatorSubscriptions,
  useOperatorTenants,
  useSetAcademySuspended,
  useSupportSession,
} from "@academorix/api/react";
import { ACADEMY_PLANS, dataRegion, dataRegionName, isAcademyPlanId } from "@academorix/domain";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { ArrowDownToLine, Bookmark, LayoutColumns3, Plus, TrashBin } from "@gravity-ui/icons";
import {
  Button,
  buttonVariants,
  Description,
  Dropdown,
  FieldError,
  Input,
  Label,
  Link as HeroLink,
  Pagination,
  TextArea,
  TextField,
} from "@heroui/react";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { BillingLabel, LifecycleChip } from "@/components/academy-state/academy-state";
import { DataRegionName } from "@/components/data-region/data-region";
import { DetailDrawer } from "@/components/detail-drawer/detail-drawer";
import { KpiTile, KpiTiles } from "@/components/kpi-tiles/kpi-tiles";
import { Picker } from "@/components/picker/picker";
import {
  ACADEMIES_PAGE_SIZE,
  academiesCsv,
  academyFigures,
  clampPage,
  holdsFoundingOffer,
  pageCount,
  pageRange,
  pageSlice,
  pageWindow,
  QUICK_VIEWS,
  selectedQuickView,
  toggleQuickView,
  type QuickView,
} from "@/functions/academies-view";
import {
  BUILT_IN_VIEWS,
  builtInFilters,
  canSaveView,
  currentView,
  DEFAULT_VIEW_STATE,
  hiddenFromShown,
  HIDEABLE_COLUMNS,
  isSortColumn,
  MAX_SAVED_VIEWS,
  parseSavedViews,
  removeView,
  SAVED_VIEWS_KEY,
  saveView,
  serializeSavedViews,
  shownColumns,
  sortAcademies,
  VIEW_NAME_MAX,
  viewName,
  type AcademiesViewState,
  type AcademyColumn,
  type BuiltInView,
  type SavedView,
} from "@/functions/academies-views";
import {
  distinctSorted,
  matchesAcademy,
  matchesPlan,
  matchesRegion,
} from "@/functions/filter.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  BILLINGS,
  billingOf,
  LIFECYCLES,
  lifecycleOf,
  matchesStates,
  subscriptionsByTenant,
} from "@/functions/lifecycle.function";
import { Choice, Facts } from "@/components/ui";

/*
 * Academies (ADR-0015 module 1, feedback #62): every academy with its lifecycle (Setting up →
 * Live → Suspended / Closing) and, separately, its billing state (Trial / Active / Past due /
 * Read-only / Cancelling), plan, usage against the plan's limits, country and age — counts only,
 * never a person. A row opens the academy's page; suspend / reinstate stay one click away here.
 * Board OpsAcademies adds the figures under the title, the tiles that filter (Live, On trial, Past
 * due), Export (the academies shown, every page) and "Invite an academy" (roster `support`, the
 * same as the Invites page), and pages of 25 rows. ACA-2633 adds the Monthly, Last active and Owner
 * columns and the Founding offer tile (all from the server's list read), saved views (All, On
 * trial, Past due, Founding offer and the operator's own, kept in this browser: filters, sort and
 * the columns shown), sorting by a column header and the Columns control.
 */

const QUICK_LABEL = {
  live: "ops.lifecycle.live",
  trial: "ops.billing.trial",
  pastDue: "ops.billing.pastDue",
} as const satisfies Record<QuickView, string>;

const VIEW_LABEL = {
  all: "ops.tenants.view.all",
  trial: "ops.billing.trial",
  pastDue: "ops.billing.pastDue",
  founding: "ops.tenants.founding",
} as const satisfies Record<BuiltInView, string>;

/** Each column's name in the Columns control (the same words as its header). */
const COLUMN_LABEL = {
  name: "ops.tenants.col.name",
  slug: "ops.tenants.col.slug",
  lifecycle: "ops.lifecycle.label",
  billing: "ops.billing.label",
  plan: "ops.tenants.col.plan",
  monthly: "ops.tenants.col.monthly",
  trialEnds: "ops.subs.col.trialEnds",
  athletes: "ops.tenants.col.athletesLimit",
  staffLogins: "ops.tenants.col.staffLogins",
  lastActive: "ops.tenants.col.lastActive",
  owner: "ops.tenants.col.owner",
  country: "ops.tenants.col.country",
  region: "ops.tenants.col.region",
  created: "ops.tenants.col.created",
  actions: "ops.tenants.col.actions",
} as const satisfies Record<AcademyColumn, string>;

/** The grid's least width for the columns shown (wide enough that no header wraps). */
const gridWidth = (columns: number) =>
  columns > 12 ? "min-w-[1640px]" : columns > 8 ? "min-w-[1340px]" : "min-w-[960px]";

/** The operator's saved views in this browser; storage may be blocked, then there are none. */
function readSavedViews(): SavedView[] {
  try {
    return parseSavedViews(globalThis.localStorage?.getItem(SAVED_VIEWS_KEY));
  } catch {
    return [];
  }
}

function writeSavedViews(views: readonly SavedView[]) {
  try {
    globalThis.localStorage?.setItem(SAVED_VIEWS_KEY, serializeSavedViews(views));
  } catch {
    // Blocked storage: the views last for this tab.
  }
}

/** The academies shown as a CSV file in this browser (names, addresses, states, counts and amounts; no person). */
function exportAcademies(csv: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "academies.csv";
  a.click();
  URL.revokeObjectURL(url);
}
export function TenantsScreen() {
  const { t, format, locale } = useI18n();
  const q = useOperatorTenants();
  const subs = useOperatorSubscriptions();
  const canInvite = useSupportSession().data?.capabilities.includes("support") ?? false;
  const places = useOperatorFoundingPlaces();
  const [search, setSearch] = useState("");
  // The view: filters (lifecycle, billing, plan, ADR 0046 data region, founding offer), the sort
  // and the hidden columns. A saved view restores all of it; a built-in view sets the filters.
  const [view, setView] = useState<AcademiesViewState>(() => ({
    ...DEFAULT_VIEW_STATE,
    hidden: [],
  }));
  const patchView = (p: Partial<AcademiesViewState>) => setView((v) => ({ ...v, ...p }));
  const { lifecycle, billing, plan, region } = view;
  const [saved, setSaved] = useState<SavedView[]>(readSavedViews);
  const keepViews = (next: SavedView[]) => {
    setSaved(next);
    writeSavedViews(next);
  };
  const [naming, setNaming] = useState(false);
  const [target, setTarget] = useState<OperatorTenant | null>(null);
  const [peek, setPeek] = useState<OperatorTenant | null>(null);
  const regions = useMemo(() => distinctSorted((q.data ?? []).map((a) => a.dataRegion)), [q.data]);
  const byTenant = useMemo(
    () => subscriptionsByTenant(subs.data?.subscriptions ?? []),
    [subs.data],
  );
  const rows = useMemo(
    () =>
      (q.data ?? []).filter(
        (a) =>
          matchesAcademy(search, a) &&
          matchesPlan(a.plan, plan) &&
          matchesRegion(a.dataRegion, region) &&
          (!view.founding || holdsFoundingOffer(a)) &&
          matchesStates(a, byTenant.get(a.id) ?? null, { lifecycle, billing }),
      ),
    [q.data, search, lifecycle, billing, plan, region, view.founding, byTenant],
  );
  const sorted = useMemo(() => sortAcademies(rows, view.sort), [rows, view.sort]);
  const ratio = (used: number | null, limit: number | null) =>
    `${used === null ? "—" : format.number(used)}${limit === null ? "" : ` / ${format.number(limit)}`}`;
  const figures = useMemo(() => academyFigures(q.data ?? [], byTenant), [q.data, byTenant]);
  const quick = selectedQuickView({ lifecycle, billing });
  const pressQuick = (tile: QuickView) => {
    patchView(toggleQuickView({ lifecycle, billing }, tile));
  };
  const showing = currentView(view, saved);
  const showingId = showing?.id ?? null;
  const viewOptions: { id: string; label: string }[] = [
    ...BUILT_IN_VIEWS.map((id) => ({ id, label: t(VIEW_LABEL[id]) })),
    ...saved.map((v) => ({ id: v.id, label: v.name })),
  ];
  const pickView = (id: string) => {
    const mine = saved.find((v) => v.id === id);
    if (mine) setView({ ...mine.state, hidden: [...mine.state.hidden] });
    else {
      const builtIn = BUILT_IN_VIEWS.find((b) => b === id);
      if (builtIn) patchView(builtInFilters(builtIn));
    }
  };
  // Pages: a changed filter starts again at page 1 (React's "adjust state when a prop changes").
  const [page, setPage] = useState(1);
  const filterKey = [search, lifecycle, billing, plan, region, String(view.founding)].join(
    "\u0000",
  );
  const [pagedFor, setPagedFor] = useState(filterKey);
  if (pagedFor !== filterKey) {
    setPagedFor(filterKey);
    setPage(1);
  }
  const current = clampPage(page, rows.length, ACADEMIES_PAGE_SIZE);
  const pages = pageCount(rows.length, ACADEMIES_PAGE_SIZE);
  const shown = pageSlice(sorted, current, ACADEMIES_PAGE_SIZE);
  const range = pageRange(current, rows.length, ACADEMIES_PAGE_SIZE);

  const visible = shownColumns(view.hidden);
  const columns = tenantColumns({
    t,
    format,
    ratio,
    byTenant,
    onPeek: setPeek,
    onSuspend: setTarget,
  }).filter((c) => visible.some((id) => id === c.id));
  const placesData = places.data ?? null;

  return (
    <ListScreen
      actions={
        <>
          <Button
            aria-label={t("ops.tenants.exportLabel")}
            isDisabled={rows.length === 0}
            size="sm"
            variant="secondary"
            onPress={() => exportAcademies(academiesCsv(rows, byTenant))}
          >
            <ArrowDownToLine aria-hidden className="size-4" />
            {t("ops.tenants.export")}
          </Button>
          <Dropdown>
            <Button aria-label={t("ops.tenants.columnsLabel")} size="sm" variant="secondary">
              <LayoutColumns3 aria-hidden className="size-4" />
              {t("ops.tenants.columns")}
            </Button>
            <Dropdown.Popover className="min-w-[220px]" placement="bottom end">
              <Dropdown.Menu
                aria-label={t("ops.tenants.columnsLabel")}
                selectedKeys={new Set(visible)}
                selectionMode="multiple"
                onSelectionChange={(keys) =>
                  patchView({
                    hidden: keys === "all" ? [] : hiddenFromShown([...keys].map((k) => String(k))),
                  })
                }
              >
                {HIDEABLE_COLUMNS.map((id) => (
                  <Dropdown.Item key={id} id={id} textValue={t(COLUMN_LABEL[id])}>
                    <Label>{t(COLUMN_LABEL[id])}</Label>
                    <Dropdown.ItemIndicator />
                  </Dropdown.Item>
                ))}
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>
          {/* Opens the Invites page, where the invitation is written (the same roster capability). */}
          {canInvite ? (
            <HeroLink
              className={buttonVariants({ variant: "secondary", size: "sm" })}
              href="/invites"
            >
              <Plus aria-hidden className="size-4" />
              {t("ops.tenants.invite")}
            </HeroLink>
          ) : null}
        </>
      }
      after={
        <>
          <DetailDrawer
            eyebrow={peek ? t(`ops.lifecycle.${lifecycleOf(peek)}`) : undefined}
            footer={
              peek ? (
                <Link
                  className={buttonVariants({ variant: "primary", size: "sm" })}
                  to={`/tenants/${peek.id}`}
                >
                  {t("ops.tenants.openPage")}
                </Link>
              ) : null
            }
            isOpen={!!peek}
            title={peek?.name ?? ""}
            onClose={() => setPeek(null)}
          >
            {peek ? (
              <Facts
                single
                items={[
                  {
                    label: t("ops.tenants.col.slug"),
                    value: <span dir="ltr">{peek.slug}</span>,
                  },
                  {
                    label: t("ops.tenants.col.plan"),
                    value: isAcademyPlanId(peek.plan) ? ACADEMY_PLANS[peek.plan].name : "—",
                  },
                  {
                    label: t("ops.subs.col.trialEnds"),
                    value:
                      peek.planStatus === "trialing" && peek.trialEndsAt
                        ? format.date(peek.trialEndsAt)
                        : "—",
                  },
                  {
                    label: t("ops.tenants.col.branches"),
                    value: ratio(peek.usage.branches, peek.limits.branches),
                  },
                  {
                    label: t("ops.tenants.col.athletesLimit"),
                    value: ratio(peek.usage.athletes, peek.limits.athletes),
                  },
                  {
                    label: t("ops.tenants.col.staffLogins"),
                    value: ratio(peek.usage.staffLogins, peek.limits.staffLogins),
                  },
                  { label: t("ops.tenants.col.country"), value: peek.country ?? "—" },
                  {
                    label: t("ops.tenants.col.region"),
                    value: <DataRegionName id={peek.dataRegion} />,
                  },
                  { label: t("ops.tenants.col.created"), value: format.date(peek.createdAt) },
                ]}
              />
            ) : null}
          </DetailDrawer>
          <SuspendDialog academy={target} onClose={() => setTarget(null)} />
          <SaveViewDialog
            isOpen={naming}
            views={saved}
            onClose={() => setNaming(false)}
            onSave={(name) => {
              keepViews(saveView(saved, name, view, `v${Date.now().toString(36)}`));
              setNaming(false);
            }}
          />
        </>
      }
      beforeToolbar={
        <div className="flex flex-wrap items-end gap-2">
          <Choice
            label={t("ops.tenants.views")}
            options={viewOptions}
            value={showingId}
            onChange={pickView}
          />
          <Button
            isDisabled={showing?.kind === "saved"}
            size="sm"
            variant="ghost"
            onPress={() => setNaming(true)}
          >
            <Bookmark aria-hidden className="size-4" />
            {t("ops.tenants.saveView")}
          </Button>
          {showing?.kind === "saved" ? (
            <Button
              aria-label={t("ops.tenants.removeViewOf", {
                name: saved.find((v) => v.id === showing.id)?.name ?? "",
              })}
              size="sm"
              variant="ghost"
              onPress={() => keepViews(removeView(saved, showing.id))}
            >
              <TrashBin aria-hidden className="size-4" />
              {t("ops.tenants.removeView")}
            </Button>
          ) : null}
        </div>
      }
      description={
        q.data
          ? figures.athletes === null
            ? t("ops.tenants.summaryNoAthletes", {
                total: format.number(figures.total),
                regions: format.number(figures.liveRegions),
              })
            : t("ops.tenants.summary", {
                total: format.number(figures.total),
                regions: format.number(figures.liveRegions),
                athletes: format.number(figures.athletes),
              })
          : t("ops.desc.tenants")
      }
      emptyText={t("ops.tenants.empty")}
      filters={
        <>
          <Choice
            label={t("ops.lifecycle.label")}
            options={[
              { id: "all" as const, label: t("ops.lifecycle.all") },
              ...LIFECYCLES.map((s) => ({ id: s, label: t(`ops.lifecycle.${s}`) })),
            ]}
            value={lifecycle}
            onChange={(next) => patchView({ lifecycle: next })}
          />
          <Choice
            label={t("ops.billing.label")}
            options={[
              { id: "all" as const, label: t("ops.billing.all") },
              ...BILLINGS.map((s) => ({ id: s, label: t(`ops.billing.${s}`) })),
            ]}
            value={billing}
            onChange={(next) => patchView({ billing: next })}
          />
          <Picker
            className="w-56"
            label={t("ops.tenants.col.plan")}
            options={[
              { id: "all", label: t("ops.billing.all") },
              ...Object.values(ACADEMY_PLANS).map((p) => ({ id: p.id, label: p.name })),
              { id: "none", label: t("ops.dash.noPlan") },
            ]}
            value={plan}
            onChange={(id) => patchView({ plan: id ?? "all" })}
          />
          <Picker
            className="w-56"
            label={t("ops.tenants.col.region")}
            options={[
              { id: "all", label: t("ops.tenants.allRegions") },
              ...regions.map((id) => {
                const r = dataRegion(id);
                return { id, label: r ? dataRegionName(r, locale) : id };
              }),
            ]}
            value={region}
            onChange={(id) => patchView({ region: id ?? "all" })}
          />
        </>
      }
      isEmpty={rows.length === 0}
      kpis={
        q.data ? (
          <KpiTiles label={t("ops.tenants.tiles")}>
            {QUICK_VIEWS.map((tile) => (
              <KpiTile
                key={tile}
                hint={quick === tile ? t("ops.tenants.tileHintOn") : t("ops.tenants.tileHint")}
                isSelected={quick === tile}
                label={t(QUICK_LABEL[tile])}
                state={tile === "live" || !subs.isPending ? "ready" : "loading"}
                value={format.number(figures[tile])}
                onPress={() => pressQuick(tile)}
              />
            ))}
            <KpiTile
              hint={
                view.founding
                  ? t("ops.tenants.tileHintOn")
                  : placesData
                    ? t("ops.tenants.foundingPlaces", {
                        used: format.number(placesData.used),
                        total: format.number(placesData.total),
                      })
                    : t("ops.tenants.tileHint")
              }
              isSelected={view.founding}
              label={t("ops.tenants.founding")}
              value={format.number(figures.founding)}
              onPress={() => patchView({ founding: !view.founding })}
            />
          </KpiTiles>
        ) : null
      }
      notice={
        subs.isError ? (
          <p className="text-xs text-muted">{t("ops.dash.attention.billingMissing")}</p>
        ) : null
      }
      query={q}
      search={{ label: t("ops.tenants.search"), value: search, onChange: setSearch }}
      title={t("ops.tenants.title")}
    >
      <div className="space-y-3">
        <OpsGrid<OperatorTenant>
          aria-label={t("ops.tenants.title")}
          columns={columns}
          contentClassName={gridWidth(columns.length)}
          data={shown}
          getRowId={(a) => a.id}
          // The list sorts itself (every page, before paging); the grid only shows the order.
          sortDescriptor={view.sort ?? { column: "name", direction: "ascending" }}
          onSortChange={(d) => {
            if (isSortColumn(d.column))
              patchView({ sort: { column: d.column, direction: d.direction } });
          }}
        />
        <Pagination
          aria-label={t("ops.list.pages")}
          className="w-full flex-wrap justify-between gap-x-4 gap-y-2"
          size="sm"
        >
          <Pagination.Summary className="text-xs text-muted tabular-nums">
            {t("ops.list.showing", {
              from: format.number(range.from),
              to: format.number(range.to),
              total: format.number(range.total),
            })}
          </Pagination.Summary>
          {pages > 1 ? (
            <Pagination.Content>
              <Pagination.Item>
                <Pagination.Previous
                  aria-label={t("ops.list.previous")}
                  isDisabled={current === 1}
                  onPress={() => setPage(current - 1)}
                >
                  <Pagination.PreviousIcon />
                </Pagination.Previous>
              </Pagination.Item>
              {pageWindow(current, pages).map((n, i) =>
                n === "gap" ? (
                  <Pagination.Item key={`gap-${i}`}>
                    <Pagination.Ellipsis />
                  </Pagination.Item>
                ) : (
                  <Pagination.Item key={n}>
                    <Pagination.Link
                      aria-label={t("ops.list.page", { page: format.number(n) })}
                      isActive={n === current}
                      onPress={() => setPage(n)}
                    >
                      {format.number(n)}
                    </Pagination.Link>
                  </Pagination.Item>
                ),
              )}
              <Pagination.Item>
                <Pagination.Next
                  aria-label={t("ops.list.next")}
                  isDisabled={current === pages}
                  onPress={() => setPage(current + 1)}
                >
                  <Pagination.NextIcon />
                </Pagination.Next>
              </Pagination.Item>
            </Pagination.Content>
          ) : null}
        </Pagination>
      </div>
    </ListScreen>
  );
}

type Translate = ReturnType<typeof useI18n>["t"];
type Format = ReturnType<typeof useI18n>["format"];

/** The academies grid's columns. Module-level: its cells are not components defined during render. */
function tenantColumns({
  t,
  format,
  ratio,
  byTenant,
  onPeek,
  onSuspend,
}: {
  t: Translate;
  format: Format;
  ratio: (used: number | null, limit: number | null) => string;
  byTenant: ReturnType<typeof subscriptionsByTenant>;
  onPeek: (a: OperatorTenant) => void;
  onSuspend: (a: OperatorTenant) => void;
}): DataGridColumn<OperatorTenant>[] {
  return [
    {
      id: "name",
      header: t("ops.tenants.col.name"),
      isRowHeader: true,
      allowsSorting: true,
      cell: (a) => (
        <Link className="font-medium text-link hover:underline" to={`/tenants/${a.id}`}>
          {a.name}
        </Link>
      ),
    },
    { id: "slug", header: t("ops.tenants.col.slug"), cell: (a) => <span dir="ltr">{a.slug}</span> },
    {
      id: "lifecycle",
      header: t("ops.lifecycle.label"),
      cell: (a) => <LifecycleChip lifecycle={lifecycleOf(a)} />,
    },
    {
      id: "billing",
      header: t("ops.billing.label"),
      cell: (a) => <BillingLabel billing={billingOf(a, byTenant.get(a.id) ?? null)} />,
    },
    {
      id: "plan",
      header: t("ops.tenants.col.plan"),
      allowsSorting: true,
      cell: (a) => (isAcademyPlanId(a.plan) ? ACADEMY_PLANS[a.plan].name : "—"),
    },
    {
      // ACA-2633: the plan's monthly amount (integer minor units, formatMoney); "—" when unread.
      id: "monthly",
      header: t("ops.tenants.col.monthly"),
      align: "end",
      allowsSorting: true,
      cellClassName: "tabular-nums",
      cell: (a) => (a.monthly ? format.money(a.monthly) : "—"),
    },
    {
      id: "trialEnds",
      header: t("ops.subs.col.trialEnds"),
      cell: (a) =>
        a.planStatus === "trialing" && a.trialEndsAt ? format.date(a.trialEndsAt) : "—",
    },
    {
      id: "athletes",
      header: t("ops.tenants.col.athletesLimit"),
      align: "end",
      allowsSorting: true,
      cellClassName: "tabular-nums",
      cell: (a) => ratio(a.usage.athletes, a.limits.athletes),
    },
    {
      id: "staffLogins",
      header: t("ops.tenants.col.staffLogins"),
      align: "end",
      cellClassName: "tabular-nums",
      cell: (a) => ratio(a.usage.staffLogins, a.limits.staffLogins),
    },
    {
      id: "lastActive",
      header: t("ops.tenants.col.lastActive"),
      allowsSorting: true,
      cell: (a) => (a.lastActiveAt ? format.relative(a.lastActiveAt) : "—"),
    },
    {
      // The organization's owner, a name only (the academy page shows the owners in full).
      id: "owner",
      header: t("ops.tenants.col.owner"),
      cell: (a) => (a.owner ? <span dir="auto">{a.owner.name}</span> : "—"),
    },
    { id: "country", header: t("ops.tenants.col.country"), cell: (a) => a.country ?? "—" },
    {
      id: "region",
      header: t("ops.tenants.col.region"),
      cell: (a) => <DataRegionName id={a.dataRegion} />,
    },
    {
      id: "created",
      header: t("ops.tenants.col.created"),
      allowsSorting: true,
      cell: (a) => format.date(a.createdAt),
    },
    {
      id: "actions",
      header: t("ops.tenants.col.actions"),
      align: "end",
      // Only active ⇄ suspended (tenancy refuses the rest): no button for closing / setup.
      cell: (a) => (
        <div className="flex justify-end gap-1">
          <Button
            aria-label={t("ops.tenants.peekOf", { name: a.name })}
            size="sm"
            variant="secondary"
            onPress={() => onPeek(a)}
          >
            {t("ops.drawer.details")}
          </Button>
          {a.status === "active" || a.status === "suspended" ? (
            <Button
              aria-label={t(
                a.status === "active" ? "ops.tenants.suspendOf" : "ops.tenants.reinstateOf",
                {
                  name: a.name,
                },
              )}
              size="sm"
              variant={a.status === "active" ? "danger-soft" : "secondary"}
              onPress={() => onSuspend(a)}
            >
              {t(a.status === "active" ? "ops.tenants.suspend" : "ops.tenants.reinstate")}
            </Button>
          ) : null}
        </div>
      ),
    },
  ];
}

/** Suspend or reinstate one academy, with a reason kept in its audit log (row 2.41). */
function SuspendDialog({
  academy,
  onClose,
}: {
  academy: OperatorTenant | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const change = useSetAcademySuspended();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const suspend = academy?.status === "active";
  const rule = useReasonRule();
  const missing = !reasonOkFor(rule, reason);
  const close = () => {
    setReason("");
    setTried(false);
    change.reset();
    onClose();
  };
  const confirm = () => {
    setTried(true);
    if (missing || !academy) return;
    change.mutate({ id: academy.id, suspend, reason: reason.trim() }, { onSuccess: close });
  };
  return (
    <OpsDialogFrame
      cancelLabel={t("ops.tenants.cancel")}
      canConfirm
      confirmLabel={t(suspend ? "ops.tenants.suspend" : "ops.tenants.reinstate")}
      danger={suspend}
      isOpen={!!academy}
      isPending={change.isPending}
      maxWidth="sm:max-w-[460px]"
      title={t(suspend ? "ops.tenants.suspendTitle" : "ops.tenants.reinstateTitle", {
        name: academy?.name ?? "",
      })}
      onClose={close}
      onConfirm={confirm}
    >
      <p className="text-sm text-muted">
        {t(suspend ? "ops.tenants.suspendBody" : "ops.tenants.reinstateBody")}
      </p>
      <TextField
        className="w-full"
        isInvalid={tried && missing}
        isRequired
        name="reason"
        value={reason}
        onChange={setReason}
      >
        <Label>{t("ops.tenants.reason")}</Label>
        <TextArea className="w-full" maxLength={rule.max} rows={3} />
        <Description>{t("ops.tenants.reasonHint")}</Description>
        <FieldError>{t("ops.detail.reasonShort", { min: rule.min })}</FieldError>
      </TextField>
      {change.isError ? (
        <p className="text-sm text-danger" role="alert">
          {t("ops.state.error")}
        </p>
      ) : null}
    </OpsDialogFrame>
  );
}

/**
 * "Save as a view" (board OpsAcademies, ACA-2633): names the filters, sort and columns shown now.
 * The same name (any case) updates that view; twelve views at most. Kept in this browser only.
 */
function SaveViewDialog({
  isOpen,
  views,
  onClose,
  onSave,
}: {
  isOpen: boolean;
  views: readonly SavedView[];
  onClose: () => void;
  onSave: (name: string) => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [tried, setTried] = useState(false);
  const kept = viewName(name);
  const full = kept !== null && !canSaveView(views, kept);
  const close = () => {
    setName("");
    setTried(false);
    onClose();
  };
  const confirm = () => {
    setTried(true);
    if (!kept || full) return;
    onSave(kept);
    setName("");
    setTried(false);
  };
  return (
    <OpsDialogFrame
      cancelLabel={t("ops.tenants.cancel")}
      canConfirm
      confirmLabel={t("ops.tenants.save")}
      isOpen={isOpen}
      isPending={false}
      maxWidth="sm:max-w-[420px]"
      title={t("ops.tenants.saveViewTitle")}
      onClose={close}
      onConfirm={confirm}
    >
      <p className="text-sm text-muted">{t("ops.tenants.saveViewBody")}</p>
      <TextField
        className="w-full"
        isInvalid={tried && !kept}
        isRequired
        name="viewName"
        value={name}
        onChange={setName}
      >
        <Label>{t("ops.tenants.viewName")}</Label>
        <Input className="w-full" maxLength={VIEW_NAME_MAX} />
        <Description>{t("ops.tenants.viewNameHint", { max: VIEW_NAME_MAX })}</Description>
        <FieldError>{t("ops.tenants.viewNameError", { max: VIEW_NAME_MAX })}</FieldError>
      </TextField>
      {full ? (
        <p className="text-sm text-warning" role="alert">
          {t("ops.tenants.viewsFull", { max: MAX_SAVED_VIEWS })}
        </p>
      ) : null}
    </OpsDialogFrame>
  );
}
