import type { BoardSession, ScheduleBoard } from "@academorix/api";
import type { Id, SchedulingResource } from "@academorix/domain";
import type { CalendarDate } from "@internationalized/date";
import { clsx } from "clsx";
import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useEffect, useMemo, useRef, useState } from "react";

import { useT } from "@/components/i18n/i18n";

import { colorOf, SessionMarks } from "./agenda-board";
import { DragHint, type Hint } from "./drag-hint";
import {
  dayBounds,
  formatClock,
  fromWall,
  localPreview,
  minutesBetween,
  toWall,
  wallToLocal,
} from "./time";

/*
 * Resource view: one day, a lane per venue / court / pitch / pool / lane and per coach,
 * built on the Agenda's own time-grid styles (agenda__time-grid, __day-column,
 * __time-slot, __event) so it reads as the same component. Drag a session across lanes
 * to re-book it (or re-assign the coach), up/down to move it, the bottom edge to resize
 * — with the same live conflict preview (red / amber drop + reason) as the Agenda.
 */

export interface Lane {
  id: string;
  label: string;
  sublabel: string;
  kind: SchedulingResource["kind"] | "none";
  resource: SchedulingResource | null;
}

const LANE_WIDTH = 150;
const SNAP = 15;

export function lanesFor(
  board: ScheduleBoard,
  sessions: readonly BoardSession[],
  t: Translate<AcademorixMessageKey>,
): Lane[] {
  const used = new Set(sessions.flatMap((s) => s.resourceIds as string[]));
  const branchName = (id: string) => board.branches.find((b) => b.scopeId === id)?.name ?? "";
  const spaces = board.resources
    .filter((r) => r.kind !== "coach" && (r.kind !== "venue" || used.has(r.id)))
    .sort((a, b) => a.branchScopeId.localeCompare(b.branchScopeId) || a.order - b.order);
  const coaches = board.resources.filter((r) => r.kind === "coach");
  const lanes: Lane[] = [
    ...spaces.map((r) => ({
      id: r.id,
      label: r.name,
      sublabel: `${t.dynamic(`console.ops.schedule.resource.kind.${r.kind}`, r.kind)} · ${branchName(r.branchScopeId)}`,
      kind: r.kind,
      resource: r,
    })),
    ...coaches.map((r) => ({
      id: r.id,
      label: r.name,
      sublabel: t("console.ops.schedule.resource.coach"),
      kind: r.kind,
      resource: r,
    })),
  ];
  if (sessions.some((s) => s.resourceIds.length === 0))
    lanes.push({
      id: "none",
      label: t("console.ops.schedule.resource.noVenue"),
      sublabel: t("console.ops.schedule.resource.awayTbc"),
      kind: "none",
      resource: null,
    });
  return lanes;
}

function inLane(s: BoardSession, lane: Lane): boolean {
  if (lane.kind === "none") return s.resourceIds.length === 0;
  if (lane.kind === "coach") return s.coachStaffIds.includes(lane.resource!.staffId!);
  return s.resourceIds.includes(lane.id as Id<"resource">);
}

export interface LaneChange {
  session: BoardSession;
  start: string;
  end: string;
  resourceIds?: readonly Id<"resource">[];
  coachStaffIds?: readonly Id<"staff">[];
}

interface Drag {
  session: BoardSession;
  fromLane: Lane;
  mode: "move" | "resize";
  startY: number;
  dy: number;
  toLane: Lane;
}

export function ResourceView({
  board,
  sessions,
  day,
  startHour,
  endHour,
  onChange,
  onSelect,
  onCreate,
  showBusy,
}: {
  board: ScheduleBoard;
  sessions: readonly BoardSession[];
  day: CalendarDate;
  startHour: number;
  endHour: number;
  onChange: (c: LaneChange) => void;
  onSelect: (id: string) => void;
  onCreate: (startLocal: string, lane: Lane) => void;
  showBusy: boolean;
}) {
  const tz = board.timeZone;
  const slotMinutes = 30;
  const slotPx = 44;
  const pxPerMin = slotPx / slotMinutes;
  const { from, to } = dayBounds(day, tz);
  const todays = useMemo(
    () => sessions.filter((s) => s.status !== "cancelled" && s.end > from && s.start < to),
    [sessions, from, to],
  );
  const t = useT();
  const lanes = useMemo(() => lanesFor(board, todays, t), [board, todays, t]);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [hint, setHint] = useState<Hint | null>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;

  const candidate = (d: Drag) => {
    const snapped = Math.round(d.dy / pxPerMin / SNAP) * SNAP;
    const dur = minutesBetween(d.session.start, d.session.end);
    if (d.mode === "resize") {
      const end = new Date(
        Date.parse(d.session.end) + Math.max(SNAP - dur, snapped) * 60_000,
      ).toISOString();
      return { start: d.session.start, end, change: {} };
    }
    const start = new Date(Date.parse(d.session.start) + snapped * 60_000).toISOString();
    const end = new Date(Date.parse(start) + dur * 60_000).toISOString();
    const change: Pick<LaneChange, "resourceIds" | "coachStaffIds"> = {};
    if (d.toLane.id !== d.fromLane.id) {
      if (d.toLane.kind === "coach" && d.fromLane.kind === "coach") {
        const fromStaff = d.fromLane.resource!.staffId!;
        change.coachStaffIds = [
          ...d.session.coachStaffIds.filter((x) => x !== fromStaff),
          d.toLane.resource!.staffId!,
        ];
      } else if (d.toLane.kind !== "coach" && d.toLane.kind !== "none") {
        change.resourceIds = [
          ...d.session.resourceIds.filter((x) => x !== d.fromLane.id),
          d.toLane.id as Id<"resource">,
        ];
      }
    }
    return { start, end, change };
  };

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur) return;
      const el = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest<HTMLElement>("[data-lane]");
      const toLane =
        cur.mode === "move"
          ? (lanes.find((l) => l.id === el?.dataset.lane) ?? cur.toLane)
          : cur.toLane;
      const next = { ...cur, dy: e.clientY - cur.startY, toLane };
      setDrag(next);
      const c = candidate(next);
      const p = localPreview(board, next.session, c.start, c.end, c.change);
      setHint({
        x: e.clientX,
        y: e.clientY,
        severity: p.blocked ? "block" : p.needsAcknowledgement ? "warn" : "ok",
        text: p.reason ?? `${formatClock(c.start, tz)} – ${formatClock(c.end, tz)}`,
      });
    };
    const up = () => {
      const cur = dragRef.current;
      setDrag(null);
      setHint(null);
      if (!cur) return;
      const c = candidate(cur);
      if (
        c.start === cur.session.start &&
        c.end === cur.session.end &&
        !c.change.resourceIds &&
        !c.change.coachStaffIds
      )
        return;
      onChange({ session: cur.session, start: c.start, end: c.end, ...c.change });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag !== null]);

  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i);
  const slots = ((endHour - startHour) * 60) / slotMinutes;
  const midnight = toWall(from, tz);
  const topOf = (iso: string) =>
    ((toWall(iso, tz).toDate("UTC").getTime() - midnight.toDate("UTC").getTime()) / 60_000 -
      startHour * 60) *
    pxPerMin;
  const busyFor = (lane: Lane) =>
    showBusy && lane.kind === "coach"
      ? board.busy.filter(
          (b) => b.staffId === lane.resource!.staffId && b.end > from && b.start < to,
        )
      : [];
  const previewFor = drag ? candidate(drag) : null;
  const previewSeverity = hint?.severity ?? "ok";

  return (
    <div
      aria-label={t("console.ops.schedule.resource.on", { day: day.toString() })}
      className="agenda agenda--week relative overflow-auto rounded-surface border border-separator bg-surface"
      data-slot="agenda"
      role="grid"
      style={{ ["--agenda-slot-height" as string]: `${slotPx}px`, height: "min(72vh, 760px)" }}
    >
      <div style={{ minWidth: 58 + lanes.length * LANE_WIDTH }}>
        <div className="agenda__week-header sticky top-0 z-30 bg-surface">
          {lanes.map((l) => (
            <div
              key={l.id}
              className="agenda__day-header flex-col !gap-0 px-1 text-center"
              role="columnheader"
              style={{ minWidth: LANE_WIDTH }}
            >
              <span className="truncate type-caption font-semibold">{l.label}</span>
              <span className="truncate text-[10px] capitalize text-muted">{l.sublabel}</span>
            </div>
          ))}
        </div>
        <div className="agenda__time-grid agenda__time-grid--week" style={{ overflow: "visible" }}>
          <div className="agenda__time-labels bg-surface">
            {hours.map((h, i) => (
              <div
                key={h}
                className="agenda__time-label"
                style={{ height: slotPx * (60 / slotMinutes) }}
              >
                {i > 0 ? (
                  <span>{formatClock(fromWall(midnight.set({ hour: h, minute: 0 }), tz), tz)}</span>
                ) : null}
              </div>
            ))}
          </div>
          {lanes.map((lane) => {
            const target = drag?.toLane.id === lane.id;
            return (
              <div
                key={lane.id}
                className={clsx("agenda__day-column", target && "bg-accent/5")}
                data-lane={lane.id}
                role="gridcell"
                style={{ minWidth: LANE_WIDTH }}
                onDoubleClick={(e) => {
                  if ((e.target as HTMLElement).closest("[data-session-id]")) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const mins = Math.round((e.clientY - rect.top) / pxPerMin / SNAP) * SNAP;
                  const start = toWall(from, tz).add({ hours: startHour, minutes: mins });
                  onCreate(wallToLocal(start), lane);
                }}
              >
                {Array.from({ length: slots }, (_, i) => (
                  <div
                    key={i}
                    className="agenda__time-slot"
                    data-last={i === slots - 1 || undefined}
                    data-slot="agenda-time-slot"
                  />
                ))}
                {busyFor(lane).map((b) => (
                  <div
                    key={b.start}
                    aria-label={t("console.ops.schedule.busyOwnCalendar", {
                      from: formatClock(b.start, tz),
                      to: formatClock(b.end, tz),
                    })}
                    className="pointer-events-none absolute inset-x-0.5 z-[5] rounded-surface border border-dashed border-separator px-1 text-[10px] text-muted"
                    role="img"
                    style={{
                      top: Math.max(0, topOf(b.start)),
                      height: Math.max(12, topOf(b.end) - Math.max(0, topOf(b.start))),
                      background:
                        "repeating-linear-gradient(135deg, color-mix(in oklab, var(--muted) 14%, transparent) 0 6px, transparent 6px 12px)",
                    }}
                  >
                    {t("console.ops.schedule.busy")}
                  </div>
                ))}
                {todays
                  .filter((s) => inLane(s, lane))
                  .map((s) => {
                    const dragging =
                      drag?.session.eventId === s.eventId && drag.fromLane.id === lane.id;
                    const top = topOf(s.start);
                    const height = Math.max(20, topOf(s.end) - top);
                    return (
                      <div
                        key={s.eventId}
                        aria-label={t("console.ops.schedule.resource.sessionLabel", {
                          team: s.teamName,
                          from: formatClock(s.start, tz),
                          to: formatClock(s.end, tz),
                          venue: s.venue,
                          count: s.conflicts.length,
                        })}
                        className={clsx(
                          "agenda__event cursor-pointer select-none hover:brightness-95 active:brightness-90 focus-visible:outline-2 focus-visible:outline-focus",
                          dragging && "opacity-40",
                        )}
                        data-readonly={!s.canEdit || undefined}
                        data-session-id={s.eventId}
                        data-slot="agenda-event"
                        role="button"
                        style={{
                          top,
                          height,
                          ["--agenda-event-accent" as string]: colorOf(s.sportKey),
                          ["--agenda-event-color" as string]: `color-mix(in srgb, ${colorOf(s.sportKey)} 15%, transparent)`,
                        }}
                        tabIndex={0}
                        onClick={() => onSelect(s.eventId)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onSelect(s.eventId);
                          }
                        }}
                        onPointerDown={(e) => {
                          if (e.button !== 0 || !s.canEdit) return;
                          e.preventDefault();
                          const resize =
                            (e.target as HTMLElement).closest("[data-resize]") !== null;
                          setDrag({
                            session: s,
                            fromLane: lane,
                            toLane: lane,
                            mode: resize ? "resize" : "move",
                            startY: e.clientY,
                            dy: 0,
                          });
                        }}
                      >
                        <span className="flex min-w-0 items-center gap-1">
                          <span className="truncate type-caption font-semibold">{s.teamName}</span>
                          <SessionMarks session={s} />
                        </span>
                        <span className="block truncate text-[11px] text-muted">
                          {formatClock(s.start, tz)} – {formatClock(s.end, tz)}
                        </span>
                        {s.canEdit ? (
                          <div aria-hidden className="agenda__resize-handle" data-resize />
                        ) : null}
                      </div>
                    );
                  })}
                {drag && previewFor && target ? (
                  <div
                    aria-hidden
                    className="agenda__drop-preview"
                    style={{
                      top: topOf(previewFor.start),
                      height: Math.max(20, topOf(previewFor.end) - topOf(previewFor.start)),
                      borderColor:
                        previewSeverity === "block"
                          ? "var(--color-danger)"
                          : previewSeverity === "warn"
                            ? "var(--color-warning)"
                            : colorOf(drag.session.sportKey),
                      opacity: 0.9,
                    }}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
      <DragHint hint={hint} />
    </div>
  );
}
