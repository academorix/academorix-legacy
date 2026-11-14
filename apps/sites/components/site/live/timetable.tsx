import type { SiteLiveItem, SiteWeekStart } from "@academorix/domain";

import { timeText } from "@/lib/v2-view";

import { t, type SiteCtx } from "../ctx";
import { generatedHref, generatedIndex, words } from "./links";
import { agesOf } from "./programme-card";
import { dayRows, wallNow, weekAround } from "./model";

/*
 * The timetable (canvas SiteTimetable, SiteTimetablePhone, SiteSectionsLive): the academy's week
 * around today, one column per day with its groups in time order, Rest on a day with nothing.
 * One markup for both widths: on a desktop the days stand side by side as the week grid; on a
 * phone they stack as the day list, with a row of day links (the day picker) to jump to a day.
 * Each day is a heading with a list, so a screen reader walks the week day by day. A group links
 * to its generated programme page when it has one; times are the academy's wall clock.
 */

const dayDate = (iso: string, locale: SiteCtx["locale"], o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale, { ...o, timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));

/** "14 to 20 November" as the visited language writes a range of dates. */
export function weekRange(ctx: SiteCtx, week: { date: string }[]): string {
  const a = new Date(`${week[0]!.date}T12:00:00Z`);
  const b = new Date(`${week[week.length - 1]!.date}T12:00:00Z`);
  return new Intl.DateTimeFormat(ctx.locale, {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).formatRange(a, b);
}

/** The week for a section: its seven days with dates, today marked. */
export function sectionWeek(ctx: SiteCtx, weekStart: SiteWeekStart | undefined) {
  const today = wallNow(ctx.now, ctx.live?.timeZone ?? "UTC");
  return { today, days: weekAround(today, weekStart) };
}

export function WeekGrid({
  ctx,
  sectionId,
  items,
  weekStart,
}: {
  ctx: SiteCtx;
  sectionId: string;
  items: readonly SiteLiveItem[];
  weekStart: SiteWeekStart | undefined;
}) {
  const w = words(ctx);
  const { today, days } = sectionWeek(ctx, weekStart);
  // The same group in a programmes section: its ages and its generated page.
  const programmes = generatedIndex(ctx, "programme");
  const label = (i: SiteLiveItem) => t(ctx, i.label);
  const dayId = (d: number) => `ld-${sectionId}-${d}`;
  return (
    <>
      <nav aria-label={w.pickDay} className="st-daypick st-lpick">
        {days.map((d) => {
          const on = d.date === today.date;
          return (
            <a
              aria-current={on ? "date" : undefined}
              className={on ? "on" : undefined}
              href={`#${dayId(d.weekday)}`}
              key={d.weekday}
            >
              <small>{dayDate(d.date, ctx.locale, { weekday: "short" })}</small>
              {dayDate(d.date, ctx.locale, { day: "numeric" })}
            </a>
          );
        })}
      </nav>
      <div className="st-week st-lweek">
        {days.map((d) => {
          const rows = dayRows(items, d.weekday, label);
          const on = d.date === today.date;
          return (
            <section
              aria-labelledby={`${dayId(d.weekday)}-h`}
              className="st-lday"
              id={dayId(d.weekday)}
              key={d.weekday}
            >
              <h3 className={on ? "st-week-h st-today" : "st-week-h"} id={`${dayId(d.weekday)}-h`}>
                {dayDate(d.date, ctx.locale, { weekday: "long" })}
                <small>
                  {dayDate(d.date, ctx.locale, { day: "numeric", month: "short" })}
                  {on ? ` · ${w.today}` : null}
                </small>
              </h3>
              {rows.length ? (
                <ul className="st-week-c">
                  {rows.map((r) => {
                    const prog = programmes.get(r.item.key);
                    const ages = prog ? agesOf(ctx, prog) : "";
                    const body = (
                      <>
                        <span className="st-tnum">
                          {timeText(r.start, ctx.locale)}–{timeText(r.end, ctx.locale)}
                        </span>
                        <b>{label(r.item)}</b>
                        {ages ? <span className="st-muted">{ages}</span> : null}
                      </>
                    );
                    return (
                      <li key={`${r.item.key}-${r.start}`}>
                        {prog ? (
                          <a className="st-slot" href={generatedHref(ctx, "programme", r.item.key)}>
                            {body}
                          </a>
                        ) : (
                          <span className="st-slot">{body}</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="st-slot-rest">{ctx.v2.rest}</p>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
