import type { FacilityView, OccupancyItem } from "@academorix/api";
import {
  useFacilities,
  useFacilityDay,
  useFacilityUtilisation,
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
import { Button, Card, Switch } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { KpiStrip, MetricKpi } from "../analytics";
import { errorMessage, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { OverlaySheet } from "../drawer";
import { DateNav, PageShell, ViewSwitcher } from "../layout";
import { LazyVenueMap, type VenuePin } from "../map";
import { notify } from "@/components/platform/notify";
import { EmptyNote, ErrorNote, RowsSkeleton } from "../ui";
import { FacilityDrawer } from "./facility-drawer";
import { minor, percentOf, useIamCan } from "./kit";

/*
 * /facilities — Facilities & resources (M11). Three views over the same spaces:
 *   Spaces       the tree (venue → pitch → half), hours, price, public booking; a row opens
 *                the facility drawer (hours, pricing, rules, blocks, sub-divisions)
 *   Day          who is on which space, hour by hour (sessions, holds, hires, blocks)
 *   Utilisation  used ÷ open time per space for a range, hire revenue
 *   Map          branches on console-ux's shared VenueMap; a pin filters the other views
 * The same resources are the schedule's lanes — a sub-division shows there too.
 */

type View = "spaces" | "day" | "utilisation" | "map";
const DAY = 86_400_000;

export function FacilitiesView() {
  const view = useIamCan("facilities.view");
  const [mode, setMode] = useState<View>("spaces");
  const [branch, setBranch] = useState<Id<"scope"> | "all">("all");
  const list = useFacilities(branch === "all" ? undefined : branch);
  const [open, setOpen] = useState<FacilityView | null>(null);
  const settings = useSetFacilitySettings();
  const navigate = useNavigate();

  const data = list.data;
  const tz = data?.branches[0]?.timeZone ?? "Asia/Dubai";

  if (!view.can)
    return (
      <PageShell title="Facilities & resources" variant="list">
        <EmptyNote title="No access">Your role can't see facilities.</EmptyNote>
      </PageShell>
    );

  return (
    <PageShell
      actions={
        <div className="flex items-center gap-3">
          {data?.can.manage ? (
            <Switch
              isDisabled={settings.isPending}
              isSelected={data.settings.publicBookingEnabled}
              onChange={(on) =>
                void settings.mutateAsync({ publicBookingEnabled: on }).then(
                  () =>
                    notify.success(
                      on ? "Families can book in the app" : "App booking switched off",
                    ),
                  (e: unknown) => notify.danger("Couldn't save", { description: errorMessage(e) }),
                )
              }
            >
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Switch.Content className="text-sm">App booking</Switch.Content>
            </Switch>
          ) : null}
          <Button variant="primary" onPress={() => void navigate("/schedule/bookings")}>
            Bookings
          </Button>
        </div>
      }
      description="Courts, pitches, pools, lanes and halls — hours, pricing, closures and how busy they are."
      filterCount={branch === "all" ? 0 : 1}
      filters={
        <div className="grid gap-1.5">
          <span className="type-label text-muted">Branch</span>
          {[{ scopeId: "all" as const, name: "All branches" }, ...(data?.branches ?? [])].map(
            (b) => (
              <Button
                key={b.scopeId}
                size="sm"
                variant={branch === b.scopeId ? "primary" : "ghost"}
                onPress={() => setBranch(b.scopeId as Id<"scope"> | "all")}
              >
                {b.name}
              </Button>
            ),
          )}
        </div>
      }
      title="Facilities & resources"
      variant="list"
    >
      <div className="mb-4">
        <ViewSwitcher
          ariaLabel="Facilities view"
          options={[
            { id: "spaces", label: "Spaces" },
            { id: "day", label: "Day" },
            { id: "utilisation", label: "Utilisation" },
            { id: "map", label: "Map" },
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
      ) : mode === "day" ? (
        <DayBoard branch={branch === "all" ? undefined : branch} timeZone={tz} />
      ) : (
        <Utilisation branch={branch === "all" ? undefined : branch} timeZone={tz} />
      )}
      <OverlaySheet
        ariaLabel={open ? `${open.label} settings` : "Facility"}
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
  const today = weekdayOf(
    localDateOf(new Date().toISOString(), list.data?.branches[0]?.timeZone ?? "Asia/Dubai"),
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
      header: "Space",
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
      header: "Kind",
      card: "subtitle",
      value: (f) => FACILITY_KIND_LABEL[f.resource.kind as FacilityKind],
    },
    { id: "capacity", header: "Capacity", align: "end", value: (f) => f.resource.capacity ?? "—" },
    {
      id: "hours",
      header: "Today",
      card: "field",
      value: (f) => describeDay(f.hours[today] ?? []),
      cell: (f) => <span className="type-data">{describeDay(f.hours[today] ?? [])}</span>,
    },
    {
      id: "price",
      header: "Hire / hour",
      card: "field",
      value: (f) => (f.pricing ? f.pricing.hourlyMinor : null),
      cell: (f) =>
        f.pricing ? (
          <span className="type-data">
            {minor(f.pricing.hourlyMinor, f.pricing.currency)}
            {f.pricing.peakHourlyMinor !== null ? (
              <span className="text-muted">
                {" "}
                · peak {minor(f.pricing.peakHourlyMinor, f.pricing.currency)}
              </span>
            ) : null}
          </span>
        ) : (
          <span className="text-muted">Not for hire</span>
        ),
    },
    {
      id: "public",
      header: "In the app",
      value: (f) => (f.profile.publicBooking.enabled ? "Bookable" : "—"),
    },
    {
      id: "blocks",
      header: "Closures",
      card: "status",
      value: (f) => f.blocks.length,
      cell: (f) =>
        f.blocks.length ? (
          <span className="type-small text-warning">{f.blocks.length} planned</span>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    { id: "upcoming", header: "Bookings ahead", align: "end", value: (f) => f.upcomingBookings },
  ];
  return (
    <ResourceTable
      ariaLabel="Facilities"
      columns={columns}
      csvFilename="facilities"
      empty={{
        title: "No facilities",
        description: "Branches get their venue when they're created.",
        pictogram: "venue",
      }}
      getRowId={(f) => f.resource.id}
      pageSize={100}
      resource={resource}
      rowActions={[{ id: "open", label: "Open", onAction: onOpen }]}
      searchPlaceholder="Pitch, court, lane…"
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
  const label = new Intl.DateTimeFormat("en-GB", {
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
              <span className={clsx("inline-block size-3 rounded-sm border", ITEM_TONE[k])} />
              {k[0]!.toUpperCase() + k.slice(1)}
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
            <ul aria-label={`Facility occupancy, ${label}`}>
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
                            "absolute inset-y-1 truncate rounded-sm border-s-[3px] px-1.5 text-[11px] leading-8",
                            ITEM_TONE[it.kind],
                            inherited && "opacity-50",
                          )}
                          style={{
                            insetInlineStart: `${pct(it.start) * 100}%`,
                            width: `max(4px, ${(pct(it.end) - pct(it.start)) * 100}%)`,
                          }}
                          title={`${it.title} · ${utcToLocal(it.start, timeZone).slice(11)}–${utcToLocal(it.end, timeZone).slice(11)}${inherited ? " (on a linked space)" : ""}`}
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
const RANGES: readonly { id: RangeId; label: string; from: number; to: number }[] = [
  { id: "last30", label: "Last 30 days", from: -29, to: 0 },
  { id: "last7", label: "Last 7 days", from: -6, to: 0 },
  { id: "next7", label: "Next 7 days", from: 0, to: 6 },
  { id: "next30", label: "Next 30 days", from: 0, to: 29 },
];

function Utilisation({ branch, timeZone }: { branch?: Id<"scope">; timeZone: string }) {
  const [preset, setPreset] = useState<RangeId>("last30");
  const range = useMemo(() => {
    const today = localDateOf(new Date().toISOString(), timeZone);
    const shift = (d: number) =>
      new Date(Date.parse(`${today}T12:00:00Z`) + d * DAY).toISOString().slice(0, 10);
    const p = RANGES.find((r) => r.id === preset)!;
    return { from: shift(p.from), to: shift(p.to) };
  }, [preset, timeZone]);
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
      <div className="flex gap-2" role="group" aria-label="Range">
        {RANGES.map((r) => (
          <Button
            key={r.id}
            aria-pressed={preset === r.id}
            size="sm"
            variant={preset === r.id ? "primary" : "secondary"}
            onPress={() => setPreset(r.id)}
          >
            {r.label}
          </Button>
        ))}
      </div>
      {u.isPending ? (
        <RowsSkeleton />
      ) : u.isError ? (
        <ErrorNote error={u.error} onRetry={() => void u.refetch()} />
      ) : (
        <>
          <KpiStrip label="Utilisation figures">
            <MetricKpi
              kind="percent"
              label="Utilisation"
              value={u.data!.totals.utilisation}
              detail={`${formatMinutes(u.data!.totals.usedMinutes)} used`}
            />
            <MetricKpi
              display={formatMinutes(u.data!.totals.availableMinutes)}
              label="Open time"
              value={u.data!.totals.availableMinutes}
              detail="after closures"
            />
            <MetricKpi label="Hires" value={u.data!.totals.hireCount} />
            {u.data!.revenue.length === 1 ? (
              <MetricKpi
                currency={u.data!.revenue[0]!.currency}
                kind="money"
                label="Hire revenue (before VAT)"
                value={u.data!.revenue[0]!.amountMinor}
              />
            ) : (
              <MetricKpi
                display={
                  u.data!.revenue.length
                    ? u.data!.revenue.map((r) => minor(r.amountMinor, r.currency)).join(" + ")
                    : undefined
                }
                label="Hire revenue (before VAT)"
                value={null}
              />
            )}
          </KpiStrip>
          <Card className="gap-0 p-0">
            <table className="w-full text-sm">
              <caption className="sr-only">
                Utilisation per space, {range.from} to {range.to}
              </caption>
              <thead className="type-label text-muted">
                <tr className="border-b border-separator text-start">
                  <th className="px-4 py-2 text-start font-medium" scope="col">
                    Space
                  </th>
                  <th className="px-4 py-2 text-start font-medium" scope="col">
                    Used
                  </th>
                  <th className="hidden px-4 py-2 text-end font-medium md:table-cell" scope="col">
                    Sessions
                  </th>
                  <th className="hidden px-4 py-2 text-end font-medium md:table-cell" scope="col">
                    Holds
                  </th>
                  <th className="hidden px-4 py-2 text-end font-medium md:table-cell" scope="col">
                    Hires
                  </th>
                  <th className="hidden px-4 py-2 text-end font-medium md:table-cell" scope="col">
                    Peak
                  </th>
                  <th className="px-4 py-2 text-end font-medium" scope="col">
                    Revenue
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.resourceId} className="border-b border-separator last:border-b-0">
                    <th className="px-4 py-2 text-start font-normal" scope="row">
                      <span className="block">{r.name}</span>
                      <span className="type-small text-muted">{r.branchName}</span>
                    </th>
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-2">
                        <div
                          aria-hidden
                          className="h-2 w-24 overflow-hidden rounded-full bg-surface-secondary"
                        >
                          <div
                            className="h-full rounded-full bg-accent"
                            style={{ width: `${Math.min(100, r.utilisation * 100)}%` }}
                          />
                        </div>
                        <span className="type-data tabular-nums">{percentOf(r.utilisation)}</span>
                      </div>
                    </td>
                    <td className="hidden px-4 py-2 text-end tabular-nums md:table-cell">
                      {formatMinutes(r.sessionMinutes)}
                    </td>
                    <td className="hidden px-4 py-2 text-end tabular-nums md:table-cell">
                      {formatMinutes(r.holdMinutes)}
                    </td>
                    <td className="hidden px-4 py-2 text-end tabular-nums md:table-cell">
                      {formatMinutes(r.hireMinutes)}
                    </td>
                    <td className="hidden px-4 py-2 text-end tabular-nums md:table-cell">
                      {r.peakUtilisation === null ? "—" : percentOf(r.peakUtilisation)}
                    </td>
                    <td className="px-4 py-2 text-end tabular-nums">
                      {r.hireRevenueMinor && r.currency
                        ? minor(r.hireRevenueMinor, r.currency)
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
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
        detail: `${spaces.length} spaces · ${ahead} booking${ahead === 1 ? "" : "s"} ahead`,
      },
    ];
  });
  if (!data) return <RowsSkeleton />;
  if (!pins.length)
    return <EmptyNote title="No locations">Add a branch address to see it on the map.</EmptyNote>;
  return (
    <Card className="h-[28rem] overflow-hidden p-0">
      <LazyVenueMap
        ariaLabel="Branches and their facilities"
        className="h-full"
        pins={pins}
        selectedId={selected}
        onSelect={onSelect}
      />
    </Card>
  );
}
