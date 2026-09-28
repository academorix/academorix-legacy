import type { Id } from "@academorix/domain";
import { ArrowLeft, ArrowRight, Calendar, Plus } from "@gravity-ui/icons";
import { useAgenda, type AgendaView, type UseAgendaReturn } from "@heroui-pro/react/agenda";
import { Button, ButtonGroup, Label, Switch, Tabs } from "@heroui/react";
import {
  CalendarDate,
  CalendarDateTime,
  getLocalTimeZone,
  startOfWeek,
  today,
} from "@internationalized/date";
import { useCallback, useMemo, useRef, useState, type SetStateAction } from "react";
import { useNavigate } from "react-router";

import { useMediaQuery } from "../crud/use-media-query";
import { ALL, FilterSelect } from "../filters";
import { ErrorNote, PageHeader, RowsSkeleton } from "../ui";
import { AgendaBoard, colorOf, toAgendaEvents } from "./agenda-board";
import { useBoard } from "./data";
import { DragHint, type Hint } from "./drag-hint";
import { ListView } from "./list-view";
import { ChangeDialog, type PendingChange } from "./move-dialog";
import { ResourceView, type LaneChange } from "./resource-view";
import { SessionPanel } from "./session-panel";
import { SubscribeDrawer } from "./subscribe-drawer";
import {
  dayBounds,
  formatClockRange,
  fromWall,
  localPreview,
  minutesBetween,
  toWall,
  wallToLocal,
} from "./time";

/*
 * Schedule (M5) — HeroUI Pro Agenda (day / week / month) + a resource view (lanes per
 * venue / court / pitch / pool / coach) + a list for narrow screens. Reads and writes go
 * through Refine. Dragging or resizing runs the conflict engine locally on every move
 * (the drop turns red / amber with the reason); dropping opens the commit dialog, where
 * the server re-checks, a series asks for the scope, and the write carries an
 * idempotency key.
 */

type View = AgendaView | "resources" | "list";
type DropPreview = NonNullable<UseAgendaReturn["dropPreview"]>;
const DEFAULT_TZ = "Asia/Dubai";
const START_HOUR = 6;
const END_HOUR = 22;
const SLOT = 30;

const VIEW_LABEL: Record<View, string> = {
  day: "Day",
  week: "Week",
  month: "Month",
  resources: "Resources",
  list: "List",
};

export function SchedulePage() {
  const navigate = useNavigate();
  const narrow = !useMediaQuery("(min-width: 900px)");
  const [view, setView] = useState<View>(() =>
    typeof window !== "undefined" && window.matchMedia("(max-width: 899px)").matches
      ? "list"
      : "week",
  );
  const [date, setDate] = useState<CalendarDate>(() => today(getLocalTimeZone()));
  const [branch, setBranch] = useState(ALL);
  const [team, setTeam] = useState(ALL);
  const [coach, setCoach] = useState(ALL);
  const [venue, setVenue] = useState(ALL);
  const [showBusy, setShowBusy] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingChange | null>(null);
  const [subscribeOpen, setSubscribeOpen] = useState(false);
  const [hint, setHint] = useState<Hint | null>(null);
  const [tz, setTz] = useState(DEFAULT_TZ);
  if (narrow && (view === "week" || view === "month")) setView("list");

  // --- range for the query ---------------------------------------------------------------
  // Padded by a day each side so Sunday- and Monday-first weeks (the Agenda follows the
  // viewer's locale) are both covered.
  const range = useMemo(() => {
    if (view === "day" || view === "resources") return dayBounds(date, tz, 1);
    if (view === "month") return dayBounds(startOfWeek(date.set({ day: 1 }), "en-GB").subtract({ days: 1 }), tz, 44);
    return dayBounds(startOfWeek(date, "en-GB").subtract({ days: 1 }), tz, 9);
  }, [view, date, tz]);

  const board = useBoard({
    ...range,
    ...(branch !== ALL ? { branchScopeId: branch as Id<"scope"> } : {}),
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
    const f = new Intl.DateTimeFormat(undefined, {
      month: "long",
      year: "numeric",
      ...(view === "day" || view === "resources" ? { weekday: "long", day: "numeric" } : {}),
    });
    return f.format(date.toDate(getLocalTimeZone()));
  }, [date, view]);

  const teamOptions = (data?.teams ?? [])
    .filter((t) => branch === ALL || t.branchScopeId === branch)
    .map((t) => ({ id: t.id, label: t.name }));
  const coachOptions = (data?.coaches ?? []).map((c) => ({ id: c.staffId, label: c.name }));
  const venueOptions = (data?.resources ?? [])
    .filter((r) => r.kind !== "coach" && (branch === ALL || r.branchScopeId === branch))
    .map((r) => ({ id: r.id, label: r.kind === "venue" ? r.name : `${r.name} (${r.kind})` }));
  const selectedSession = selected ? byId.get(selected) : undefined;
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

  return (
    <div className="space-y-4">
      <PageHeader
        actions={
          <>
            <Button variant="secondary" onPress={() => setSubscribeOpen(true)}>
              <Calendar aria-hidden className="size-4" /> Subscribe to calendar
            </Button>
            {data?.canManage ? (
              <Button onPress={() => void navigate("new")}>
                <Plus aria-hidden className="size-4" /> New session
              </Button>
            ) : null}
          </>
        }
        description={
          data ? (
            <span className="type-data">
              {sessions.length} session{sessions.length === 1 ? "" : "s"}
              {conflicted ? (
                <span className="text-danger"> · {conflicted} with conflicts</span>
              ) : null}{" "}
              · times in {data.timeZone.replace("_", " ")}
            </span>
          ) : undefined
        }
        title="Schedule"
      />

      <div className="flex flex-wrap items-center gap-3">
        <ButtonGroup size="sm" variant="secondary">
          <Button isIconOnly aria-label="Previous" onPress={() => step(-1)}>
            <ArrowLeft aria-hidden className="size-4" />
          </Button>
          <Button onPress={() => setDate(today(getLocalTimeZone()))}>Today</Button>
          <Button isIconOnly aria-label="Next" onPress={() => step(1)}>
            <ArrowRight aria-hidden className="size-4" />
          </Button>
        </ButtonGroup>
        <h2 aria-live="polite" className="type-h3 min-w-0 flex-1">
          {heading}
        </h2>
        <Tabs selectedKey={view} onSelectionChange={(k) => setView(k as View)}>
          <Tabs.ListContainer>
            <Tabs.List aria-label="Schedule view">
              {(narrow
                ? (["day", "resources", "list"] as const)
                : (["day", "week", "month", "resources", "list"] as const)
              ).map((v) => (
                <Tabs.Tab key={v} id={v}>
                  {VIEW_LABEL[v]}
                  <Tabs.Indicator />
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <FilterSelect
          allLabel="All branches"
          className="w-[calc(50%-6px)] sm:w-44"
          label="Branch"
          options={data?.branches.map((b) => ({ id: b.scopeId, label: b.name })) ?? []}
          value={branch}
          onChange={(v) => {
            setBranch(v);
            setTeam(ALL);
            setVenue(ALL);
          }}
        />
        <FilterSelect
          allLabel="All teams"
          className="w-[calc(50%-6px)] sm:w-48"
          label="Team"
          options={teamOptions}
          value={team}
          onChange={setTeam}
        />
        <FilterSelect
          allLabel="All coaches"
          className="w-[calc(50%-6px)] sm:w-44"
          label="Coach"
          options={coachOptions}
          value={coach}
          onChange={setCoach}
        />
        <FilterSelect
          allLabel="All venues"
          className="w-[calc(50%-6px)] sm:w-48"
          label="Venue"
          options={venueOptions}
          value={venue}
          onChange={setVenue}
        />
        <Switch className="pb-2" isSelected={showBusy} onChange={setShowBusy}>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <Switch.Content>
            <Label className="text-sm">Coach availability</Label>
          </Switch.Content>
        </Switch>
      </div>

      {board.isError ? (
        <ErrorNote error={board.error} onRetry={() => void board.refetch()} />
      ) : !data ? (
        <RowsSkeleton label="Loading the schedule" rows={8} />
      ) : (
        <div className={selectedSession ? "grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]" : ""}>
          <div className="min-w-0" onPointerDownCapture={onPointerDownCapture}>
            {view === "list" ? (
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
              <div
                className="overflow-hidden rounded-xl border border-separator bg-surface"
                style={{ height: "min(72vh, 780px)" }}
              >
                <AgendaBoard
                  agenda={{ ...agenda, setDropPreview }}
                  board={data}
                  busy={agendaBusy}
                />
              </div>
            )}
            {!data.canManage ? (
              <p className="type-small mt-2 text-muted">
                View only — owners, admins and branch managers change the schedule.
              </p>
            ) : view !== "list" ? (
              <p className="type-small mt-2 text-muted">
                Drag to move, drag the bottom edge to resize
                {view === "resources"
                  ? ", drag across lanes to re-book, double-click a lane to add"
                  : ", drag on an empty slot to add"}
                . Red means it can't go there.
              </p>
            ) : null}
          </div>
          {selectedSession ? (
            <SessionPanel
              board={data}
              session={selectedSession}
              onCancel={() => setPending({ kind: "cancel", session: selectedSession })}
              onClose={() => setSelected(null)}
            />
          ) : null}
        </div>
      )}

      <DragHint hint={hint && hint.x ? hint : null} />
      <ChangeDialog
        pending={pending}
        timeZone={data?.timeZone ?? tz}
        onClose={() => setPending(null)}
      />
      <SubscribeDrawer isOpen={subscribeOpen} onOpenChange={setSubscribeOpen} />
    </div>
  );
}

