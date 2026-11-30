import type {
  InspectorRoute,
  OversightSession,
  RouteLeg,
  RouteStop,
  RouteStopLock,
} from "@academorix/oversight-api";
import { useInspectionRoute, useSendRouteToPhone } from "@academorix/oversight-api/react";
import {
  ArrowRightArrowLeft,
  Car,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Clock,
  Layers,
  ListCheck,
  Lock,
  LockOpen,
  MapPin as PlaceIcon,
  Pause,
  Pencil,
  Play,
  Smartphone,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Segment } from "@heroui-pro/react/segment";
import { Button } from "@heroui/react";
import { useMemo } from "react";
import { useSearchParams } from "react-router";

import { EntityLink } from "@/components/entity-link/entity-link";
import { InspectionsTabs } from "@/components/inspections-tabs/inspections-tabs";
import { PersonAvatar, QueryState, useFindingsText, VisitChip } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { EmptyState } from "@/components/kit-console/empty-state";
import { ALL, Filters, type ResourceFilter } from "@/components/kit-console/filters";
import { IconButton } from "@/components/kit-console/icon-button";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import { LazyOversightMap, type MapPin } from "@/components/map";
import { useOffices } from "@/components/map-filters/map-filters";
import { ActionLink } from "@/components/pressable/pressable";
import { useDrawers } from "@/functions/drawer.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { notify } from "@/components/notify/notify";

/*
 * An inspector's day on the map (design canvas, board CcInspectionRoute): each inspector's
 * visits of a day in order, with the travel between them, beside the same stops on the map.
 * A stop is an academy's branch, never a home. Travel times, the order and who may send a route
 * to a phone are the server's; the day, the office and the inspector are in the address.
 */

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function shiftDay(day: string, by: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

function useDuration() {
  const { t } = useI18n();
  const { n } = useFmt();
  return (minutes: number) => {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours === 0) return t("oversight.route.duration.min", { minutes: n(rest) });
    if (rest === 0) return t("oversight.route.duration.hoursOnly", { hours: n(hours) });
    return t("oversight.route.duration.hours", { hours: n(hours), minutes: n(rest) });
  };
}

function Leg({ leg, first }: { leg: RouteLeg; first: boolean }) {
  const { t } = useI18n();
  const names = useNames();
  const duration = useDuration()(leg.minutes);
  const office = leg.officeId ? names.office(leg.officeId) : "";
  const line =
    leg.via === "office" && office
      ? first && leg.from
        ? t("oversight.route.leg.start", { office, from: leg.from, duration })
        : leg.to
          ? t("oversight.route.leg.office", { office, to: leg.to, duration })
          : t("oversight.route.leg.officePlain", { office, duration })
      : leg.from && leg.to
        ? t("oversight.route.leg.direct", { from: leg.from, to: leg.to, duration })
        : t("oversight.route.leg.directPlain", { duration });
  return (
    <li className="flex items-center gap-2 py-2 ps-9 text-xs text-muted">
      <Car aria-hidden className="size-3.5 shrink-0" />
      <span>{line}</span>
    </li>
  );
}

/** One word and one glyph per state of a stop; the sentence under it says what the inspector may do. */
const LOCK_VIEW: Record<
  RouteStopLock["state"],
  { icon: typeof Lock; tone: "default" | "success" | "warning" | "accent" }
> = {
  not_today: { icon: Clock, tone: "default" },
  locked: { icon: Lock, tone: "warning" },
  ready: { icon: LockOpen, tone: "success" },
  started: { icon: Play, tone: "accent" },
  paused: { icon: Pause, tone: "warning" },
  closed: { icon: CircleCheck, tone: "default" },
  reassigned: { icon: ArrowRightArrowLeft, tone: "warning" },
};

/**
 * Where a planned stop stands for its inspector, in words: not today, locked until the place is confirmed, ready,
 * started, paused, closed, or taken from them; and, after the close, amended. The state is the server's reading
 * (`RouteStop.lock`); the screen only says it, and what the inspector may do in that state.
 */
function LockLine({ stop }: { stop: RouteStop }) {
  const { t } = useI18n();
  const { n, date, time } = useFmt();
  const lock = stop.lock;
  if (!lock) return null;
  const view = LOCK_VIEW[lock.state];
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusChip
          icon={view.icon}
          label={t(`oversight.route.lock.${lock.state}.chip`)}
          tone={view.tone}
        />
        {lock.amended ? (
          <StatusChip
            icon={Pencil}
            label={t("oversight.route.lock.amended.chip", { count: n(lock.amended.count) })}
            tone="default"
          />
        ) : null}
      </div>
      <p className="text-xs text-muted">
        {t(`oversight.route.lock.${lock.state}.body`, {
          time: stop.reassignedAt ? time(stop.reassignedAt) : "",
          day: date(stop.inspection.date),
        })}
      </p>
      {lock.amended ? (
        <p className="text-xs text-muted">
          {t("oversight.route.lock.amended.body", {
            count: lock.amended.count,
            date: date(lock.amended.lastAt.slice(0, 10)),
            time: time(lock.amended.lastAt),
          })}
        </p>
      ) : null}
    </div>
  );
}

function Stop({ stop }: { stop: RouteStop }) {
  const { t, td, text } = useI18n();
  const { n, date } = useFmt();
  const names = useNames();
  const findings = useFindingsText();
  const visit = stop.inspection;
  const academy = text(visit.academy.name);
  const area = names.area(visit.branch.areaId);
  const when =
    stop.startedAt && stop.endedAt
      ? t("oversight.route.stop.times", { from: stop.startedAt, to: stop.endedAt })
      : stop.startedAt
        ? t("oversight.route.stop.since", { time: stop.startedAt })
        : visit.time;
  return (
    <li className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-2 py-2.5">
      <span
        aria-label={t("oversight.route.stop.order", { order: n(stop.order) })}
        className="grid size-7 place-items-center rounded-control bg-surface-secondary text-xs font-bold"
        role="img"
      >
        {n(stop.order)}
      </span>
      <div className="min-w-0 space-y-1.5 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <EntityLink className="font-semibold" entity={{ kind: "inspection", id: visit.id }}>
            {academy}
          </EntityLink>
          <VisitChip status={visit.status} />
        </div>
        <p className="text-xs text-muted">
          {[
            when,
            [text(visit.branch.name), area].filter(Boolean).join(", "),
            t("oversight.route.stop.records", {
              fromRecords: n(stop.checklist.fromRecords),
              items: n(stop.checklist.items),
            }),
          ].join(" · ")}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusChip
            icon={ListCheck}
            label={td(`oversight.visit.kind.${visit.visitKind ?? visit.kind}`, visit.kind)}
            tone="default"
          />
          {visit.packVersion !== undefined ? (
            <StatusChip
              icon={Layers}
              label={t("oversight.route.stop.pack", { version: n(visit.packVersion) })}
              tone="default"
            />
          ) : null}
          {visit.status === "done" ? (
            <span className="text-xs text-muted">{findings(visit.findings)}</span>
          ) : null}
          {stop.placeApproximate ? (
            <StatusChip
              icon={PlaceIcon}
              label={t("oversight.route.stop.approximate.chip")}
              tone="warning"
            />
          ) : null}
          {stop.moved ? (
            <StatusChip
              icon={TriangleExclamation}
              label={t("oversight.route.stop.moved.chip")}
              tone="default"
            />
          ) : null}
        </div>
        {stop.placeApproximate ? (
          <p className="text-xs text-muted">
            {t("oversight.route.stop.approximate.body", { area })}
          </p>
        ) : null}
        {stop.moved ? (
          <p className="text-xs text-muted">
            {t("oversight.route.stop.moved.body", {
              from: stop.moved.from,
              date: date(stop.moved.agreedOn),
            })}
          </p>
        ) : null}
        {!visit.noticeToAcademy && visit.status !== "done" ? (
          <p className="text-xs text-muted">{t("oversight.route.stop.unannounced")}</p>
        ) : null}
        <LockLine stop={stop} />
        {stop.canOpenChecklist ? (
          <ActionLink
            href={`/inspections/${encodeURIComponent(visit.id)}/checklist`}
            label={t("oversight.route.openChecklistFor", { academy })}
          >
            {visit.status === "on_site"
              ? t("oversight.route.openLive")
              : t("oversight.route.openChecklist")}
          </ActionLink>
        ) : null}
      </div>
    </li>
  );
}

function Route({ route, day }: { route: InspectorRoute; day: string }) {
  const { t, text } = useI18n();
  const { list, time } = useFmt();
  const names = useNames();
  const send = useSendRouteToPhone();
  const name = text(route.inspector.name);
  return (
    <section className="rounded-surface bg-surface p-4 shadow-surface">
      <header className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <PersonAvatar person={route.inspector} />
          <div className="min-w-0">
            <h2 className="font-semibold">{name}</h2>
            <p className="text-xs text-muted">
              {t("oversight.route.inspectorLine", {
                offices: list(route.officeIds.map((id) => names.office(id))),
                count: route.stops.length,
              })}
            </p>
          </div>
        </div>
        {route.canSendToPhone ? (
          <Button
            aria-label={t("oversight.route.sendFor", { name })}
            isPending={send.isPending}
            size="sm"
            variant="secondary"
            onPress={() =>
              send.mutate(
                { date: day, inspectorId: route.inspector.id },
                {
                  onSuccess: () => notify.success(t("oversight.route.sendDone", { name })),
                  onError: () => notify.error(t("oversight.route.sendFailed")),
                },
              )
            }
          >
            <Smartphone aria-hidden className="size-4" />
            {t("oversight.route.send")}
          </Button>
        ) : null}
      </header>
      <ol className="divide-y divide-separator">
        {route.stops.flatMap((stop) => [
          ...(stop.legBefore
            ? [
                <Leg
                  key={`leg-${stop.inspection.id}`}
                  first={stop.order === 1}
                  leg={stop.legBefore}
                />,
              ]
            : []),
          <Stop key={stop.inspection.id} stop={stop} />,
        ])}
      </ol>
      {route.sentToPhoneAt ? (
        <p className="mt-2 text-xs text-muted" role="status">
          {t("oversight.route.sent", { time: time(route.sentToPhoneAt) })}
        </p>
      ) : null}
    </section>
  );
}

export function InspectionRouteScreen({ session }: { session: OversightSession }) {
  const { t, td, text } = useI18n();
  const { longDate, n } = useFmt();
  const [params, setParams] = useSearchParams();
  const drawers = useDrawers();
  const offices = useOffices(session);
  const today = session.now.slice(0, 10);
  const asked = params.get("date") ?? "";
  const day = DAY.test(asked) ? asked : today;
  const scope = params.get("scope") ?? undefined;
  const inspectorId = params.get("inspector") ?? undefined;

  const set = (changes: Record<string, string | null>) =>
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

  const view = useInspectionRoute({
    date: day,
    ...(scope ? { scope } : {}),
    ...(inspectorId ? { inspectorId } : {}),
  });

  const routes = view.data?.routes;
  const pins = useMemo<MapPin[]>(
    () =>
      (routes ?? []).flatMap((route) =>
        route.stops.map((stop) => ({
          id: stop.inspection.id,
          at: stop.inspection.branch.at,
          kind: "inspection" as const,
          rank: stop.order,
          label: t("oversight.route.map.stop", {
            order: n(stop.order),
            academy: text(stop.inspection.academy.name),
            time: stop.inspection.time,
            status: td(`oversight.visit.status.${stop.inspection.status}`, stop.inspection.status),
          }),
        })),
      ),
    [routes, t, td, text, n],
  );

  const inspectors = (routes ?? []).map((r) => r.inspector);
  const filters: ResourceFilter[] = [
    {
      id: "inspector",
      label: t("oversight.drawer.inspection.inspector"),
      allLabel: t("oversight.inspections.allInspectors"),
      options: [
        ...inspectors.map((i) => ({ id: i.id, label: text(i.name) })),
        // The address may name an inspector with no visit that day.
        ...(inspectorId && !inspectors.some((i) => i.id === inspectorId)
          ? [{ id: inspectorId, label: inspectorId }]
          : []),
      ],
      value: inspectorId ?? ALL,
      onChange: (value) => set({ inspector: value === ALL ? null : value }),
    },
  ];

  return (
    <PageShell variant="list">
      <PageHeader
        description={t("oversight.route.subtitle", {
          date: longDate(day),
          count: view.data?.visits ?? 0,
        })}
        title={day === today ? t("oversight.route.title.today") : t("oversight.route.title.day")}
      />
      <InspectionsTabs current="routes" session={session} />

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex items-center gap-1">
          <IconButton
            label={t("oversight.route.prevDay")}
            variant="secondary"
            onPress={() => set({ date: shiftDay(day, -1) })}
          >
            <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
          </IconButton>
          <IconButton
            label={t("oversight.route.nextDay")}
            variant="secondary"
            onPress={() => set({ date: shiftDay(day, 1) })}
          >
            <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
          </IconButton>
          {day !== today ? (
            <Button size="sm" variant="ghost" onPress={() => set({ date: null })}>
              {t("oversight.inspections.today")}
            </Button>
          ) : null}
        </div>
        {offices.length > 1 ? (
          <Segment
            aria-label={t("oversight.route.scope.label")}
            selectedKey={scope ?? ALL}
            size="sm"
            onSelectionChange={(key) => set({ scope: key === ALL ? null : String(key) })}
          >
            <Segment.Item id={ALL}>{t("oversight.route.scope.all")}</Segment.Item>
            {offices.map((o) => (
              <Segment.Item key={o.id} id={o.id}>
                {text(o.name)}
              </Segment.Item>
            ))}
          </Segment>
        ) : null}
        <Filters filters={filters} onClearAll={() => set({ inspector: null })} />
      </div>

      <QueryState query={view} rows={8}>
        {(data) =>
          data.routes.length === 0 ? (
            <EmptyState
              title={t("oversight.route.empty.title")}
              why={t("oversight.route.empty.body")}
            />
          ) : (
            <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <div className="space-y-2">
                <div className="h-[420px] xl:sticky xl:top-20 xl:h-[640px]" dir="ltr">
                  <LazyOversightMap
                    ariaLabel={t("oversight.route.map.label")}
                    fallback={
                      <EmptyState
                        title={t("oversight.route.map.label")}
                        why={t("oversight.route.map.unavailable")}
                      />
                    }
                    fitKey={`${day}:${scope ?? ""}:${inspectorId ?? ""}`}
                    pins={pins}
                    view={session.profile.map}
                    onSelect={(kind, id) => {
                      if (kind === "pin") drawers.open({ kind: "inspection", id });
                    }}
                  />
                </div>
                <p className="text-xs text-muted">
                  {data.travelAsOf
                    ? t("oversight.route.travelAsOf", { time: data.travelAsOf })
                    : t("oversight.route.travelPlanned")}
                </p>
              </div>
              <div className="space-y-4">
                {data.routes.map((route) => (
                  <Route key={route.inspector.id} day={day} route={route} />
                ))}
              </div>
            </div>
          )
        }
      </QueryState>
    </PageShell>
  );
}
