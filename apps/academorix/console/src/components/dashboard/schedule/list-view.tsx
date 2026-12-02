import { EmptyState } from "@/components/platform/empty-state";
import type { BoardSession, ScheduleBoard } from "@academorix/api";
import { localDateOf } from "@academorix/domain";
import { Card } from "@heroui/react";
import { clsx } from "clsx";

import { useT } from "@/components/i18n/i18n";

import { colorOf, SessionMarks } from "./agenda-board";
import { formatClockRange, formatDay } from "./time";
import { Mark } from "@/components/platform/mark";

/** The narrow-screen view: sessions grouped by academy-local day. */
export function ListView({
  board,
  sessions,
  selectedId,
  onSelect,
}: {
  board: ScheduleBoard;
  sessions: readonly BoardSession[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const t = useT();
  const tz = board.timeZone;
  const days = new Map<string, BoardSession[]>();
  for (const s of [...sessions].sort((a, b) => a.start.localeCompare(b.start))) {
    const k = localDateOf(s.start, tz);
    days.set(k, [...(days.get(k) ?? []), s]);
  }
  const coachName = (id: string) =>
    board.coaches.find((c) => c.staffId === id)?.name.split(" ")[0] ?? "";
  if (days.size === 0)
    return (
      <Card className="p-0">
        <EmptyState
          illustration="empty-schedule"
          title={t("console.ops.schedule.emptyRange")}
          why={t("console.ops.schedule.emptyRangeWhy")}
        />
      </Card>
    );
  return (
    <ol aria-label={t("console.ops.schedule.byDay")} className="space-y-3">
      {[...days].map(([day, items]) => (
        <li key={day}>
          <Card className="gap-0 p-0">
            <h2 className="type-h3 px-4 pt-3 pb-1">{formatDay(items[0]!.start, tz)}</h2>
            <ul className="divide-y divide-separator px-2 pb-2">
              {items.map((s) => (
                <li key={s.eventId}>
                  <button
                    aria-current={selectedId === s.eventId || undefined}
                    className={clsx(
                      "group flex w-full items-start gap-3 rounded-control px-2 py-2.5 text-start hover:bg-surface-row-hover focus-visible:outline-2 focus-visible:outline-focus",
                      selectedId === s.eventId && "bg-accent-soft",
                      s.status === "cancelled" && "opacity-60",
                    )}
                    type="button"
                    onClick={() => onSelect(s.eventId)}
                  >
                    <Mark
                      className="mt-1 h-9 w-1 shrink-0"
                      style={{ background: colorOf(s.sportKey) }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate font-medium group-aria-[current=true]:font-semibold">
                          {s.teamName}
                        </span>
                        <SessionMarks session={s} />
                        {s.status === "cancelled" ? (
                          <span className="type-caption text-danger">
                            {t("console.ops.schedule.cancelled")}
                          </span>
                        ) : null}
                      </span>
                      <span className="type-data block type-small text-muted">
                        {formatClockRange(s.start, s.end, tz)} · {s.venue}
                      </span>
                      <span className="block truncate type-caption text-muted">
                        {s.title}
                        {s.series ? ` · ${s.series.label}` : ""}
                        {s.coachStaffIds.length
                          ? ` · ${s.coachStaffIds.map(coachName).join(", ")}`
                          : ""}
                      </span>
                      {s.conflicts[0] ? (
                        <span
                          className={clsx(
                            "mt-0.5 block type-caption",
                            s.conflicts[0].severity === "block" ? "text-danger" : "text-warning",
                          )}
                        >
                          {s.conflicts[0].message}
                        </span>
                      ) : null}
                    </span>
                    <span
                      className="type-data shrink-0 type-caption text-muted"
                      aria-label={t("console.ops.schedule.rsvpConfirmed", {
                        confirmed: s.rsvp.confirmed,
                        total: s.rsvp.total,
                      })}
                    >
                      {s.rsvp.confirmed}/{s.rsvp.total}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        </li>
      ))}
    </ol>
  );
}
