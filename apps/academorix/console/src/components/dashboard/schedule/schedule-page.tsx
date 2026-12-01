import type { Id } from "@academorix/domain";
import {
  ArrowUpFromLine,
  Calendar,
  Check,
  ChevronDown,
  Ellipsis,
  MapPin,
  Plus,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { useAgenda, type AgendaView, type UseAgendaReturn } from "@heroui-pro/react/agenda";
import { Button, Chip, Dropdown, Label } from "@heroui/react";
import { useEffectiveSettings, useEvent } from "@academorix/api/react";
import {
  type CalendarDate,
  CalendarDateTime,
  getLocalTimeZone,
  parseAbsolute,
  parseDate,
  startOfWeek,
  toCalendarDate,
  today,
} from "@internationalized/date";
import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from "react";
import { I18nProvider as AriaI18nProvider } from "react-aria-components";
import { useNavigate, useSearchParams } from "react-router";

import { usePreferences } from "@/components/platform";
import { resolveWeekStart } from "@/components/platform/preferences-model";
import { useI18n } from "@/components/i18n/i18n";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";
import { WORKSPACE_HINT } from "@/functions/workspace-hint.function";

import { useAllowed } from "../athletes/use-allowed";
import { useMediaQuery } from "../crud";
import { ALL } from "../filters";
import { formatDayRange } from "../format";
import { DateNav, PageShell, ViewSwitcher, type ViewOption } from "../layout";
import { ErrorNote, RowsSkeleton } from "../ui";
import { AgendaBoard, colorOf, toAgendaEvents } from "./agenda-board";
import { useBoard } from "./data";
import { DragHint, type Hint } from "./drag-hint";
import { ListView } from "./list-view";
import { MapView } from "./map-view";
import { ChangeDialog, type PendingChange } from "./move-dialog";
import { ResourceView, type LaneChange } from "./resource-view";
import { SessionDrawer } from "./session-drawer";
import { SubscribeDrawer } from "./subscribe-drawer";
import {
  dayBounds,
  formatClockRange,
  fromWall,
  zoneLabel,
  localPreview,
  minutesBetween,
  toWall,
  wallToLocal,
} from "./time";
import { useAllOfLevel } from "@academorix/tenancy";
import { WEEK_PAD_DAYS, WEEK_RANGE_DAYS, weekStartLocale } from "./week-model";

/*
 * Schedule (M5) — HeroUI Pro Agenda (day / week / month) + a resource view (lanes per
 * venue / court / pitch / pool / coach) + a list for narrow screens. Reads and writes go
 * through Refine. Dragging or resizing runs the conflict engine locally on every move
 * (the drop turns red / amber with the reason); dropping opens the commit dialog, where
 * the server re-checks, a series asks for the scope, and the write carries an
 * idempotency key.
 */

type View = AgendaView | "resources" | "list" | "map";
type DropPreview = NonNullable<UseAgendaReturn["dropPreview"]>;
const START_HOUR = 6;
const END_HOUR = 22;
const SLOT = 30;

const VIEW_LABEL = {
  day: "console.ops.schedule.view.day",
  week: "console.ops.schedule.view.week",
  month: "console.ops.schedule.view.month",
  resources: "console.ops.schedule.view.resources",
  list: "console.ops.schedule.view.list",
  map: "console.ops.schedule.view.map",
} as const satisfies Record<View, string>;

// Segments choose a layout, two to four of them (ui.md 5e "Tabs or segments"; Calendar board): the
// day by facility is a chip inside Day, the map a chip beside the segment.
const WIDE_VIEWS = ["day", "week", "month", "list"] as const;
const NARROW_VIEWS = ["day", "resources", "list", "map"] as const;
const viewOptions = (
  views: readonly View[],
  t: ReturnType<typeof useI18n>["t"],
): ViewOption<View>[] =>
  views.map((v) => ({ id: v, label: t(VIEW_LABEL[v]), ...(v === "map" ? { icon: MapPin } : {}) }));

/** `view` pins the opening view (Schedule › Training is the list view at /schedule/training). */
export function SchedulePage(props: { view?: View } = {}) {
  // The Pro agenda reads its first column from the locale it is rendered under: the person's
  // week start (Your settings), else the academy's, else the language's own.
  const { formatLocale } = useI18n();
  const { prefs } = usePreferences();
  const academyDay = useEffectiveSettings("user").data?.entries.find(
    (e) => e.key === "locale.weekStart",
  )?.inherited;
  const locale = weekStartLocale(formatLocale, resolveWeekStart(prefs.weekStart, academyDay));
  return (
    <AriaI18nProvider locale={locale}>
      <SchedulePageBody {...props} locale={locale} />
    </AriaI18nProvider>
  );
}

function SchedulePageBody({ view: pinned, locale }: { view?: View; locale: string }) {
  const { t, formatLocale } = useI18n();
  const allOf = useAllOfLevel();
  const navigate = useNavigate();
  // Presentation only: the history import is for owners and admins, and the server decides.
  const canImportHistory = useAllowed("tenant-settings", "edit");
  const narrow = !useMediaQuery("(min-width: 900px)");
  // `?view=resources|map|…` deep-links a view (Facilities & resources → the resource view).
  const [params] = useSearchParams();
  const [view, setView] = useState<View>(() => {
    const asked = pinned ?? params.get("view");
    if (asked && asked in VIEW_LABEL) return asked as View;
    return typeof window !== "undefined" && window.matchMedia("(max-width: 899px)").matches
      ? "list"
      : "week";
  });
  // `?date=YYYY-MM-DD&event=evt_…` opens a day with one session's drawer (/schedule/events/:id).
  const [date, setDate] = useState<CalendarDate>(() => {
    try {
      const asked = params.get("date");
      if (asked) return parseDate(asked);
    } catch {
      /* not a date: fall back to today */
    }
    return today(getLocalTimeZone());
  });
  const [team, setTeam] = useState(ALL);
  const [coach, setCoach] = useState(ALL);
  const [venue, setVenue] = useState(ALL);
  const [showBusy, setShowBusy] = useState(true);
  // `?open=<event id>` (record links, ⌘K, QR codes) or `?event=` (/schedule/events/:id) selects it.
  const [selected, setSelected] = useState<string | null>(
    () => params.get("open") ?? params.get("event"),
  );
  const [mapVenue, setMapVenue] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingChange | null>(null);
  const [subscribeOpen, setSubscribeOpen] = useState(false);
  const [hint, setHint] = useState<Hint | null>(null);
  // The board answers its own zone; until then the academy's (S.33).
  const academyZone = useAcademyDefaults().timezone;
  const [tz, setTz] = useState(academyZone);
  if (narrow && (view === "week" || view === "month")) setView("list");

  // --- range for the query ---------------------------------------------------------------
  // Padded two days each side so a Saturday-, Sunday- or Monday-first week (the Agenda follows
  // the week start above) is covered.
  const range = useMemo(() => {
    if (view === "day" || view === "resources") return dayBounds(date, tz, 1);
    if (view === "month")
      return dayBounds(
        startOfWeek(date.set({ day: 1 }), locale).subtract({ days: WEEK_PAD_DAYS }),
        tz,
        44 + WEEK_PAD_DAYS - 1,
      );
    return dayBounds(
      startOfWeek(date, locale).subtract({ days: WEEK_PAD_DAYS }),
      tz,
      WEEK_RANGE_DAYS,
    );
  }, [view, date, tz, locale]);

  const board = useBoard({
    ...range,
    ...(team !== ALL ? { teamId: team as Id<"team"> } : {}),
    ...(coach !== ALL ? { coachStaffId: coach as Id<"staff"> } : {}),
    ...(venue !== ALL ? { resourceId: venue as Id<"resource"> } : {}),
    includeBusy: showBusy,
  });
  const data = board.data;
  if (data && data.timeZone !== tz) setTz(data.timeZone);
  const byId = useMemo(
    () => new Map((data?.sessions ?? []).map((s) => [s.eventId as string, s])),
    [data],
  );

  // --- drag & drop -----------------------------------------------------------------------
  const dragged = useRef<{ id: string; resizing: boolean } | null>(null);
  const move = useCallback(
    (id: string, start: CalendarDateTime, end: CalendarDateTime) => {
      const s = byId.get(id);
      if (!s || !data) return;
      setHint(null);
      setPending({
        kind: "move",
        session: s,
        start: fromWall(start, data.timeZone),
        end: fromWall(end, data.timeZone),
      });
    },
    [byId, data],
  );
  const agendaView: AgendaView =
    view === "day" || view === "week" || view === "month"
      ? view
      : view === "resources"
        ? "day"
        : "week";
  const agenda = useAgenda({
    events: data ? toAgendaEvents(data) : [],
    view: agendaView,
    onViewChange: (v) => setView(v),
    date,
    onDateChange: setDate,
    startHour: START_HOUR,
    endHour: END_HOUR,
    slotDuration: SLOT,
    selectedEventId: selected,
    onEventSelect: setSelected,
    ...(data?.canManage
      ? {
          onEventMove: move,
          onEventResize: move,
          onEventCreate: ({ start, end }) =>
            void navigate(
              `new?start=${encodeURIComponent(wallToLocal(start))}&end=${encodeURIComponent(wallToLocal(end))}`,
            ),
        }
      : {}),
  });

  /** The Agenda's drop preview, recoloured by the local conflict check (+ the reason chip). */
  const setDropPreview = useCallback(
    (action: SetStateAction<DropPreview | null>) => {
      const next = typeof action === "function" ? action(agenda.dropPreview) : action;
      const s = dragged.current ? byId.get(dragged.current.id) : undefined;
      if (!next || !s || !data) {
        agenda.setDropPreview(next);
        if (!next) setHint(null);
        return;
      }
      const dur = minutesBetween(s.start, s.end);
      const [y, m, d] = next.dateStr.split("-").map(Number) as [number, number, number];
      const origin = toWall(s.start, data.timeZone);
      let startWall: CalendarDateTime;
      if (next.topPx != null && next.heightPx) {
        const pxPerMin = next.heightPx / Math.max(dur, 5);
        const mins = Math.round(next.topPx / pxPerMin / 5) * 5;
        startWall = new CalendarDateTime(y, m, d, START_HOUR, 0).add({ minutes: mins });
      } else startWall = new CalendarDateTime(y, m, d, origin.hour, origin.minute);
      const start = fromWall(startWall, data.timeZone);
      const end = new Date(Date.parse(start) + dur * 60_000).toISOString();
      const p = localPreview(data, s, start, end);
      agenda.setDropPreview({
        ...next,
        color: p.blocked
          ? "var(--color-danger)"
          : p.needsAcknowledgement
            ? "var(--color-warning)"
            : colorOf(s.sportKey),
      });
      setHint((h) => ({
        x: h?.x ?? 0,
        y: h?.y ?? 0,
        severity: p.blocked ? "block" : p.needsAcknowledgement ? "warn" : "ok",
        text: p.reason ?? formatClockRange(start, end, data.timeZone),
      }));
    },
    [agenda, byId, data],
  );

  /** Resizes don't set a drop preview, so the resize handle is tracked here. */
  const trackResize = useCallback(
    (e: PointerEvent) => {
      const cur = dragged.current;
      if (!cur || !data) return;
      setHint((h) => (h ? { ...h, x: e.clientX, y: e.clientY } : h));
      if (!cur.resizing) return;
      const el = document.querySelector<HTMLElement>(`[data-event-id="${cur.id}"]`);
      const slot = document.querySelector<HTMLElement>("[data-slot='agenda-time-slot']");
      const s = byId.get(cur.id);
      if (!el || !slot || !s) return;
      const pxPerMin = slot.getBoundingClientRect().height / SLOT;
      const mins = Math.max(5, Math.round(el.getBoundingClientRect().height / pxPerMin / 5) * 5);
      const end = new Date(Date.parse(s.start) + mins * 60_000).toISOString();
      const p = localPreview(data, s, s.start, end);
      const severity = p.blocked ? "block" : p.needsAcknowledgement ? "warn" : "ok";
      el.style.outline =
        severity === "ok"
          ? ""
          : `2px solid var(--color-${severity === "block" ? "danger" : "warning"})`;
      setHint({
        x: e.clientX,
        y: e.clientY,
        severity,
        text: p.reason ?? formatClockRange(s.start, end, data.timeZone),
      });
    },
    [byId, data],
  );

  const onPointerDownCapture = (e: React.PointerEvent) => {
    const target = e.target as HTMLElement;
    const el = target.closest<HTMLElement>("[data-event-id],[data-session-id]");
    const id = el?.dataset.eventId ?? el?.dataset.sessionId;
    if (!id || !byId.get(id)?.canEdit) return;
    dragged.current = { id, resizing: target.closest(".agenda__resize-handle") !== null };
    setHint(null);
    window.addEventListener("pointermove", trackResize);
    window.addEventListener(
      "pointerup",
      () => {
        window.removeEventListener("pointermove", trackResize);
        const el2 = document.querySelector<HTMLElement>(`[data-event-id="${id}"]`);
        if (el2) el2.style.outline = "";
        dragged.current = null;
        setHint(null);
      },
      { once: true },
    );
  };

  // --- navigation --------------------------------------------------------------------------
  const step = (dir: 1 | -1) =>
    setDate((d) =>
      view === "month"
        ? d.add({ months: dir })
        : view === "day" || view === "resources"
          ? d.add({ days: dir })
          : d.add({ weeks: dir }),
    );
  const heading = useMemo(() => {
    // A week reads as its range ("9–15 Nov 2026"), from the week's first day in the person's order.
    if (view === "week") {
      const from = startOfWeek(date, locale);
      return formatDayRange(
        from.toDate(getLocalTimeZone()),
        from.add({ days: 6 }).toDate(getLocalTimeZone()),
      );
    }
    const f = new Intl.DateTimeFormat(formatLocale, {
      month: "long",
      year: "numeric",
      ...(view === "day" || view === "resources" ? { weekday: "long", day: "numeric" } : {}),
    });
    return f.format(date.toDate(getLocalTimeZone()));
  }, [date, view, formatLocale, locale]);

  // The branch is the rail's scope switcher, never a filter of this page: the server already
  // answers for the active scope.
  const teamOptions = (data?.teams ?? []).map((tm) => ({ id: tm.id, label: tm.name }));
  const coachOptions = (data?.coaches ?? []).map((c) => ({ id: c.staffId, label: c.name }));
  const venueOptions = (data?.resources ?? [])
    .filter((r) => r.kind !== "coach")
    .map((r) => ({
      id: r.id,
      label:
        r.kind === "venue"
          ? r.name
          : `${r.name} (${t.dynamic(`console.ops.schedule.resource.kind.${r.kind}`, r.kind)})`,
    }));
  const selectedSession = selected ? byId.get(selected) : undefined;
  // A linked session outside the visible range: move the board to its day once.
  const [jumped, setJumped] = useState(false);
  // Not while a `?workspace=` switch is on offer: the session may be in that academy.
  const linked = params.has(WORKSPACE_HINT) ? null : (params.get("open") ?? params.get("event"));
  const jumpTo =
    linked && !jumped && data && selected === linked && !selectedSession ? linked : null;
  const closeSession = useCallback(() => setSelected(null), []);
  const sessions = data?.sessions ?? [];
  const conflicted = sessions.filter((s) => s.conflicts.some((c) => c.severity === "block")).length;
  const agendaBusy = coach !== ALL && showBusy ? (data?.busy ?? []) : [];

  const laneChange = (c: LaneChange) =>
    setPending({
      kind: "move",
      session: c.session,
      start: c.start,
      end: c.end,
      ...(c.resourceIds ? { resourceIds: c.resourceIds } : {}),
      ...(c.coachStaffIds ? { coachStaffIds: c.coachStaffIds } : {}),
    });

  const dateNavigation = (
    <DateNav
      label={
        <span className="type-body font-semibold tracking-normal normal-case text-foreground">
          {heading}
        </span>
      }
      onNext={() => step(1)}
      onPrev={() => step(-1)}
      onToday={() => setDate(today(getLocalTimeZone()))}
    />
  );
  const views = (
    <ViewSwitcher
      ariaLabel={t("console.ops.schedule.viewLabel")}
      options={viewOptions(narrow ? NARROW_VIEWS : WIDE_VIEWS, t)}
      value={!narrow && view === "resources" ? "day" : view}
      onChange={setView}
    />
  );
  // The range bar's end (Calendar board): the clash count, "By facility" inside Day, the map, then
  // the layout segment.
  const rangeEnd = (
    <div className="flex flex-wrap items-center gap-2">
      {conflicted ? (
        <Chip color="danger" size="sm" variant="soft">
          <TriangleExclamation aria-hidden className="size-3" />
          <Chip.Label>{t("console.ops.schedule.clashes", { count: conflicted })}</Chip.Label>
        </Chip>
      ) : null}
      {!narrow && (view === "day" || view === "resources") ? (
        <Button
          aria-pressed={view === "resources"}
          className={chipClass(view === "resources")}
          size="sm"
          variant="secondary"
          onPress={() => setView(view === "resources" ? "day" : "resources")}
        >
          {view === "resources" ? <Check aria-hidden className="size-3.5" /> : null}
          {t("console.ops.schedule.byFacility")}
        </Button>
      ) : null}
      {narrow ? null : (
        <Button
          aria-pressed={view === "map"}
          className={chipClass(view === "map")}
          size="sm"
          variant="secondary"
          onPress={() => setView(view === "map" ? "week" : "map")}
        >
          <MapPin aria-hidden className="size-3.5" />
          {t("console.ops.schedule.view.map")}
        </Button>
      )}
      {views}
    </div>
  );

  return (
    <PageShell
      actions={
        <>
          {canImportHistory ? (
            <Dropdown>
              <Button isIconOnly aria-label={t("ops.detail.moreActions")} size="sm" variant="ghost">
                <Ellipsis aria-hidden className="size-4" />
              </Button>
              <Dropdown.Popover className="min-w-[220px]" placement="bottom end">
                <Dropdown.Menu
                  aria-label={t("ops.detail.moreActions")}
                  onAction={(key) => void navigate(`/schedule/calendar/import-${String(key)}`)}
                >
                  {(["sessions", "attendance"] as const).map((kind) => (
                    <Dropdown.Item
                      key={kind}
                      id={kind}
                      textValue={t(`console.schedule.history.${kind}.title`)}
                    >
                      <ArrowUpFromLine aria-hidden className="size-4" />
                      <Label>{t(`console.schedule.history.${kind}.action`)}</Label>
                    </Dropdown.Item>
                  ))}
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
          ) : null}
          <Button
            isIconOnly={narrow}
            aria-label={t("console.ops.schedule.subscribe")}
            size="sm"
            variant="secondary"
            onPress={() => setSubscribeOpen(true)}
          >
            <Calendar aria-hidden className="size-4" />
            {narrow ? null : t("console.ops.schedule.subscribeShort")}
          </Button>
          {data?.canManage ? (
            <Button size="sm" variant="primary" onPress={() => void navigate("new")}>
              <Plus aria-hidden className="size-4" />{" "}
              {narrow ? t("console.ops.schedule.new") : t("console.ops.schedule.newSession")}
            </Button>
          ) : null}
        </>
      }
      // The sentence after the title and its ⓘ, always shown (the canvas header keeps its own
      // `description` for 2xl only). It rides the shell's date-nav slot, which sits there.
      dateNav={
        data ? (
          <span className="type-small min-w-0 truncate text-muted">
            <span className="type-data">
              {t("console.ops.schedule.sessionCount", { count: sessions.length })}
            </span>{" "}
            · {t("console.ops.schedule.timesIn", { timeZone: zoneLabel(data.timeZone) })}
          </span>
        ) : undefined
      }
      pageId="schedule"
      variant="canvas"
      title={pinned ? t("console.ops.schedule.title") : t("nav.item.calendar")}
    >
      {board.isError ? (
        <div className="p-4">
          <ErrorNote error={board.error} onRetry={() => void board.refetch()} />
        </div>
      ) : !data ? (
        <div className="p-4">
          <RowsSkeleton label={t("console.ops.schedule.loading")} rows={8} />
        </div>
      ) : (
        <div className="flex h-full min-h-0">
          <div
            className="flex min-h-0 min-w-0 flex-1 flex-col"
            onPointerDownCapture={onPointerDownCapture}
          >
            <div className="flex shrink-0 flex-col gap-2 p-2 pb-0 sm:p-3 sm:pb-0">
              <div
                aria-label={t("console.athletes.list.filters")}
                className="flex flex-wrap items-center gap-2"
                role="group"
              >
                <FilterChip
                  allLabel={allOf("team", t("console.ops.schedule.filter.allTeams"))}
                  label={t("console.ops.schedule.filter.team")}
                  options={teamOptions}
                  value={team}
                  onChange={setTeam}
                />
                <FilterChip
                  allLabel={t("console.ops.schedule.filter.allCoaches")}
                  label={t("console.ops.schedule.filter.coach")}
                  options={coachOptions}
                  value={coach}
                  onChange={setCoach}
                />
                <FilterChip
                  allLabel={t("console.ops.schedule.filter.allVenues")}
                  label={t("console.ops.schedule.filter.venue")}
                  options={venueOptions}
                  value={venue}
                  onChange={setVenue}
                />
                <Button
                  aria-pressed={showBusy}
                  className={chipClass(showBusy)}
                  size="sm"
                  variant="secondary"
                  onPress={() => setShowBusy(!showBusy)}
                >
                  {showBusy ? <Check aria-hidden className="size-3.5" /> : null}
                  {t("console.ops.schedule.filter.coachAvailability")}
                </Button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {dateNavigation}
                {rangeEnd}
              </div>
            </div>
            <div
              className={
                view === "map"
                  ? "mt-2 flex min-h-0 flex-1 flex-col"
                  : "flex min-h-0 flex-1 flex-col gap-2 p-2 sm:p-3"
              }
            >
              <div
                className={
                  view === "list" || view === "resources"
                    ? "min-h-0 flex-1 overflow-auto"
                    : "min-h-0 flex-1"
                }
              >
                {view === "map" ? (
                  <MapView
                    board={data}
                    selectedId={selected}
                    sessions={sessions}
                    venueId={mapVenue}
                    onCancel={(s) => setPending({ kind: "cancel", session: s })}
                    onClose={closeSession}
                    onSelect={setSelected}
                    onVenue={setMapVenue}
                  />
                ) : view === "list" ? (
                  <ListView
                    board={data}
                    selectedId={selected}
                    sessions={sessions}
                    onSelect={setSelected}
                  />
                ) : view === "resources" ? (
                  <ResourceView
                    board={data}
                    day={date}
                    endHour={END_HOUR}
                    sessions={sessions}
                    showBusy={showBusy}
                    startHour={START_HOUR}
                    onChange={laneChange}
                    onCreate={(startLocal, lane) =>
                      data.canManage
                        ? void navigate(
                            `new?start=${encodeURIComponent(startLocal)}${lane.resource ? `&resource=${lane.resource.id}` : ""}`,
                          )
                        : undefined
                    }
                    onSelect={setSelected}
                  />
                ) : (
                  <div className="h-full overflow-hidden rounded-surface border border-separator bg-surface">
                    <AgendaBoard
                      agenda={{ ...agenda, setDropPreview }}
                      board={data}
                      busy={agendaBusy}
                    />
                  </div>
                )}
              </div>
              {view === "map" ? null : !data.canManage ? (
                <p className="type-small shrink-0 text-muted">
                  {t("console.ops.schedule.viewOnly")}
                </p>
              ) : view !== "list" ? (
                <p className="type-small hidden shrink-0 text-muted sm:block">
                  {view === "resources"
                    ? t("console.ops.schedule.dragHintResources")
                    : t("console.ops.schedule.dragHintGrid")}
                </p>
              ) : null}
            </div>
          </div>
          {jumpTo ? (
            <JumpToSession
              id={jumpTo as Id<"event">}
              tz={tz}
              onDate={(d) => {
                setJumped(true);
                setDate(d);
              }}
            />
          ) : null}
          <SessionDrawer
            board={data}
            session={view === "map" ? undefined : selectedSession}
            onCancel={(s) => setPending({ kind: "cancel", session: s })}
            onClose={closeSession}
          />
        </div>
      )}

      <DragHint hint={hint && hint.x ? hint : null} />
      <ChangeDialog
        pending={pending}
        timeZone={data?.timeZone ?? tz}
        onClose={() => setPending(null)}
        onStale={() => void board.refetch()}
      />
      <SubscribeDrawer isOpen={subscribeOpen} onOpenChange={setSubscribeOpen} />
    </PageShell>
  );
}

/** The board's filter chip: outlined, lime with a tick once a choice is made. */
const chipClass = (on: boolean) =>
  `h-7 shrink-0 gap-1.5 rounded-full border px-2.5 type-small max-md:h-11 ${
    on ? "border-accent bg-accent-soft font-semibold" : "border-border bg-surface"
  }`;

/** One filter as a chip with a menu: "All …" first, the choice shown on the chip once made. */
function FilterChip({
  label,
  allLabel,
  options,
  value,
  onChange,
}: {
  label: string;
  allLabel: string;
  options: readonly { id: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  const on = value !== ALL;
  const current = options.find((o) => o.id === value)?.label;
  const text = on && current ? `${label}: ${current}` : label;
  return (
    <Dropdown>
      <Button aria-label={text} className={chipClass(on)} size="sm" variant="secondary">
        {on ? <Check aria-hidden className="size-3.5" /> : null}
        <span className="max-w-48 truncate">{text}</span>
        <ChevronDown aria-hidden className="size-3.5" />
      </Button>
      <Dropdown.Popover className="max-h-80 min-w-[200px]" placement="bottom start">
        <Dropdown.Menu
          aria-label={label}
          disallowEmptySelection
          selectedKeys={new Set([value])}
          selectionMode="single"
          onAction={(key) => onChange(String(key))}
        >
          {[{ id: ALL, label: allLabel }, ...options].map((o) => (
            <Dropdown.Item key={o.id} id={o.id} textValue={o.label}>
              <Label>{o.label}</Label>
              <Dropdown.ItemIndicator />
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

/** Reads a linked session's start and hands back its calendar day in the board's time zone. */
function JumpToSession({
  id,
  tz,
  onDate,
}: {
  id: Id<"event">;
  tz: string;
  onDate: (d: CalendarDate) => void;
}) {
  const ev = useEvent(id);
  const startsAt = ev.data?.event.startsAt;
  useEffect(() => {
    if (startsAt) onDate(toCalendarDate(parseAbsolute(startsAt, tz)));
  }, [startsAt, tz, onDate]);
  return null;
}
