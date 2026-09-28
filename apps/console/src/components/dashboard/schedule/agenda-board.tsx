import type { BoardSession, ScheduleBoard } from "@academorix/api";
import type { FreeBusyBlock } from "@academorix/domain";
import { ArrowsRotateRight, CircleExclamation, TriangleExclamation } from "@gravity-ui/icons";
import { Agenda, type AgendaEventType, type UseAgendaReturn } from "@heroui-pro/react/agenda";
import type { CalendarDate } from "@internationalized/date";

import { formatClock, toWall } from "./time";

/*
 * Day / week / month on HeroUI Pro's Agenda, used as-is: its drag-to-move, resize,
 * create-by-drag, all-day row and current-time line. We only supply the event body
 * (team, time, series + conflict marks) and the busy overlay for a filtered coach.
 */

export const SPORT_COLOR: Readonly<Record<string, string>> = {
  football: "oklch(0.62 0.16 150)",
  swimming: "oklch(0.6 0.15 240)",
  tennis: "oklch(0.68 0.15 70)",
  basketball: "oklch(0.64 0.18 40)",
};
export const colorOf = (sportKey: string) => SPORT_COLOR[sportKey] ?? "oklch(0.6 0.17 300)";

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
  const block = session.conflicts.some((c) => c.severity === "block");
  const warn = !block && session.conflicts.length > 0;
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5">
      {session.series ? (
        <ArrowsRotateRight aria-label={session.series.label} className="size-3 opacity-70" />
      ) : null}
      {block ? (
        <CircleExclamation
          aria-label={`Conflict: ${session.conflicts[0]!.message}`}
          className="size-3.5 text-danger"
        />
      ) : warn ? (
        <TriangleExclamation
          aria-label={`Warning: ${session.conflicts[0]!.message}`}
          className="size-3.5 text-warning"
        />
      ) : null}
    </span>
  );
}

function EventBody({ session, timeZone }: { session: BoardSession; timeZone: string }) {
  return (
    <span className="flex h-full min-w-0 flex-col" data-session-id={session.eventId}>
      <span className="flex min-w-0 items-center gap-1">
        <span className="truncate text-xs font-semibold">{session.teamName}</span>
        <SessionMarks session={session} />
      </span>
      <span className="truncate text-[11px] opacity-80">
        {formatClock(session.start, timeZone)} · {session.venue}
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
            aria-label={`Busy on their own calendar ${formatClock(b.start, board.timeZone)}–${formatClock(b.end, board.timeZone)}`}
            className="pointer-events-none absolute inset-x-0.5 z-[5] rounded-md border border-dashed border-separator text-[10px] text-muted"
            role="img"
            style={{
              top: `calc(var(--agenda-slot-height) * ${Math.max(0, from) / slotDuration})`,
              height: `calc(var(--agenda-slot-height) * ${mins / slotDuration})`,
              background:
                "repeating-linear-gradient(135deg, color-mix(in oklab, var(--muted) 14%, transparent) 0 6px, transparent 6px 12px)",
            }}
          >
            <span className="px-1">Busy</span>
          </div>
        );
      })}
    </>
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
  const byId = new Map(board.sessions.map((s) => [s.eventId as string, s]));
  return (
    <Agenda {...agenda} aria-label="Schedule" className={className}>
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
                          {s ? (
                            <span
                              className="flex min-w-0 items-center gap-1"
                              data-session-id={s.eventId}
                            >
                              <span className="type-data shrink-0 opacity-70">
                                {formatClock(s.start, board.timeZone)}
                              </span>
                              <span className="truncate">{s.teamName}</span>
                              <SessionMarks session={s} />
                            </span>
                          ) : (
                            e.title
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
            <Agenda.TimeGrid>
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
              <Agenda.CurrentTimeIndicator />
            </Agenda.TimeGrid>
          </>
        )}
      </Agenda.Body>
    </Agenda>
  );
}
