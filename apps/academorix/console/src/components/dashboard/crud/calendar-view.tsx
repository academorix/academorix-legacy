import { ChevronLeft, ChevronRight } from "@gravity-ui/icons";
import { Agenda, useAgenda } from "@heroui-pro/react/agenda";
import { Button } from "@heroui/react";
import { CalendarDateTime, parseDate, today, type CalendarDate } from "@internationalized/date";
import { useMemo, useState } from "react";
import { I18nProvider as AriaI18nProvider } from "react-aria-components";

import { usePreferences } from "@/components/platform";
import { resolveWeekStart } from "@/components/platform/preferences-model";
import { useI18n } from "@/components/i18n/i18n";

import { ViewSegment } from "../layout";
import { weekStartLocale } from "../schedule/week-model";
import { openingDay, placeByDate, type CalendarMode } from "./list-layouts";
import type { CalendarLayout } from "./types";

/**
 * A list as a calendar (R1-34): each row on the day of the date field the list names, by month
 * or by week, on HeroUI Pro's Agenda (read-only: rows are not dragged to a new date). Pressing a
 * row opens it. Rows without a date are counted under the grid, never dropped silently.
 */
export function CalendarView<T extends object>({
  rows,
  calendar,
  getRowId,
  ariaLabel,
  onOpen,
}: {
  rows: readonly T[];
  calendar: CalendarLayout<T>;
  getRowId: (row: T) => string;
  ariaLabel: string;
  onOpen?: (row: T) => void;
}) {
  const { formatLocale } = useI18n();
  const { prefs } = usePreferences();
  const locale = weekStartLocale(formatLocale, resolveWeekStart(prefs.weekStart, null));
  return (
    <AriaI18nProvider locale={locale}>
      <CalendarBody
        ariaLabel={ariaLabel}
        calendar={calendar}
        getRowId={getRowId}
        rows={rows}
        onOpen={onOpen}
      />
    </AriaI18nProvider>
  );
}

function CalendarBody<T extends object>({
  rows,
  calendar,
  getRowId,
  ariaLabel,
  onOpen,
}: {
  rows: readonly T[];
  calendar: CalendarLayout<T>;
  getRowId: (row: T) => string;
  ariaLabel: string;
  onOpen?: (row: T) => void;
}) {
  const { t } = useI18n();
  const [mode, setMode] = useState<CalendarMode>("month");
  const { placed, unplaced } = useMemo(
    () => placeByDate(rows, calendar.dateOf),
    [rows, calendar.dateOf],
  );
  const now = today("UTC");
  const [date, setDate] = useState<CalendarDate>(() =>
    parseDate(
      openingDay(
        placed.map((p) => p.day),
        now.toString(),
      ),
    ),
  );
  const byId = useMemo(() => new Map(rows.map((r) => [getRowId(r), r])), [rows, getRowId]);
  const events = useMemo(
    () =>
      placed.map(({ row, day }) => {
        const d = parseDate(day);
        return {
          id: getRowId(row),
          title: calendar.title(row),
          start: new CalendarDateTime(d.year, d.month, d.day, 9),
          end: new CalendarDateTime(d.year, d.month, d.day, 10),
          isReadOnly: true,
        };
      }),
    [placed, getRowId, calendar],
  );
  const agenda = useAgenda({
    events,
    view: mode,
    onViewChange: (v) => setMode(v === "month" ? "month" : "week"),
    date,
    onDateChange: setDate,
    selectedEventId: null,
    onEventSelect: (id) => {
      const row = id ? byId.get(id) : undefined;
      if (row && onOpen) onOpen(row);
    },
  });
  const label = t("console.lists.r134.calendarLabel", { list: ariaLabel });
  const body = (list: typeof events) =>
    list.map((e) => (
      <Agenda.MonthEvent key={e.id} event={e}>
        <span className="bidi-name truncate text-foreground" dir="auto">
          {e.title}
        </span>
      </Agenda.MonthEvent>
    ));

  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button
            isIconOnly
            aria-label={t("console.lists.r134.previous")}
            size="sm"
            variant="ghost"
            onPress={agenda.goToPrevious}
          >
            <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
          </Button>
          <Button size="sm" variant="secondary" onPress={agenda.goToToday}>
            {t("console.lists.r134.today")}
          </Button>
          <Button
            isIconOnly
            aria-label={t("console.lists.r134.next")}
            size="sm"
            variant="ghost"
            onPress={agenda.goToNext}
          >
            <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
          </Button>
          <h2 className="type-h4 ms-2" aria-live="polite">
            {agenda.heading}
          </h2>
        </div>
        <ViewSegment<CalendarMode>
          ariaLabel={t("console.lists.r134.calendarRange")}
          options={[
            { id: "week", label: t("console.lists.r134.week") },
            { id: "month", label: t("console.lists.r134.month") },
          ]}
          value={mode}
          onChange={setMode}
        />
      </div>
      <Agenda {...agenda} aria-label={label} className="h-[min(60vh,640px)]">
        <Agenda.Body>
          {mode === "month" ? (
            <Agenda.MonthGrid>
              {agenda.visibleWeeks.map((week) => (
                <Agenda.MonthRow key={week[0]!.toString()}>
                  {week.map((day) => (
                    <Agenda.MonthCell
                      key={day.toString()}
                      date={day}
                      maxEvents={3}
                      moreLabel={(count) => t("console.lists.r134.more", { count })}
                    >
                      {body(agenda.getPerCellEvents(day, week) as typeof events)}
                    </Agenda.MonthCell>
                  ))}
                </Agenda.MonthRow>
              ))}
            </Agenda.MonthGrid>
          ) : (
            <>
              <Agenda.WeekHeader />
              <Agenda.MonthRow>
                {agenda.visibleDays.map((day) => (
                  <Agenda.MonthCell
                    key={day.toString()}
                    date={day}
                    maxEvents={50}
                    moreLabel={(count) => t("console.lists.r134.more", { count })}
                  >
                    {body(agenda.getAllEventsForDay(day) as typeof events)}
                  </Agenda.MonthCell>
                ))}
              </Agenda.MonthRow>
            </>
          )}
        </Agenda.Body>
      </Agenda>
      {unplaced > 0 ? (
        <p className="type-small text-muted">
          {t("console.lists.r134.unplaced", { count: unplaced })}
        </p>
      ) : null}
    </div>
  );
}
