import { EmptyState } from "@/components/platform/empty-state";
import type { FacilityView, OccupancyItem } from "@academorix/api";
import {
  useFacilities,
  useFacilityDay,
  useFacilityUtilisation,
  useFlag,
  useSetFacilitySettings,
} from "@academorix/api/react";
import {
  describeDay,
  FACILITY_KIND_LABEL,
  formatMinutes,
  localDateOf,
  utcToLocal,
  weekdayOf,
  type FacilityKind,
  type Id,
} from "@academorix/domain";
import { Button, Card } from "@heroui/react";
import { SummaryTable, ToolbarToggle } from "@/components/platform";
import { clsx } from "clsx";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { KpiStrip, MetricKpi } from "../analytics";
import { errorMessage, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { OverlaySheet } from "../drawer";
import { DateNav, PageShell, ViewSwitcher } from "../layout";
import { LazyVenueMap, type VenuePin } from "../map";
import { notify } from "@/components/platform/notify";
import { ErrorNote, RowsSkeleton } from "../ui";
import { FacilityDrawer } from "./facility-drawer";
import { HireQuotesPanel } from "./hire-quotes-view";
import { minor, percentOf, useIamCan } from "./kit";
import { useI18n, useT } from "@/components/i18n/i18n";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";
import { useAllOfLevel } from "@academorix/tenancy";
import { FillMeter } from "@/components/platform/fill-meter";
import { Mark } from "@/components/platform/mark";
import { useNow } from "@/hooks/use-now";

/*
 * /facilities — Facilities & resources (M11). Three views over the same spaces:
 *   Spaces       the tree (venue → pitch → half), hours, price, public booking; a row opens
 *                the facility drawer (hours, pricing, rules, blocks, sub-divisions)
 *   Day          who is on which space, hour by hour (sessions, holds, hires, blocks)
 *   Utilisation  used ÷ open time per space for a range, hire revenue
 *   Map          branches on console-ux's shared VenueMap; a pin filters the other views
 *   Quotes       hire, sponsorship and group-deal quotes: make, edit (replace) and send
 *                (V20; `facilities.manage` only, see hire-quotes-view.tsx)
 * The same resources are the schedule's lanes — a sub-division shows there too.
 */

type View = "spaces" | "day" | "utilisation" | "map" | "3d" | "quotes";
const DAY = 86_400_000;

export function FacilitiesView() {
  const t = useT();
  const allOf = useAllOfLevel();
  const view = useIamCan("facilities.view");
  const manage = useIamCan("facilities.manage");
  const [mode, setMode] = useState<View>("spaces");
  const [branch, setBranch] = useState<Id<"scope"> | "all">("all");
  const list = useFacilities(branch === "all" ? undefined : branch);
  const [open, setOpen] = useState<FacilityView | null>(null);
  const settings = useSetFacilitySettings();
  const navigate = useNavigate();
  // Hire settings (V19) live on their own sub-page, shown only while the academy's hire flag is on.
  const hireOn = useFlag("facilities.hireIncome") === true;

  const academyZone = useAcademyDefaults().timezone;
  const data = list.data;
  const tz = data?.branches[0]?.timeZone ?? academyZone;

  if (!view.can)
    return (
      <PageShell title={t("console.rest.facilities.title")} variant="list">
        <EmptyState
          title={t("console.rest.facilities.noAccess")}
          why={t("console.rest.facilities.noAccessHint")}
        />
      </PageShell>
    );

  return (
    <PageShell
      actions={
        <div className="flex items-center gap-3">
          {data?.can.manage ? (
            <ToolbarToggle
              isDisabled={settings.isPending}
              isSelected={data.settings.publicBookingEnabled}
              onChange={(on) =>
                void settings.mutateAsync({ publicBookingEnabled: on }).then(
                  () =>
                    notify.success(
                      on
                        ? t("console.rest.facilities.bookingOn")
                        : t("console.rest.facilities.bookingOff"),
                    ),
                  (e: unknown) =>
                    notify.danger(t("console.rest.facilities.saveFailed"), {
                      description: errorMessage(e),
                    }),
                )
              }
            >
              {t("console.rest.facilities.appBooking")}
            </ToolbarToggle>
          ) : null}
          {hireOn ? (
            <Button variant="secondary" onPress={() => void navigate("/academy/facilities/hire")}>
              {t("console.facilities.hire.open")}
            </Button>
          ) : null}
          <Button variant="primary" onPress={() => void navigate("/schedule/facility-bookings")}>
            {t("console.rest.facilities.bookings")}
          </Button>
        </div>
      }
      description={t("console.rest.facilities.description")}
      filterCount={branch === "all" ? 0 : 1}
      filters={
        <div className="grid gap-1.5">
          <span className="type-label text-muted">{t("console.rest.facilities.branch")}</span>
          {[
            {
              scopeId: "all" as const,
              name: allOf("branch", t("console.rest.facilities.allBranches")),
            },
            ...(data?.branches ?? []),
          ].map((b) => (
            <Button
              key={b.scopeId}
              size="sm"
              variant={branch === b.scopeId ? "primary" : "ghost"}
              onPress={() => setBranch(b.scopeId as Id<"scope"> | "all")}
            >
              {b.name}
            </Button>
          ))}
        </div>
      }
      title={t("console.rest.facilities.title")}
      variant="list"
    >
      <div className="mb-4">
        <ViewSwitcher
          ariaLabel={t("console.rest.facilities.viewLabel")}
          options={[
            { id: "spaces", label: t("console.rest.facilities.view.spaces") },
            { id: "day", label: t("console.rest.facilities.view.day") },
            { id: "utilisation", label: t("console.rest.facilities.view.utilisation") },
            { id: "map", label: t("console.rest.facilities.view.map") },
            { id: "3d", label: t("console.rest.facilities.view.3d") },
            ...(manage.can
              ? [{ id: "quotes" as const, label: t("console.rest.facilities.view.quotes") }]
              : []),
          ]}
          value={mode}
          onChange={setMode}
        />
      </div>
      {mode === "spaces" ? (
        <SpacesTable list={list} onOpen={setOpen} />
      ) : mode === "map" ? (
        <FacilitiesMap
          data={data}
          selected={branch === "all" ? null : branch}
          onSelect={(id) => {
            setBranch(id as Id<"scope">);
            setMode("spaces");
          }}
        />
      ) : mode === "3d" ? (
        // A 3D model of the spaces has no data today; the Venue lane builds the 3D venue.
        <EmptyState
          pictogram="venue"
          title={t("console.rest.facilities.view3d.title")}
          why={t("console.rest.facilities.view3d.why")}
        />
      ) : mode === "quotes" && manage.can ? (
        <HireQuotesPanel />
      ) : mode === "day" ? (
        <DayBoard branch={branch === "all" ? undefined : branch} timeZone={tz} />
      ) : (
        <Utilisation branch={branch === "all" ? undefined : branch} timeZone={tz} />
      )}
      <OverlaySheet
        ariaLabel={
          open
            ? t("console.rest.facilities.settingsOf", { name: open.label })
            : t("console.rest.facilities.facility")
        }
        isOpen={open !== null}
        size="lg"
        onOpenChange={(o) => !o && setOpen(null)}
      >
        {open ? (
          <FacilityDrawer
            key={`${open.resource.id}:${open.profile.version}`}
            canManage={!!data?.can.manage}
            facility={data?.facilities.find((x) => x.resource.id === open.resource.id) ?? open}
            onClose={() => setOpen(null)}
          />
        ) : null}
      </OverlaySheet>
    </PageShell>
  );
}

// --- spaces ---------------------------------------------------------------------------------------

function SpacesTable({
  list,
  onOpen,
}: {
  list: ReturnType<typeof useFacilities>;
  onOpen: (f: FacilityView) => void;
}) {
  const openedAt = useNow();
  const t = useT();
  const academyZone = useAcademyDefaults().timezone;
  const today = weekdayOf(
    localDateOf(new Date(openedAt).toISOString(), list.data?.branches[0]?.timeZone ?? academyZone),
  );
  const resource = useResource<FacilityView>({
    noun: "facility",
    plural: "facilities",
    module: "M11",
    list: { ...list, data: list.data?.facilities },
  });
  const columns: ResourceColumn<FacilityView>[] = [
    {
      id: "name",
      header: t("console.rest.facilities.col.space"),
      isPrimary: true,
      value: (f) => f.label,
      cell: (f) => (
        <span
          className="flex items-center gap-2"
          style={{ paddingInlineStart: `${f.depth * 1.25}rem` }}
        >
          {f.depth ? (
            <span aria-hidden className="text-muted">
              └
            </span>
          ) : null}
          <span className={clsx(f.depth === 0 && "font-semibold")}>{f.resource.name}</span>
          {f.depth === 0 ? <span className="type-small text-muted">{f.branchName}</span> : null}
        </span>
      ),
    },
    {
      id: "kind",
      header: t("console.rest.facilities.col.kind"),
      card: "subtitle",
      value: (f) => FACILITY_KIND_LABEL[f.resource.kind as FacilityKind],
    },
    {
      id: "capacity",
      header: t("console.rest.facilities.col.capacity"),
      align: "end",
      value: (f) => f.resource.capacity ?? "—",
    },
    {
      id: "hours",
      header: t("console.rest.facilities.col.today"),
      card: "field",
      value: (f) => describeDay(f.hours[today] ?? []),
      cell: (f) => <span className="type-data">{describeDay(f.hours[today] ?? [])}</span>,
    },
    {
      id: "price",
      header: t("console.rest.facilities.col.hire"),
      card: "field",
      value: (f) => (f.pricing ? f.pricing.hourlyMinor : null),
      cell: (f) =>
        f.pricing ? (
          <span className="type-data">
            {minor(f.pricing.hourlyMinor, f.pricing.currency)}
            {f.pricing.peakHourlyMinor !== null ? (
              <span className="text-muted">
                {" "}
                ·{" "}
                {t("console.rest.facilities.peak", {
                  price: minor(f.pricing.peakHourlyMinor, f.pricing.currency),
                })}
              </span>
            ) : null}
          </span>
        ) : (
          <span className="text-muted">{t("console.rest.facilities.notForHire")}</span>
        ),
    },
    {
      id: "public",
      header: t("console.rest.facilities.col.inApp"),
      value: (f) => (f.profile.publicBooking.enabled ? t("console.rest.facilities.bookable") : "—"),
    },
    {
      id: "blocks",
      header: t("console.rest.facilities.col.closures"),
      card: "status",
      value: (f) => f.blocks.length,
      cell: (f) =>
        f.blocks.length ? (
          <span className="type-small text-warning">
            {t("console.rest.facilities.planned", { n: f.blocks.length })}
          </span>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      id: "upcoming",
      header: t("console.rest.facilities.col.ahead"),
      align: "end",
      value: (f) => f.upcomingBookings,
    },
  ];
  return (
    <ResourceTable
      ariaLabel={t("console.rest.facilities.facilities")}
      columns={columns}
      csvFilename="facilities"
      empty={{
        title: t("console.rest.facilities.empty"),
        description: t("console.rest.facilities.emptyHint"),
        pictogram: "venue",
      }}
      getRowId={(f) => f.resource.id}
      pageSize={100}
      resource={resource}
      // Single-row only (ACA-1221): a facility only opens; there is nothing to do in bulk.
      rowActions={[{ id: "open", label: t("console.rest.facilities.open"), onAction: onOpen }]}
      searchPlaceholder={t("console.rest.facilities.search")}
      onView={onOpen}
    />
  );
}

// --- day board --------------------------------------------------------------------------------------

const FROM_H = 6;
const TO_H = 23;
const ITEM_TONE: Record<OccupancyItem["kind"], string> = {
  session: "bg-accent/15 border-accent text-foreground",
  hold: "bg-default/60 border-default-foreground/30 text-foreground",
  hire: "bg-success/15 border-success text-foreground",
  maintenance:
    "bg-warning/15 border-warning text-foreground [background-image:repeating-linear-gradient(135deg,transparent_0_6px,rgb(0_0_0/0.06)_6px_12px)]",
  blackout:
    "bg-danger/10 border-danger text-foreground [background-image:repeating-linear-gradient(135deg,transparent_0_6px,rgb(0_0_0/0.06)_6px_12px)]",
};

function DayBoard({ branch, timeZone }: { branch?: Id<"scope">; timeZone: string }) {
  const t = useT();
  const { formatLocale } = useI18n();
  const [date, setDate] = useState(() => localDateOf(new Date().toISOString(), timeZone));
  const day = useFacilityDay(date, branch);
  const shift = (d: number) =>
    setDate((x) => new Date(Date.parse(`${x}T12:00:00Z`) + d * DAY).toISOString().slice(0, 10));
  const pct = (iso: string) => {
    const [h, m] = utcToLocal(iso, day.data?.timeZone ?? timeZone)
      .slice(11)
      .split(":")
      .map(Number) as [number, number];
    const dayOf = localDateOf(iso, day.data?.timeZone ?? timeZone);
    const mins = dayOf < date ? FROM_H * 60 : dayOf > date ? TO_H * 60 : h * 60 + m;
    return (
      (Math.min(Math.max(mins, FROM_H * 60), TO_H * 60) - FROM_H * 60) / ((TO_H - FROM_H) * 60)
    );
  };
  const hoursRow = Array.from({ length: TO_H - FROM_H }, (_, i) => FROM_H + i);
  const label = new Intl.DateTimeFormat(formatLocale, {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(`${date}T12:00:00Z`));

  return (
    <Card className="gap-0 p-0">
      <div className="flex items-center justify-between gap-3 border-b border-separator px-4 py-3">
        <DateNav
          label={label}
          onNext={() => shift(1)}
          onPrev={() => shift(-1)}
          onToday={() => setDate(localDateOf(new Date().toISOString(), timeZone))}
        />
        <div className="type-small flex flex-wrap gap-3 text-muted" aria-hidden>
          {(["session", "hold", "hire", "maintenance", "blackout"] as const).map((k) => (
            <span key={k} className="flex items-center gap-1.5">
              <Mark className={clsx("inline-block size-3 border", ITEM_TONE[k])} />
              {t(`console.rest.facilities.item.${k}`)}
            </span>
          ))}
        </div>
      </div>
      {day.isPending ? (
        <RowsSkeleton />
      ) : day.isError ? (
        <ErrorNote error={day.error} onRetry={() => void day.refetch()} />
      ) : (
        <div className="overflow-x-auto">
          <div className="min-w-[860px]">
            <div className="grid grid-cols-[14rem_1fr] border-b border-separator">
              <span />
              <div className="relative h-6">
                {hoursRow.map((h, i) => (
                  <span
                    key={h}
                    className="type-small absolute top-1 -translate-x-1/2 text-muted tabular-nums rtl:translate-x-1/2"
                    style={{ insetInlineStart: `${(i / (TO_H - FROM_H)) * 100}%` }}
                  >
                    {String(h).padStart(2, "0")}
                  </span>
                ))}
              </div>
            </div>
            <ul aria-label={t("console.rest.facilities.occupancy", { date: label })}>
              {day.data!.rows.map((row) => (
                <li
                  key={row.facility.resourceId}
                  className="grid grid-cols-[14rem_1fr] border-b border-separator last:border-b-0"
                >
                  <span
                    className={clsx(
                      "type-small truncate px-3 py-2",
                      row.facility.depth === 0 && "font-semibold",
                    )}
                    style={{ paddingInlineStart: `${0.75 + row.facility.depth}rem` }}
                  >
                    {row.facility.label.split(" · ").pop()}
                  </span>
                  <div className="relative h-10 bg-surface-secondary/60">
                    {row.open.map((o) => (
                      <span
                        key={o.start}
                        aria-hidden
                        className="absolute inset-y-0 bg-surface"
                        style={{
                          insetInlineStart: `${pct(o.start) * 100}%`,
                          width: `${(pct(o.end) - pct(o.start)) * 100}%`,
                        }}
                      />
                    ))}
                    {row.items.map((it) => {
                      const inherited = it.resourceId !== row.facility.resourceId;
                      return (
                        <span
                          key={`${it.id}:${row.facility.resourceId}`}
                          className={clsx(
                            "absolute inset-y-1 truncate rounded-control border-s-[3px] px-1.5 text-[11px] leading-8",
                            ITEM_TONE[it.kind],
                            inherited && "opacity-50",
                          )}
                          style={{
                            insetInlineStart: `${pct(it.start) * 100}%`,
                            width: `max(4px, ${(pct(it.end) - pct(it.start)) * 100}%)`,
                          }}
                          title={`${it.title} · ${utcToLocal(it.start, timeZone).slice(11)}–${utcToLocal(it.end, timeZone).slice(11)}${inherited ? ` ${t("console.rest.facilities.linkedSpace")}` : ""}`}
                        >
                          {it.title}
                        </span>
                      );
                    })}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Card>
  );
}

// --- utilisation -----------------------------------------------------------------------------------

type RangeId = "last30" | "last7" | "next7" | "next30";
/** Day offsets from today (inclusive). Future ranges show booked-ahead load and hire revenue. */
const RANGES: readonly { id: RangeId; from: number; to: number }[] = [
  { id: "last30", from: -29, to: 0 },
  { id: "last7", from: -6, to: 0 },
  { id: "next7", from: 0, to: 6 },
  { id: "next30", from: 0, to: 29 },
];

function Utilisation({ branch, timeZone }: { branch?: Id<"scope">; timeZone: string }) {
  const openedAt = useNow();
  const t = useT();
  const [preset, setPreset] = useState<RangeId>("last30");
  const range = useMemo(() => {
    const today = localDateOf(new Date(openedAt).toISOString(), timeZone);
    const shift = (d: number) =>
      new Date(Date.parse(`${today}T12:00:00Z`) + d * DAY).toISOString().slice(0, 10);
    const p = RANGES.find((r) => r.id === preset)!;
    return { from: shift(p.from), to: shift(p.to) };
  }, [openedAt, preset, timeZone]);
  const u = useFacilityUtilisation({ ...range, ...(branch ? { branchScopeId: branch } : {}) });
  const rows = useMemo(
    () =>
      [...(u.data?.rows ?? [])]
        .filter((r) => r.availableMinutes > 0)
        .sort((a, b) => b.utilisation - a.utilisation),
    [u.data],
  );
  return (
    <div className="grid gap-4">
      <div className="flex gap-2" role="group" aria-label={t("console.rest.facilities.range")}>
        {RANGES.map((r) => (
          <Button
            key={r.id}
            aria-pressed={preset === r.id}
            size="sm"
            variant={preset === r.id ? "primary" : "secondary"}
            onPress={() => setPreset(r.id)}
          >
            {t(`console.rest.facilities.ranges.${r.id}`)}
          </Button>
        ))}
      </div>
      {u.isPending ? (
        <RowsSkeleton />
      ) : u.isError ? (
        <ErrorNote error={u.error} onRetry={() => void u.refetch()} />
      ) : (
        <>
          <KpiStrip label={t("console.rest.facilities.utilisationFigures")}>
            <MetricKpi
              kind="percent"
              label={t("console.rest.facilities.view.utilisation")}
              value={u.data!.totals.utilisation}
              detail={t("console.rest.facilities.used", {
                time: formatMinutes(u.data!.totals.usedMinutes),
              })}
            />
            <MetricKpi
              display={formatMinutes(u.data!.totals.availableMinutes)}
              label={t("console.rest.facilities.openTime")}
              value={u.data!.totals.availableMinutes}
              detail={t("console.rest.facilities.afterClosures")}
            />
            <MetricKpi
              label={t("console.rest.facilities.col.hires")}
              value={u.data!.totals.hireCount}
            />
            {u.data!.revenue.length === 1 ? (
              <MetricKpi
                currency={u.data!.revenue[0]!.currency}
                kind="money"
                label={t("console.rest.facilities.hireRevenue")}
                value={u.data!.revenue[0]!.amountMinor}
              />
            ) : (
              <MetricKpi
                display={
                  u.data!.revenue.length
                    ? u.data!.revenue.map((r) => minor(r.amountMinor, r.currency)).join(" + ")
                    : undefined
                }
                label={t("console.rest.facilities.hireRevenue")}
                value={null}
              />
            )}
          </KpiStrip>
          <SummaryTable
            caption={t("console.rest.facilities.caption", { from: range.from, to: range.to })}
            columns={[
              {
                id: "space",
                header: t("console.rest.facilities.col.space"),
                cell: (r) => (
                  <>
                    <span className="block">{r.name}</span>
                    <span className="type-small text-muted">{r.branchName}</span>
                  </>
                ),
              },
              {
                id: "used",
                header: t("console.rest.facilities.col.used"),
                cell: (r) => (
                  <div className="flex items-center gap-2">
                    <FillMeter
                      className="w-24"
                      label={t("console.rest.facilities.usedLabel", { space: r.name })}
                      max={1}
                      value={r.utilisation}
                      valueText={percentOf(r.utilisation)}
                    />
                    <span className="type-data tabular-nums">{percentOf(r.utilisation)}</span>
                  </div>
                ),
              },
              {
                id: "sessions",
                header: t("console.rest.facilities.col.sessions"),
                align: "end",
                cell: (r) => formatMinutes(r.sessionMinutes),
              },
              {
                id: "holds",
                header: t("console.rest.facilities.col.holds"),
                align: "end",
                cell: (r) => formatMinutes(r.holdMinutes),
              },
              {
                id: "hires",
                header: t("console.rest.facilities.col.hires"),
                align: "end",
                cell: (r) => formatMinutes(r.hireMinutes),
              },
              {
                id: "peak",
                header: t("console.rest.facilities.col.peak"),
                align: "end",
                cell: (r) => (r.peakUtilisation === null ? "—" : percentOf(r.peakUtilisation)),
              },
              {
                id: "revenue",
                header: t("console.rest.facilities.col.revenue"),
                align: "end",
                cell: (r) =>
                  r.hireRevenueMinor && r.currency ? minor(r.hireRevenueMinor, r.currency) : "—",
              },
            ]}
            getRowId={(r) => r.resourceId}
            minWidth={760}
            rows={rows}
          />
        </>
      )}
    </div>
  );
}

// --- map (the shared VenueMap from components/dashboard/map) ----------------------------------------

function FacilitiesMap({
  data,
  selected,
  onSelect,
}: {
  data: ReturnType<typeof useFacilities>["data"];
  selected: string | null;
  onSelect: (branchScopeId: string) => void;
}) {
  const t = useT();
  const pins: VenuePin[] = (data?.branches ?? []).flatMap((b) => {
    if (!b.location) return [];
    const spaces = data!.facilities.filter((f) => f.resource.branchScopeId === b.scopeId);
    const ahead = spaces.reduce((n, f) => n + f.upcomingBookings, 0);
    return [
      {
        id: b.scopeId,
        name: b.name,
        location: b.location,
        kind: "branch" as const,
        count: ahead,
        detail: `${t("console.rest.facilities.spaces", { count: spaces.length })} · ${t("console.rest.facilities.bookingsAhead", { count: ahead })}`,
      },
    ];
  });
  if (!data) return <RowsSkeleton />;
  if (!pins.length)
    return (
      <EmptyState
        title={t("console.rest.facilities.noLocations")}
        why={t("console.rest.facilities.noLocationsHint")}
      />
    );
  return (
    <Card className="h-[28rem] overflow-hidden p-0">
      <LazyVenueMap
        ariaLabel={t("console.rest.facilities.mapLabel")}
        className="h-full"
        pins={pins}
        selectedId={selected}
        onSelect={onSelect}
      />
    </Card>
  );
}
