import type { BoardSession, ScheduleBoard } from "@academorix/api";
import { sport, type FreeBusyBlock, type SportKey } from "@academorix/domain";
import { ArrowsRotateRight, CircleExclamation, TriangleExclamation } from "@gravity-ui/icons";
import { Agenda, type AgendaEventType, type UseAgendaReturn } from "@heroui-pro/react/agenda";
import { now as nowIn, type CalendarDate } from "@internationalized/date";
import { useEffect, useState } from "react";

import { useT } from "@/lib/i18n";

import { programmeColor, programmeOf } from "../programme";
import { formatClock, toWall } from "./time";

/*
 * Day / week / month on HeroUI Pro's Agenda, used as-is: its drag-to-move, resize,
 * create-by-drag and all-day row. We supply the event body (team, time, series +
 * conflict marks), the busy overlay for a filtered coach, and the "now" line: Pro's
 * `CurrentTimeIndicator` reads the browser's clock, but the grid is in academy time
 * (`board.timeZone`), so a viewer abroad would see the line at the wrong hour.
 */

/** The programme colour of a session's sport (theme tokens): calendar blocks, stripes, dots only. */
export const colorOf = (sportKey: string) => programmeColor(programmeOf(sportKey as SportKey));

export function toAgendaEvents(board: ScheduleBoard): AgendaEventType[] {
  return board.sessions
    .filter((s) => s.status !== "cancelled")
    .map((s) => ({
      id: s.eventId,
      title: s.title,
      start: toWall(s.start, board.timeZone),
      end: toWall(s.end, board.timeZone),
      color: colorOf(s.sportKey),
      isReadOnly: !s.canEdit,
      status: s.rsvp.pending > 0 && s.rsvp.confirmed === 0 ? "unconfirmed" : "confirmed",
    }));
}

export function SessionMarks({ session }: { session: BoardSession }) {
  const t = useT();
  const block = session.conflicts.some((c) => c.severity === "block");
  const warn = !block && session.conflicts.length > 0;
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5">
      {session.series ? (
        <ArrowsRotateRight aria-label={session.series.label} className="size-3 text-muted" />
      ) : null}
      {block ? (
        <CircleExclamation
          aria-label={t("console.ops.schedule.conflict", {
            message: session.conflicts[0]!.message,
          })}
          className="size-3.5 text-danger"
        />
      ) : warn ? (
        <TriangleExclamation
          aria-label={t("console.ops.schedule.warning", { message: session.conflicts[0]!.message })}
          className="size-3.5 text-warning"
        />
      ) : null}
    </span>
  );
}

/*
 * Text colours are theme tokens, never opacity or the sport colour: Pro paints an unconfirmed
 * event's text in its accent on a bare column (2.3–3.0:1 in light), and dimming by opacity drops
 * it further. `foreground` / `muted` reach AA on the 15% sport tint and on the page in both modes;
 * the dashed edge still says "unconfirmed".
 */
function EventBody({ session, timeZone }: { session: BoardSession; timeZone: string }) {
  return (
    <span className="flex h-full min-w-0 flex-col" data-session-id={session.eventId}>
      <span className="flex min-w-0 items-center gap-1">
        <span className="bidi-name truncate type-caption font-semibold text-foreground" dir="auto">
          {session.teamName}
        </span>
        <SessionMarks session={session} />
      </span>
      <span className="bidi-name truncate text-[11px] text-muted" dir="auto">
        {formatClock(session.start, timeZone)} · {sport(session.sportKey).name} · {session.venue}
      </span>
    </span>
  );
}

function BusyBlocks({
  day,
  blocks,
  board,
  startHour,
  slotDuration,
}: {
  day: CalendarDate;
  blocks: readonly FreeBusyBlock[];
  board: ScheduleBoard;
  startHour: number;
  slotDuration: number;
}) {
  const t = useT();
  return (
    <>
      {blocks.map((b) => {
        const s = toWall(b.start, board.timeZone);
        const e = toWall(b.end, board.timeZone);
        if (s.year !== day.year || s.month !== day.month || s.day !== day.day) return null;
        const from = (s.hour - startHour) * 60 + s.minute;
        const mins = Math.max(15, (e.hour - s.hour) * 60 + (e.minute - s.minute));
        if (from + mins <= 0) return null;
        return (
          <div
            key={`${b.staffId}-${b.start}`}
            aria-label={t("console.ops.schedule.busyOwnCalendar", {
              from: formatClock(b.start, board.timeZone),
              to: formatClock(b.end, board.timeZone),
            })}
            className="pointer-events-none absolute inset-x-0.5 z-[5] rounded-surface border border-dashed border-separator text-[10px] text-muted"
            role="img"
            style={{
              top: `calc(var(--agenda-slot-height) * ${Math.max(0, from) / slotDuration})`,
              height: `calc(var(--agenda-slot-height) * ${mins / slotDuration})`,
              background:
                "repeating-linear-gradient(135deg, color-mix(in oklab, var(--muted) 14%, transparent) 0 6px, transparent 6px 12px)",
            }}
          >
            <span className="px-1">{t("console.ops.schedule.busy")}</span>
          </div>
        );
      })}
    </>
  );
}

/**
 * The current-time line in ACADEMY time (`timeZone`), on Pro's own indicator styles.
 * Hidden outside the grid's hours; the bright segment marks today's column (academy date).
 */
export function AcademyNowLine({
  agenda,
  timeZone,
}: {
  agenda: UseAgendaReturn;
  timeZone: string;
}) {
  const t = useT();
  const [wall, setWall] = useState(() => nowIn(timeZone));
  useEffect(() => {
    const tick = () => setWall(nowIn(timeZone));
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, [timeZone]);
  const minutes = wall.hour * 60 + wall.minute;
  const start = agenda.startHour * 60;
  if (minutes < start || minutes > agenda.endHour * 60) return null;
  const today = agenda.visibleDays.findIndex(
    (d) => d.year === wall.year && d.month === wall.month && d.day === wall.day,
  );
  const cols = agenda.visibleDays.length;
  const label = formatClock(wall.toDate().toISOString(), timeZone);
  return (
    <div
      className="agenda__current-time-indicator"
      data-slot="agenda-current-time-indicator"
      data-testid="academy-now-line"
      data-time-zone={timeZone}
      style={{
        top: `calc(var(--agenda-slot-height) * ${(minutes - start) / agenda.slotDuration})`,
      }}
    >
      <div className="agenda__current-time-label-wrap">
        <span
          className="agenda__current-time-label"
          data-slot="agenda-current-time-label"
          title={t("console.ops.schedule.academyTime", { timeZone })}
        >
          <bdi>{label}</bdi>
        </span>
      </div>
      {today >= 0 ? (
        <div className="agenda__current-time-track" data-slot="agenda-current-time-line">
          <div className="agenda__current-time-line--faded" />
          <div
            className="agenda__current-time-line--active"
            style={{ insetInlineStart: `${(today / cols) * 100}%`, width: `${100 / cols}%` }}
          />
        </div>
      ) : null}
    </div>
  );
}

export function AgendaBoard({
  agenda,
  board,
  busy,
  className,
}: {
  agenda: UseAgendaReturn;
  board: ScheduleBoard;
  /** Busy blocks to overlay (a filtered coach's synced calendar). */
  busy: readonly FreeBusyBlock[];
  className?: string;
}) {
  const t = useT();
  const byId = new Map(board.sessions.map((s) => [s.eventId as string, s]));
  return (
    <Agenda {...agenda} aria-label={t("console.ops.schedule.title")} className={className}>
      <Agenda.Body>
        {agenda.view === "month" ? (
          <Agenda.MonthGrid>
            {agenda.visibleWeeks.map((week) => (
              <Agenda.MonthRow key={week[0]!.toString()}>
                {week.map((day) => (
                  <Agenda.MonthCell key={day.toString()} date={day} maxEvents={3}>
                    {agenda.getPerCellEvents(day, week).map((e) => {
                      const s = byId.get(e.id);
                      return (
                        <Agenda.MonthEvent key={e.id} event={e}>
                          {/* Pro paints month text in the sport colour (2.4–3.5:1 in light):
                              tokens here, like the week board's EventBody. */}
                          {s ? (
                            <span
                              className="flex min-w-0 items-center gap-1 text-foreground"
                              data-session-id={s.eventId}
                            >
                              <span className="type-data shrink-0 text-muted">
                                {formatClock(s.start, board.timeZone)}
                              </span>
                              <span className="bidi-name truncate" dir="auto">
                                {s.teamName}
                              </span>
                              <SessionMarks session={s} />
                            </span>
                          ) : (
                            <span className="text-foreground">{e.title}</span>
                          )}
                        </Agenda.MonthEvent>
                      );
                    })}
                  </Agenda.MonthCell>
                ))}
              </Agenda.MonthRow>
            ))}
          </Agenda.MonthGrid>
        ) : (
          <>
            <Agenda.WeekHeader />
            {/* The hours scroll: keyboard users reach the region to scroll it (axe). */}
            <Agenda.TimeGrid
              aria-label={t("console.ops.schedule.title")}
              role="region"
              tabIndex={0}
            >
              {agenda.visibleDays.map((day) => (
                <Agenda.DayColumn key={day.toString()} date={day}>
                  <BusyBlocks
                    blocks={busy}
                    board={board}
                    day={day}
                    slotDuration={agenda.slotDuration}
                    startHour={agenda.startHour}
                  />
                  {agenda.getEventsForDay(day).map((e) => {
                    const s = byId.get(e.id);
                    return (
                      <Agenda.Event key={e.id} event={e}>
                        {s ? <EventBody session={s} timeZone={board.timeZone} /> : undefined}
                      </Agenda.Event>
                    );
                  })}
                </Agenda.DayColumn>
              ))}
              <AcademyNowLine agenda={agenda} timeZone={board.timeZone} />
            </Agenda.TimeGrid>
          </>
        )}
      </Agenda.Body>
    </Agenda>
  );
}
