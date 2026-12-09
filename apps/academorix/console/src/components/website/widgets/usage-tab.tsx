import {
  dataRegion,
  dataRegionHosting,
  type WidgetUsageCount,
  type WidgetUsageWire,
} from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import { CircleCheck, EyeSlash, MapPin, PersonXmark } from "@gravity-ui/icons";
import { Skeleton } from "@heroui/react";
import { useState } from "react";

import { formatNumber, formatShortDate } from "@/components/dashboard/format";
import { MetricKpi as Kpi } from "@/components/dashboard/analytics/metric-kpi";
import { ErrorState, StatusChip, SummaryTable, type SummaryColumn } from "@/components/platform";
import { useI18n } from "@/components/i18n/i18n";

import { useWidgetT, type WidgetKey } from "./strings";
import { isWidgetId } from "./widgets-model";

/*
 * A big figure is set in the display face, black italic, tabular (owner rule 6, 15 Nov night):
 * the shared Kpi draws its value in the body face at "md" (the global change belongs in
 * MetricKpi: proposed in the w3i-console report), so the figure's slot is restyled here
 * (still the Kpi's own slot, so it keeps its label, comparison and a11y roles). Latin digits in
 * every language: the display face has no Arabic digits.
 */
const KPI_FIGURE =
  "[&_[data-slot=kpi-value]]:type-title [&_[data-slot=kpi-value]]:font-black! [&_[data-slot=kpi-value]]:italic! [&_[data-slot=kpi-value]]:tabular-nums";

/*
 * The Usage tab of /website/widgets (canvas EmbedUsage; study 03 §10): views, trial requests and
 * family confirmations against the period before, the sites showing a widget, then by site and by
 * widget, and how it is counted. Kept with the academy's data, where the data-region registry says
 * it is hosted today (ACA-2125: the place is `dataRegionHosting`, never written in the words):
 * totals per site address and day, no cookies, no visitor ids; below 10 the server answers null and the screen says "Under 10"
 * so no family stands out. The period (7 or 30 days) and "Export totals" sit in the page head.
 */

type Query = {
  data?: WidgetUsageWire;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
};

/** A count as the board writes it: the number, or "Under 10". */
export function useCount() {
  const w = useWidgetT();
  return (n: WidgetUsageCount): string =>
    n === null ? w("console.website.widgets.usage.under10") : formatNumber(n);
}

/** The widget's name ("Trial booking"), or the word itself for one the console doesn't list. */
export function useWidgetName() {
  const w = useWidgetT();
  return (id: string): string =>
    isWidgetId(id) ? w(`console.website.widgets.kind.${id}.name` as WidgetKey) : id;
}

export function UsageTab({ query }: { query: Query }) {
  const w = useWidgetT();
  const count = useCount();
  const widgetName = useWidgetName();
  if (query.isPending)
    return (
      <div
        aria-busy
        aria-label={w("console.website.widgets.loading")}
        className="grid gap-4 md:grid-cols-4"
      >
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-28 rounded-surface" />
        ))}
      </div>
    );
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const u = query.data!;
  const quiet = u.views === null || u.views === 0;
  const pct =
    u.requests && u.confirmed !== null && u.requests > 0
      ? Math.round((u.confirmed / u.requests) * 100)
      : null;

  return (
    <div className="flex flex-col gap-6">
      <p className="type-small text-muted">
        {w(`console.website.widgets.usage.period.${u.days}`, {
          from: formatShortDate(u.from),
          to: formatShortDate(u.to),
        })}
      </p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi
          className={KPI_FIGURE}
          comparison={w("console.website.widgets.usage.against", { days: u.days })}
          detail={u.views === null ? w("console.website.widgets.usage.quiet") : undefined}
          display={u.views === null ? count(null) : undefined}
          label={w("console.website.widgets.usage.views")}
          previous={u.views === null ? null : u.viewsBefore}
          value={u.views ?? null}
        />
        <Kpi
          className={KPI_FIGURE}
          comparison={w("console.website.widgets.usage.against", { days: u.days })}
          detail={u.requests === null ? w("console.website.widgets.usage.noChange") : undefined}
          display={u.requests === null ? count(null) : undefined}
          label={w("console.website.widgets.usage.requests")}
          previous={u.requests === null ? null : u.requestsBefore}
          value={u.requests ?? null}
        />
        <Kpi
          className={KPI_FIGURE}
          detail={pct === null ? undefined : w("console.website.widgets.usage.ofRequests", { pct })}
          display={u.confirmed === null ? count(null) : undefined}
          label={w("console.website.widgets.usage.confirmed")}
          value={u.confirmed ?? null}
        />
        <Kpi
          className={KPI_FIGURE}
          detail={w("console.website.widgets.usage.ofAllowed", { count: u.sitesAllowed })}
          label={w("console.website.widgets.usage.sites")}
          value={u.sitesShowing}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi
          className={KPI_FIGURE}
          comparison={w("console.website.widgets.usage.against", { days: u.days })}
          display={u.filtered === null ? count(null) : undefined}
          label={w("console.website.widgets.usage.filteredKpi")}
          previous={u.filtered === null ? null : u.filteredBefore}
          value={u.filtered}
        />
        <Kpi
          className={KPI_FIGURE}
          comparison={w("console.website.widgets.usage.against", { days: u.days })}
          display={u.booked === null ? count(null) : undefined}
          label={w("console.website.widgets.usage.bookedKpi")}
          previous={u.booked === null ? null : u.bookedBefore}
          value={u.booked}
        />
      </div>

      {quiet && !u.bySite.length ? (
        <p className="type-small flex items-start gap-2 text-muted">
          <EyeSlash aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{w("console.website.widgets.usage.vague")}</span>
        </p>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-12">
          <section
            aria-labelledby="usage-by-site"
            className="overflow-hidden rounded-surface border border-separator bg-surface lg:col-span-7"
          >
            <div className="flex items-baseline justify-between gap-2 border-b border-separator px-4 py-3">
              <h2 className="type-small font-semibold!" id="usage-by-site">
                {w("console.website.widgets.usage.bySite")}
              </h2>
              <span className="type-caption text-muted">
                {w("console.website.widgets.usage.bySiteCaption")}
              </span>
            </div>
            <SummaryTable
              caption={w("console.website.widgets.usage.bySite")}
              columns={bySiteColumns({ w, count, widgetName })}
              getRowId={(s) => s.host}
              minWidth={520}
              rows={u.bySite}
            />
          </section>
          <section
            aria-labelledby="usage-by-widget"
            className="overflow-hidden rounded-surface border border-separator bg-surface lg:col-span-5"
          >
            <div className="flex items-baseline justify-between gap-2 border-b border-separator px-4 py-3">
              <h2 className="type-small font-semibold!" id="usage-by-widget">
                {w("console.website.widgets.usage.byWidget")}
              </h2>
              <span className="type-caption text-muted">
                {w("console.website.widgets.usage.days", { days: u.days })}
              </span>
            </div>
            <SummaryTable
              caption={w("console.website.widgets.usage.byWidget")}
              columns={byWidgetColumns({ w, count, widgetName })}
              getRowId={(r) => r.widget}
              minWidth={360}
              rows={u.byWidget}
            />
          </section>
        </div>
      )}

      <section
        aria-labelledby="usage-how"
        className="flex flex-col gap-2 rounded-surface border border-separator bg-surface-secondary p-4"
      >
        <h2 className="type-small font-semibold!" id="usage-how">
          {w("console.website.widgets.usage.how.title")}
        </h2>
        <ul className="type-small flex flex-col gap-1.5">
          {(["noCookies", "perSite", "under10"] as const).map((k) => (
            <li key={k} className="flex items-start gap-2">
              <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
              <span>{w(`console.website.widgets.usage.how.${k}`)}</span>
            </li>
          ))}
          <HostedLine />
        </ul>
      </section>
    </div>
  );
}

/**
 * Where the counts are kept (ACA-2125): the academy's home region's hosting words, read from the
 * data-region registry in the reader's language: "… hosted in Helsinki, Finland", the place alone, never
 * the provider or a region code (ACA-2872 r4). A hosting location line (ui.md "Flags", ACA-2872
 * r2): the map pin, decorative and not mirrored, then the place in words; never a flag or the
 * globe. Nothing is said for a region with no hosting text (or before the tenancy snapshot names
 * one).
 */
function HostedLine() {
  const w = useWidgetT();
  const { locale } = useI18n();
  const { tenant } = useTenant();
  const region = tenant?.dataRegion ? dataRegion(tenant.dataRegion) : undefined;
  const hosting = region ? dataRegionHosting(region, locale) : null;
  if (!region || !hosting) return null;
  return (
    <li className="flex items-start gap-2">
      <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
      <span>{w("console.website.widgets.usage.how.hosting", { region: hosting.name })}</span>
    </li>
  );
}

/*
 * The tables' columns are built here, outside the component, so a cell is a plain function the table
 * calls and not a component defined in a render; what a cell needs comes in as a prop.
 */
type ColumnContext = {
  w: ReturnType<typeof useWidgetT>;
  count: ReturnType<typeof useCount>;
  widgetName: ReturnType<typeof useWidgetName>;
};

function bySiteColumns({
  w,
  count,
  widgetName,
}: ColumnContext): SummaryColumn<WidgetUsageWire["bySite"][number]>[] {
  return [
    {
      id: "site",
      header: w("console.website.widgets.usage.col.site"),
      cell: (s) => (
        <span className="flex flex-col gap-1">
          <bdi className="type-small font-mono!" dir="ltr">
            {s.host}
          </bdi>
          {s.listed ? null : (
            <span className="flex flex-wrap items-center gap-2">
              <StatusChip
                icon={PersonXmark}
                label={w("console.website.widgets.usage.notListed")}
                tone="warning"
              />
              <span className="type-caption text-muted">
                {s.linkShown === null
                  ? w("console.website.widgets.usage.linkShownFew")
                  : w("console.website.widgets.usage.linkShown", {
                      count: s.linkShown,
                    })}
              </span>
            </span>
          )}
        </span>
      ),
    },
    {
      id: "widgets",
      header: w("console.website.widgets.usage.col.widgets"),
      cell: (s) =>
        s.widgets.length
          ? s.widgets.length > 1
            ? w("console.website.widgets.usage.widgetsMore", {
                name: widgetName(s.widgets[0]!),
                count: s.widgets.length - 1,
              })
            : widgetName(s.widgets[0]!)
          : "",
    },
    {
      id: "views",
      header: w("console.website.widgets.usage.col.views"),
      align: "end",
      cell: (s) => count(s.views),
    },
    {
      id: "requests",
      header: w("console.website.widgets.usage.col.requests"),
      align: "end",
      cell: (s) => count(s.requests),
    },
    {
      id: "seen",
      header: w("console.website.widgets.usage.col.lastSeen"),
      cell: (s) => (s.lastSeenAt ? <SeenDay iso={s.lastSeenAt} /> : ""),
    },
  ];
}

function byWidgetColumns({
  w,
  count,
  widgetName,
}: ColumnContext): SummaryColumn<WidgetUsageWire["byWidget"][number]>[] {
  return [
    {
      id: "widget",
      header: w("console.website.widgets.usage.col.widget"),
      cell: (r) => <b className="type-small font-semibold!">{widgetName(r.widget)}</b>,
    },
    {
      id: "views",
      header: w("console.website.widgets.usage.col.views"),
      align: "end",
      cell: (r) => count(r.views),
    },
    {
      id: "then",
      header: w("console.website.widgets.usage.col.then"),
      // What visitors did next (board EmbedUsage): a form's steps, the branch filter,
      // "pressed Book a place"; each only when it happened.
      cell: (r) => (
        <span className="type-small text-muted">
          {[
            r.started !== 0 || r.sent !== 0
              ? w("console.website.widgets.usage.startedSent", {
                  started: count(r.started),
                  sent: count(r.sent),
                })
              : null,
            r.filtered !== 0
              ? w("console.website.widgets.usage.filtered", {
                  count: count(r.filtered),
                })
              : null,
            r.booked !== 0
              ? w("console.website.widgets.usage.booked", { count: count(r.booked) })
              : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      ),
    },
  ];
}

function SeenDay({ iso }: { iso: string }) {
  const w = useWidgetT();
  // The day is read once when the cell first draws, not on every render.
  const [now] = useState(() => Date.now());
  const d = new Date(iso);
  if (d.toDateString() === new Date(now).toDateString())
    return <>{w("console.website.widgets.when.today")}</>;
  if (d.toDateString() === new Date(now - 86_400_000).toDateString())
    return <>{w("console.website.widgets.when.yesterday")}</>;
  return <>{formatShortDate(iso.slice(0, 10))}</>;
}

/** The totals as a CSV file the person saves (no personal data: sites, widgets and counts). */
export function usageCsv(u: WidgetUsageWire, under10: string): string {
  const c = (n: WidgetUsageCount) => (n === null ? under10 : String(n));
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const lines = [
    ["site", "widgets", "views", "requests", "listed", "link_shown", "last_seen"].join(","),
    ...u.bySite.map((s) =>
      [
        q(s.host),
        q(s.widgets.join(" ")),
        q(c(s.views)),
        q(c(s.requests)),
        s.listed,
        q(c(s.linkShown)),
        s.lastSeenAt ?? "",
      ].join(","),
    ),
  ];
  return `${lines.join("\n")}\n`;
}
