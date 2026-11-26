import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import type { OwnerSnapshot, ReportScheduleView } from "@academorix/api";
import {
  useAuditLogPages,
  useOwnerSnapshot,
  useRemoveSavedReport,
  useReportCatalog,
  useReportDigestPreview,
  useReportRecipients,
  useReportSchedules,
  useSaveReportSchedule,
  useSavedReports,
} from "@academorix/api/react";
import type { Id, ReportScheduleId, SavedReportId, ScheduleCadence } from "@academorix/domain";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowRightArrowLeft,
  Calculator,
  ChartColumn,
  ChartLine,
  CircleDollar,
  Clock,
  Envelope,
  FileText,
  Funnel,
  Lock,
  MapPin,
  Persons,
  Rocket,
  SquareCheck,
  Star,
  StarFill,
  ArrowRotateRight,
  Ticket,
} from "@gravity-ui/icons";
import { Button, Card, Chip, SearchField } from "@heroui/react";
import { Fragment, useState, type ComponentType, type ReactNode, type SVGProps } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { useI18n, useT } from "@/lib/i18n";

import { KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import { Bound } from "../commerce/kit";
import { ModuleChip, runWithToast } from "../crud";
import {
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  RouteOverlayForm,
  useOverlayLayer,
} from "../drawer";
import { formatDate } from "../format";
import { PageShell, PageTabs } from "../layout";
import { ErrorNote, Panel, RowsSkeleton } from "../ui";
import {
  REPORT_GROUPS,
  useReportsCan,
  useReportStars,
  useReportText,
  type ReportGroupId,
} from "./kit";

/*
 * /reports — the overview (the academy snapshot as KPI tiles, spec 051 §56), the index of reports
 * in groups with stars and a search (reports a role cannot open are not listed, one line says
 * how many groups that hides), saved reports and scheduled email reports. /reports/schedules/new
 * and /:id open the schedule drawer; sending waits on the Resend adapter, so every schedule says so.
 */

type Tab = "overview" | "reports" | "saved" | "schedules" | "exports";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

/** One card of the index: where it opens, what it is called, what it answers. */
interface ReportEntry {
  id: string;
  group: ReportGroupId;
  title: string;
  description: string;
  href: string;
  Icon: Icon;
  /** A saved view: shown in Starred with a trailing arrow, starred from the Saved tab. */
  saved?: boolean;
  /** The role cannot open it: counted in "groups not shown", never drawn. */
  available: boolean;
}

const ICONS: Record<string, Icon> = {
  attendance: SquareCheck,
  coach_utilisation: Persons,
  term_review: FileText,
  eventMaps: MapPin,
  enrollment_funnel: Funnel,
  retention: ArrowRotateRight,
  venue_occupancy: ChartColumn,
  onboarding: Rocket,
  revenue: ChartLine,
  arrears: Clock,
  pnl: CircleDollar,
  sessionFunding: Ticket,
  budgets: Calculator,
  ledgerExport: ArrowDownToLine,
  currencies: ArrowRightArrowLeft,
};
const GROUP_OF: Record<string, ReportGroupId> = {
  attendance: "attendance",
  coach_utilisation: "attendance",
  term_review: "attendance",
  eventMaps: "attendance",
  enrollment_funnel: "enrolment",
  retention: "enrolment",
  venue_occupancy: "enrolment",
  onboarding: "enrolment",
  revenue: "money",
  arrears: "money",
  pnl: "money",
  sessionFunding: "money",
  budgets: "money",
  ledgerExport: "money",
  currencies: "money",
};
const iconOf = (key: string): Icon => ICONS[key] ?? ChartColumn;

export function ReportsHomeView() {
  const t = useT();
  const can = useReportsCan();
  const catalog = useReportCatalog(can.view);
  const saved = useSavedReports(can.view);
  const schedules = useReportSchedules(can.view);
  const entries = useReportEntries(catalog.data);
  const visibleCount = entries.filter((e) => e.available).length;

  if (!can.view)
    return (
      <PageShell title={t("console.ops.reports.home.title")} variant="list">
        <EmptyState
          action={
            <Link className="type-small font-semibold text-link hover:underline" to="/">
              {t("console.ops.reports.home.goHome")}
            </Link>
          }
          icon={<Lock aria-hidden className="size-6" />}
          title={t("console.ops.reports.home.noAccess")}
          why={t("console.ops.reports.home.noAccessWhy")}
        />
      </PageShell>
    );

  const count = (n: number | undefined) => (n === undefined ? null : n);
  return (
    <PageShell
      actions={<ModuleChip module="M11" status="live" />}
      description={t("console.ops.reports.home.description")}
      title={t("console.ops.reports.home.title")}
      variant="list"
    >
      <PageTabs<Tab>
        ariaLabel={t("console.ops.reports.home.tabs")}
        panelClassName="pt-6"
        tabs={[
          {
            id: "overview",
            label: t("console.ops.reports.home.tabOverview"),
            content: <Overview />,
          },
          {
            id: "reports",
            label: t("console.ops.reports.home.tabs"),
            count: catalog.data ? visibleCount : null,
            content: (
              <ReportsIndex
                entries={entries}
                error={catalog.isError ? catalog.error : null}
                loaded={Boolean(catalog.data)}
                onRetry={() => void catalog.refetch()}
                savedViews={saved.data ?? []}
              />
            ),
          },
          {
            id: "saved",
            label: t("console.ops.reports.home.tabSaved"),
            count: count(saved.data?.length),
            content: <SavedList />,
          },
          {
            id: "schedules",
            label: t("console.ops.reports.home.tabSchedules"),
            count: count(schedules.data?.length),
            content: <ScheduleList canSchedule={can.export} />,
          },
          ...(can.history
            ? [
                {
                  id: "exports" as const,
                  label: t("console.ops.reports.home.tabExports"),
                  content: <ExportsHistory />,
                },
              ]
            : []),
        ]}
      />
    </PageShell>
  );
}

/** Every report the index knows, with whether this role can open it. */
function useReportEntries(catalog: ReturnType<typeof useReportCatalog>["data"]): ReportEntry[] {
  const t = useT();
  const text = useReportText();
  const can = useReportsCan();
  if (!catalog) return [];
  const out: ReportEntry[] = [];
  const add = (key: string, title: string, description: string, href: string, available = true) =>
    out.push({
      id: key,
      group: GROUP_OF[key] ?? "attendance",
      title,
      description,
      href,
      Icon: iconOf(key),
      available,
    });
  add(
    "attendance",
    t("console.ops.reports.chart.attendanceLink"),
    t("console.ops.reports.home.attendanceDescription"),
    "/attendance/analytics",
  );
  for (const r of catalog.reports.filter((x) => x.key !== "attendance"))
    add(
      r.key,
      text.title(r.key, r.title),
      text.description(r.key, r.description),
      `/reports/${r.key}`,
      r.available,
    );
  for (const r of catalog.athleteReports)
    add(
      r.key,
      text.title(r.key, r.title),
      text.description(r.key, r.description),
      `/reports/${r.key.replace(/_/g, "-")}`,
    );
  add(
    "eventMaps",
    t("console.studio.kit.eventMaps"),
    t("console.ops.reports.home.eventMapsDescription"),
    "/studio/event-map",
  );
  if (can.onboarding)
    add(
      "onboarding",
      t("console.onb.analytics.title"),
      t("console.onb.analytics.description"),
      "/reports/onboarding",
    );
  add(
    "pnl",
    t("console.ops.reports.home.pnlTitle"),
    t("console.ops.reports.home.pnlDescription"),
    "/finance/overview",
    can.finance,
  );
  // R1-77 (ACA-848): the finance reports, one tab each on /reports/finance.
  add(
    "sessionFunding",
    t("console.reports.finance.tab.sessions"),
    t("console.reports.finance.index.sessions"),
    "/reports/finance?tab=sessions",
    can.finance,
  );
  add(
    "budgets",
    t("console.reports.finance.tab.budgets"),
    t("console.reports.finance.index.budgets"),
    "/reports/finance?tab=budgets",
    can.finance,
  );
  add(
    "ledgerExport",
    t("console.reports.finance.tab.ledger"),
    t("console.reports.finance.index.ledger"),
    "/reports/finance?tab=ledger",
    can.finance,
  );
  add(
    "currencies",
    t("console.reports.finance.tab.currencies"),
    t("console.reports.finance.index.currencies"),
    "/reports/finance?tab=currencies",
    can.finance,
  );
  return out;
}

/** The text with the searched word marked (accent-soft, never colour alone: the mark element). */
function Highlight({ text, query }: { text: string; query: string }): ReactNode {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return text;
  const lower = text.toLocaleLowerCase();
  // `toLocaleLowerCase` can change a string's length (some letters): then mark nothing.
  if (lower.length !== text.length || !lower.includes(q)) return text;
  const parts: ReactNode[] = [];
  let from = 0;
  for (let at = lower.indexOf(q); at >= 0; at = lower.indexOf(q, from)) {
    if (at > from) parts.push(text.slice(from, at));
    parts.push(
      <mark key={at} className="rounded-control bg-accent-soft p-0 text-accent-soft-foreground">
        {text.slice(at, at + q.length)}
      </mark>,
    );
    from = at + q.length;
  }
  if (from < text.length) parts.push(text.slice(from));
  return parts;
}

function ReportsIndex({
  entries,
  loaded,
  error,
  onRetry,
  savedViews,
}: {
  entries: readonly ReportEntry[];
  loaded: boolean;
  error: unknown;
  onRetry: () => void;
  savedViews: readonly { id: string; key: string; name: string }[];
}) {
  const t = useT();
  const { stars, toggle } = useReportStars();
  const [query, setQuery] = useState("");
  const q = query.trim().toLocaleLowerCase();
  if (error) return <ErrorNote error={error} onRetry={onRetry} />;
  if (!loaded) return <RowsSkeleton rows={6} />;

  const open = entries.filter((e) => e.available);
  const matches = (e: ReportEntry) =>
    !q || `${e.title} ${e.description}`.toLocaleLowerCase().includes(q);
  const found = open.filter(matches);
  const savedEntries: ReportEntry[] = savedViews
    .filter((s) => stars.includes(`saved:${s.id}`))
    .map((s) => ({
      id: `saved:${s.id}`,
      group: GROUP_OF[s.key] ?? "attendance",
      title: s.name,
      description: t("console.ops.reports.home.savedView"),
      href: s.key === "attendance" ? "/attendance/analytics" : `/reports/${s.key}?saved=${s.id}`,
      Icon: iconOf(s.key),
      saved: true,
      available: true,
    }));
  const starred = [...found.filter((e) => stars.includes(e.id)), ...savedEntries.filter(matches)];
  const groups = REPORT_GROUPS.map((g) => ({
    ...g,
    candidates: entries.filter((e) => e.group === g.id),
    items: found.filter((e) => e.group === g.id),
  }));
  const shown = groups.filter((g) => g.items.length > 0);
  const hidden = groups.filter(
    (g) => g.candidates.length > 0 && !g.candidates.some((e) => e.available),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <SearchField
          aria-label={t("console.ops.reports.home.searchLabel")}
          className="w-full sm:w-100"
          value={query}
          onChange={setQuery}
        >
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input placeholder={t("console.ops.reports.home.searchPlaceholder")} />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
        <span aria-live="polite" className="type-caption ms-auto text-muted">
          {q
            ? t("console.ops.reports.home.searchMatches", { count: found.length })
            : t("console.ops.reports.home.searchCount", {
                reports: open.length,
                groups: shown.length,
              })}
        </span>
      </div>

      {q && found.length === 0 ? (
        <div className="space-y-3 rounded-surface bg-surface p-4 shadow-surface">
          <div className="space-y-1.5">
            <p className="type-small font-semibold">
              {t("console.ops.reports.home.noMatchTitle", { query: query.trim() })}
            </p>
            <p className="type-small text-muted">{t("console.ops.reports.home.noMatchWhy")}</p>
          </div>
          <Button size="sm" variant="ghost" onPress={() => setQuery("")}>
            {t("console.ops.reports.home.clearSearch")}
          </Button>
        </div>
      ) : null}

      {starred.length > 0 ? (
        <Fragment>
          <section aria-labelledby="reports-group-starred" className="space-y-3">
            <div className="space-y-1">
              <h2 className="type-h3 flex items-center gap-2" id="reports-group-starred">
                <Star aria-hidden className="size-4.5 text-mark" />
                {t("console.ops.reports.home.groupStarred")}
              </h2>
              <p className="type-small text-muted">
                {t("console.ops.reports.home.groupStarredHint")}
              </p>
            </div>
            <CardGrid>
              {starred.map((e) => (
                <ReportCard
                  key={e.id}
                  entry={e}
                  query={query}
                  starred
                  onToggle={() => toggle(e.id)}
                />
              ))}
            </CardGrid>
          </section>
          <hr className="border-separator" />
        </Fragment>
      ) : null}

      {shown.map((g) => (
        <section key={g.id} aria-labelledby={`reports-group-${g.id}`} className="space-y-3">
          <div className="space-y-1">
            <h2 className="type-h3" id={`reports-group-${g.id}`}>
              {t(g.title)}
            </h2>
            <p className="type-small text-muted">{t(g.hint)}</p>
          </div>
          <CardGrid>
            {g.items.map((e) => (
              <ReportCard
                key={e.id}
                entry={e}
                query={query}
                starred={stars.includes(e.id)}
                onToggle={() => toggle(e.id)}
              />
            ))}
          </CardGrid>
        </section>
      ))}

      {hidden.length > 0 && !q ? (
        <p className="type-small flex items-center gap-2 text-muted">
          <Lock aria-hidden className="size-3.5 shrink-0" />
          {t("console.ops.reports.home.hiddenGroups", { count: hidden.length })}
        </p>
      ) : null}
    </div>
  );
}

function CardGrid({ children }: { children: ReactNode }) {
  return <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{children}</ul>;
}

/**
 * One report: the name opens it (the link covers the card), the star at the end keeps it in
 * Starred. A saved view in Starred has an arrow instead: it is unstarred from the Saved tab.
 */
function ReportCard({
  entry,
  query,
  starred,
  onToggle,
}: {
  entry: ReportEntry;
  query: string;
  starred: boolean;
  onToggle: () => void;
}) {
  const t = useT();
  const { Icon } = entry;
  return (
    <li className="min-w-0">
      <Card className="relative h-full min-h-19 flex-row items-center gap-3 py-3 ps-3 pe-2 transition-colors hover:bg-surface-secondary">
        <span
          aria-hidden
          className="grid size-10 shrink-0 place-items-center rounded-control bg-surface-secondary text-mark"
        >
          <Icon className="size-5.5" />
        </span>
        <div className="flex min-w-0 grow flex-col gap-0.5">
          <Link
            aria-label={
              entry.saved
                ? t("console.ops.reports.home.openSavedView", { name: entry.title })
                : undefined
            }
            className="type-small w-fit font-semibold! text-foreground outline-none after:absolute after:inset-0 after:rounded-surface hover:underline focus-visible:after:ring-2 focus-visible:after:ring-focus"
            to={entry.href}
          >
            <Highlight query={query} text={entry.title} />
          </Link>
          <span className="type-small text-muted">
            <Highlight query={query} text={entry.description} />
          </span>
        </div>
        {entry.saved ? (
          <ArrowRight aria-hidden className="size-4.5 shrink-0 text-mark rtl:-scale-x-100" />
        ) : (
          <Button
            aria-label={t(
              starred ? "console.ops.reports.home.unstar" : "console.ops.reports.home.star",
              { name: entry.title },
            )}
            aria-pressed={starred}
            className="relative shrink-0 pointer-coarse:size-11"
            isIconOnly
            size="sm"
            variant="ghost"
            onPress={onToggle}
          >
            {starred ? (
              <StarFill aria-hidden className="size-4 text-mark" />
            ) : (
              <Star aria-hidden className="size-4" />
            )}
          </Button>
        )}
      </Card>
    </li>
  );
}

function SavedList() {
  const t = useT();
  const q = useSavedReports();
  const remove = useRemoveSavedReport();
  const { isStarred, toggle } = useReportStars();
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <RowsSkeleton rows={4} />;
  if (q.data.length === 0)
    return (
      <EmptyState
        title={t("console.ops.reports.home.noSaved")}
        why={t("console.ops.reports.home.noSavedHint")}
      />
    );
  return (
    <Panel bodyClassName="px-0 pb-0" title={t("console.ops.reports.home.savedReports")}>
      <ul className="divide-y divide-separator">
        {q.data.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <Link
                className="font-semibold text-link underline-offset-4 hover:underline"
                to={
                  s.key === "attendance"
                    ? "/attendance/analytics"
                    : `/reports/${s.key}?saved=${s.id}`
                }
              >
                {s.name}
              </Link>
              <p className="type-small text-muted">
                {s.mine
                  ? t("console.ops.reports.home.yours")
                  : t("console.ops.reports.home.by", { name: s.ownerName })}{" "}
                ·{" "}
                {s.shared
                  ? t("console.ops.reports.home.shared")
                  : t("console.ops.reports.home.onlyYou")}{" "}
                ·{" "}
                {t("console.ops.reports.home.savedOn", {
                  date: formatDate(s.createdAt.slice(0, 10)),
                })}
                {s.schedules
                  ? ` · ${t("console.ops.reports.home.scheduleCount", { count: s.schedules })}`
                  : ""}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <Button
                aria-label={t(
                  isStarred(`saved:${s.id}`)
                    ? "console.ops.reports.home.unstar"
                    : "console.ops.reports.home.star",
                  { name: s.name },
                )}
                aria-pressed={isStarred(`saved:${s.id}`)}
                className="pointer-coarse:size-11"
                isIconOnly
                size="sm"
                variant="ghost"
                onPress={() => toggle(`saved:${s.id}`)}
              >
                {isStarred(`saved:${s.id}`) ? (
                  <StarFill aria-hidden className="size-4 text-mark" />
                ) : (
                  <Star aria-hidden className="size-4" />
                )}
              </Button>
              <Link
                className="type-small inline-flex min-h-6 items-center gap-1 px-2 text-link underline-offset-4 hover:underline"
                to={`/reports/schedules/new?saved=${s.id}`}
              >
                <Clock aria-hidden className="size-3.5" />
                {t("console.ops.reports.view.schedule")}
              </Link>
              {s.mine ? (
                <Button
                  isPending={remove.isPending}
                  size="sm"
                  variant="ghost"
                  onPress={() =>
                    void runWithToast(
                      () => remove.mutateAsync({ id: s.id }),
                      t("console.ops.reports.home.removed"),
                    )
                  }
                >
                  {t("console.ops.reports.home.remove")}
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/**
 * The academy at a glance: attendance, collections, arrears and capacity from the reports
 * snapshot. The money tiles appear only when the server returns them (`reports.finance`).
 */
function Overview() {
  const t = useT();
  const q = useOwnerSnapshot();
  const label = t("console.ops.reports.home.overviewKpis");
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <KpiStripSkeleton count={4} label={label} />;
  return <OverviewTiles label={label} s={q.data} />;
}

function OverviewTiles({ s, label }: { s: OwnerSnapshot; label: string }) {
  const t = useT();
  const { format } = useI18n();
  const pctText = (x: number | null) => (x === null ? "—" : format.percent(x));
  const a = s.attendance;
  return (
    <div className="space-y-2">
      <KpiStrip label={label}>
        <MetricKpi
          comparison={t("console.analytics.vsPrev30d")}
          detail={t("console.ops.reports.home.overviewAtRisk", { count: a.atRisk })}
          href={a.href}
          kind="percent"
          label={t("console.analytics.kpi.attendance30d")}
          // delta is in percentage points against the 30 days before
          previous={a.rate30d === null || a.delta === null ? null : a.rate30d - a.delta / 100}
          tone={a.atRisk ? "warning" : undefined}
          value={a.rate30d}
        />
        {s.collections ? (
          <MetricKpi
            currency={s.collections.collectedThisMonth.currency}
            detail={t("console.ops.reports.home.overviewInvoiced", {
              amount: format.money(s.collections.invoicedThisMonth),
            })}
            href={s.collections.href}
            kind="money"
            label={t("console.analytics.kpi.collectedThisMonth")}
            value={s.collections.collectedThisMonth.amountMinor}
          />
        ) : null}
        {s.arrears ? (
          <MetricKpi
            currency={s.arrears.total.currency}
            detail={t("console.ops.reports.home.overviewOverdue", {
              payers: s.arrears.payers,
              amount: format.money(s.arrears.over60),
            })}
            href={s.arrears.href}
            kind="money"
            label={t("console.analytics.kpi.overdue")}
            tone={s.arrears.over60.amountMinor > 0 ? "danger" : undefined}
            value={s.arrears.total.amountMinor}
          />
        ) : null}
        <MetricKpi
          detail={t("console.ops.reports.home.overviewFill", {
            fill: pctText(s.capacity.rosterFill),
            full: s.capacity.fullSquads,
          })}
          href={s.capacity.href}
          kind="percent"
          label={t("console.ops.reports.home.overviewOccupancy")}
          value={s.capacity.occupancy}
        />
      </KpiStrip>
      <p className="type-small text-muted">
        {t("console.ops.reports.home.overviewAsOf", { date: formatDate(s.asOf.slice(0, 10)) })}
      </p>
    </div>
  );
}

/** Who exported which report and when: the audit log's `report.exported` events. */
function ExportsHistory() {
  const t = useT();
  const q = useAuditLogPages({ action: "report.exported", limit: 25 });
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <RowsSkeleton rows={4} />;
  const events = q.data.pages.flatMap((p) => p.items);
  return (
    <Panel
      bodyClassName="px-0 pb-0"
      description={t("console.ops.reports.home.exportsDescription")}
      title={t("console.ops.reports.home.exportsTitle")}
    >
      {events.length === 0 ? (
        <EmptyState
          title={t("console.ops.reports.home.noExports")}
          why={t("console.ops.reports.home.noExportsWhy")}
        />
      ) : (
        <ul className="divide-y divide-separator">
          {events.map((e) => (
            <li key={e.id} className="px-4 py-3">
              <p className="font-semibold">{e.target.label}</p>
              <p className="type-small text-muted">
                {e.actor.name} · {formatDate(e.occurredAt.slice(0, 10))}
              </p>
            </li>
          ))}
        </ul>
      )}
      {q.hasNextPage ? (
        <div className="p-3">
          <Button
            isPending={q.isFetchingNextPage}
            size="sm"
            variant="ghost"
            onPress={() => void q.fetchNextPage()}
          >
            {t("console.ops.reports.home.loadOlder")}
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}

function ScheduleList({ canSchedule }: { canSchedule: boolean }) {
  const t = useT();
  const q = useReportSchedules();
  const navigate = useNavigate();
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <RowsSkeleton rows={4} />;
  return (
    <Panel
      action={
        canSchedule ? (
          <Button size="sm" onPress={() => void navigate("/reports/schedules/new")}>
            {t("console.ops.reports.home.newSchedule")}
          </Button>
        ) : undefined
      }
      bodyClassName="px-0 pb-0"
      description={t("console.ops.reports.home.schedulesDescription")}
      title={t("console.ops.reports.home.schedulesTitle")}
    >
      {q.data.length === 0 ? (
        <EmptyState
          title={t("console.ops.reports.home.noSchedules")}
          why={t("console.ops.reports.home.noSchedulesWhy")}
        />
      ) : (
        <ul className="divide-y divide-separator">
          {q.data.map((s) => (
            <ScheduleRow key={s.id} s={s} />
          ))}
        </ul>
      )}
    </Panel>
  );
}

function ScheduleRow({ s }: { s: ReportScheduleView }) {
  const { t, format } = useI18n();
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <Link
          className="font-semibold text-link underline-offset-4 hover:underline"
          to={`/reports/schedules/${s.id}`}
        >
          {s.reportName}
        </Link>
        <p className="type-small text-muted">
          {s.summary} ·{" "}
          {t("console.ops.reports.home.to", { names: s.recipients.map((r) => r.name).join(", ") })}
          {s.attachCsv ? ` · ${t("console.ops.reports.home.csvAttached")}` : ""}
        </p>
        {s.lastOutcome ? <p className="type-small text-warning">{s.lastOutcome}</p> : null}
      </div>
      <Chip color={s.active ? "success" : "default"} size="sm" variant="soft">
        <Chip.Label>
          {s.active && s.nextRunAt
            ? t("console.ops.reports.home.next", { time: format.dateTime(s.nextRunAt) })
            : t("console.ops.reports.home.paused")}
        </Chip.Label>
      </Chip>
    </li>
  );
}

// --- schedule drawer ------------------------------------------------------------------------

/** Weekday names (0 = Sunday) in the UI language; 1 Jan 2023 was a Sunday. */
const weekdayNames = (locale: string) => {
  const f = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" });
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2023, 0, 1 + i))));
};

export function ScheduleRoute() {
  const t = useT();
  const { id } = useParams();
  return (
    <RouteDrawer
      kind="report-schedule"
      ariaLabel={t("console.ops.reports.home.scheduleLabel")}
      prev="/reports?tab=schedules"
      size="lg"
    >
      <ScheduleDrawer id={id && id !== "new" ? (id as ReportScheduleId) : null} />
    </RouteDrawer>
  );
}

function ScheduleDrawer({ id }: { id: ReportScheduleId | null }) {
  const { t, formatLocale } = useI18n();
  const can = useReportsCan();
  const [params] = useSearchParams();
  const saved = useSavedReports();
  const schedules = useReportSchedules();
  const recipients = useReportRecipients(can.export);
  const save = useSaveReportSchedule();
  const existing = id ? schedules.data?.find((s) => s.id === id) : undefined;
  const [draft, setDraft] = useState<{
    savedReportId: string;
    cadence: ScheduleCadence;
    weekday: number;
    dayOfMonth: number;
    hour: number;
    recipientUserIds: string[];
    attachCsv: boolean;
    active: boolean;
  } | null>(null);
  const initial = {
    savedReportId: existing?.savedReportId ?? params.get("saved") ?? saved.data?.[0]?.id ?? "",
    cadence: existing?.cadence ?? "weekly",
    weekday: existing?.weekday ?? 1,
    dayOfMonth: existing?.dayOfMonth ?? 1,
    hour: existing?.hour ?? 7,
    recipientUserIds: [...(existing?.recipientUserIds ?? [])],
    attachCsv: existing?.attachCsv ?? false,
    active: existing?.active ?? true,
  };
  const d = draft ?? initial;
  /** Unsaved edits: closing (×, Cancel, Esc, backdrop) or navigating away asks first. */
  const isDirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(initial);
  const layer = useOverlayLayer();
  const set = (p: Partial<typeof d>) => setDraft({ ...d, ...p });
  const preview = useReportDigestPreview(existing ? existing.id : null);

  if (!can.export)
    return (
      <ResourceDrawer title={t("console.ops.reports.home.scheduleTitle")}>
        <EmptyState
          title={t("console.ops.reports.home.noScheduleAccess")}
          why={t("console.ops.reports.home.noScheduleAccessWhy")}
        />
      </ResourceDrawer>
    );
  if (saved.isPending || schedules.isPending)
    return (
      <ResourceDrawer title={t("console.ops.reports.home.scheduleTitle")}>
        <RowsSkeleton />
      </ResourceDrawer>
    );
  if (id && !existing)
    return (
      <ResourceDrawer title={t("console.ops.reports.view.schedule")}>
        <EmptyState
          title={t("console.ops.reports.home.scheduleNotFound")}
          why={t("console.ops.reports.home.scheduleNotFoundWhy")}
        />
      </ResourceDrawer>
    );
  if (!saved.data?.length)
    return (
      <ResourceDrawer title={t("console.ops.reports.home.scheduleTitle")}>
        <EmptyState
          title={t("console.ops.reports.home.saveFirst")}
          why={t("console.ops.reports.home.saveFirstHint")}
        />
      </ResourceDrawer>
    );

  const formId = "report-schedule-form";
  return (
    <ResourceDrawer
      primary={{
        label: existing
          ? t("console.ops.reports.home.saveSchedule")
          : t("console.ops.reports.home.createSchedule"),
        form: formId,
        isPending: save.isPending,
      }}
      subtitle={t("console.ops.reports.home.scheduleSubtitle")}
      title={existing ? existing.reportName : t("console.ops.reports.home.scheduleTitle")}
    >
      <RouteOverlayForm
        className="space-y-6"
        id={formId}
        isDirty={isDirty}
        onSubmit={() => {
          void runWithToast(
            () =>
              save.mutateAsync({
                id: existing?.id,
                savedReportId: d.savedReportId as SavedReportId,
                cadence: d.cadence,
                weekday: d.weekday,
                dayOfMonth: d.dayOfMonth,
                hour: d.hour,
                recipientUserIds: d.recipientUserIds as Id<"user">[],
                attachCsv: d.attachCsv,
                active: d.active,
              }),
            existing
              ? t("console.ops.reports.home.scheduleSaved")
              : t("console.ops.reports.home.scheduleCreated"),
          ).then((ok) => {
            if (ok) layer.forceClose();
          });
        }}
      >
        <DrawerSection title={t("console.ops.reports.home.whatWhen")}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Bound
              field={{
                name: "saved",
                label: t("console.ops.reports.home.savedReport"),
                kind: "select",
                options: saved.data.map((s) => ({ id: s.id, label: s.name })),
              }}
              value={d.savedReportId}
              onChange={(v) => set({ savedReportId: v as string })}
            />
            <Bound
              field={{
                name: "cadence",
                label: t("console.ops.reports.home.howOften"),
                kind: "select",
                options: [
                  { id: "weekly", label: t("console.ops.reports.home.weekly") },
                  { id: "monthly", label: t("console.ops.reports.home.monthly") },
                ],
              }}
              value={d.cadence}
              onChange={(v) => set({ cadence: v as ScheduleCadence })}
            />
            {d.cadence === "weekly" ? (
              <Bound
                field={{
                  name: "weekday",
                  label: t("console.ops.reports.home.day"),
                  kind: "select",
                  options: weekdayNames(formatLocale).map((w, i) => ({ id: String(i), label: w })),
                }}
                value={String(d.weekday)}
                onChange={(v) => set({ weekday: Number(v) })}
              />
            ) : (
              <Bound
                field={{
                  name: "dom",
                  label: t("console.ops.reports.home.dayOfMonth"),
                  kind: "number",
                  min: 1,
                  max: 28,
                }}
                value={d.dayOfMonth}
                onChange={(v) => set({ dayOfMonth: Number(v) })}
              />
            )}
            <Bound
              field={{
                name: "hour",
                label: t("console.ops.reports.home.hour"),
                kind: "select",
                options: Array.from({ length: 24 }, (_, h) => ({
                  id: String(h),
                  label: `${String(h).padStart(2, "0")}:00`,
                })),
              }}
              value={String(d.hour)}
              onChange={(v) => set({ hour: Number(v) })}
            />
          </div>
        </DrawerSection>
        <DrawerSection title={t("console.ops.reports.home.whoGets")}>
          <Bound
            field={{
              name: "recipients",
              label: t("console.ops.reports.home.recipients"),
              kind: "multiselect",
              options: (recipients.data ?? []).map((r) => ({
                id: r.userId,
                label: `${r.name} · ${r.role.replace(/_/g, " ")}`,
              })),
            }}
            value={d.recipientUserIds}
            onChange={(v) => set({ recipientUserIds: v as string[] })}
          />
          <p className="type-small mt-2 text-muted">
            {t("console.ops.reports.home.recipientsHint")}
          </p>
          <div className="mt-3 grid gap-2">
            <Bound
              field={{
                name: "csv",
                label: t("console.ops.reports.home.attachCsv"),
                kind: "switch",
              }}
              value={d.attachCsv}
              onChange={(v) => set({ attachCsv: Boolean(v) })}
            />
            <Bound
              field={{
                name: "active",
                label: t("console.ops.reports.home.active"),
                kind: "switch",
              }}
              value={d.active}
              onChange={(v) => set({ active: Boolean(v) })}
            />
          </div>
        </DrawerSection>
        {existing ? (
          <DrawerSection title={t("console.ops.reports.home.previewTitle")}>
            <PageState
              error={preview.error}
              isPending={!preview.data}
              onRetry={() => void preview.refetch()}
              rows={3}
            >
              {preview.data ? (
                <div className="space-y-2 rounded-surface border border-separator p-3 type-small">
                  <p className="inline-flex items-center gap-1.5 font-semibold">
                    <Envelope aria-hidden className="size-4" />
                    {preview.data.reportTitle}
                  </p>
                  <p className="type-small text-muted">{preview.data.scopeLabel}</p>
                  <ul className="type-small grid grid-cols-2 gap-1">
                    {preview.data.highlights.map((h) => (
                      <li key={h.label}>
                        <span className="text-muted">{h.label}: </span>
                        <span className="type-data">{h.value}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="type-small text-muted">
                    {t("console.ops.reports.home.rowsShown", {
                      shown: preview.data.preview.rows.length,
                      total: preview.data.totalRows,
                    })}{" "}
                    ·{" "}
                    {preview.data.csv
                      ? t("console.ops.reports.home.csvAttachedFile", {
                          filename: preview.data.csv.filename,
                        })
                      : t("console.ops.reports.home.noAttachment")}{" "}
                    · {t("console.ops.reports.home.notSent")}
                  </p>
                </div>
              ) : null}
            </PageState>
          </DrawerSection>
        ) : null}
      </RouteOverlayForm>
    </ResourceDrawer>
  );
}
