import type { SiteLiveItem, SiteWeekStart } from "@academorix/domain";

import { fill } from "@/src/functions/words.function";
import { clockSpan, timeText } from "@/src/functions/v2-view.function";

import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { generatedHref, generatedIndex, words } from "./links";
import { hrefIn, SiteNavLink, sportName } from "../kit";
import { agesOf, branchName } from "./programme-card";
import { sportClass } from "./sport";
import { DAY_PARAMS, dayOf, dayRows, filterHref, listView, wallNow, weekAround } from "./model";
import { siteDate, siteDateRange, sitePlural } from "@/src/functions/intl.function";

/*
 * The timetable (canvas SiteTimetable, SiteTimetablePhone, SiteSectionsLive): the academy's week
 * around today, one column per day with its groups in time order, Rest on a day with nothing.
 * One markup for both widths: on a desktop the days stand side by side as the week grid; on a
 * phone it is the day list of one day, with a row of day links (the day picker, `?day=`) to pick
 * another and, on the full timetable, Previous and Next day links.
 * Each day is a heading with a list, so a screen reader walks the week day by day. A block carries
 * its sport's kind colour (`p-team` …, from the registry; the accent stays the academy's) and says
 * the sport and the branch. A group links to its generated programme page when it has one; times
 * are the academy's wall clock.
 * On the full timetable a desktop visitor can switch the week grid to a list ("Show as a list",
 * `?view=list`, a plain link read on the server): the days one under another, each group a row with
 * its time, as the phone's day list draws them, but the whole week.
 */

/** The day head's count words by plural rule. */
const GROUPS = {
  zero: "groupsZero",
  one: "groupsOne",
  two: "groupsTwo",
  few: "groupsFew",
  many: "groupsMany",
  other: "groupsOther",
} as const satisfies Record<Intl.LDMLPluralRule, string>;

const dayDate = (iso: string, locale: SiteCtx["locale"], o: Intl.DateTimeFormatOptions) =>
  siteDate(locale, new Date(`${iso}T12:00:00Z`), { ...o, timeZone: "UTC" });

/** "14 to 20 November" as the visited language writes a range of dates. */
export function weekRange(ctx: SiteCtx, week: { date: string }[]): string {
  const a = new Date(`${week[0]!.date}T12:00:00Z`);
  const b = new Date(`${week[week.length - 1]!.date}T12:00:00Z`);
  return siteDateRange(ctx.locale, a, b, { day: "numeric", month: "long", timeZone: "UTC" });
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
  full = false,
  list = false,
}: {
  ctx: SiteCtx;
  sectionId: string;
  items: readonly SiteLiveItem[];
  weekStart: SiteWeekStart | undefined;
  /** The full timetable page: the phone's day also gets its Previous and Next day links. */
  full?: boolean;
  /** The desktop draws the week as a list (`?view=list`); the phone is a list already. */
  list?: boolean;
}) {
  const w = words(ctx);
  const { today, days } = sectionWeek(ctx, weekStart);
  // The same group in a programmes section: its ages and its generated page.
  const programmes = generatedIndex(ctx, "programme");
  const label = (i: SiteLiveItem) => t(ctx, i.label);
  const dayId = (d: number) => `ld-${sectionId}-${d}`;
  // A phone shows one day at a time (canvas SiteTimetablePhone, SiteHomePhone): the day the
  // address asks for (`?day=mon`, a plain link read on the server), else today. A desktop shows
  // the whole week and never draws the day links.
  const asked = dayOf(ctx.query);
  const pick = days.some((d) => d.weekday === asked) ? asked! : today.weekday;
  const at = days.findIndex((d) => d.weekday === pick);
  const pickId = `lp-${sectionId}`;
  const base = hrefIn(ctx, ctx.path);
  const dayHref = (weekday: number) =>
    filterHref(base, ctx.query, { day: DAY_PARAMS[weekday] }, pickId);
  const dayLink = (d: { weekday: number; date: string } | undefined, back: boolean) =>
    d ? (
      <SiteNavLink ctx={ctx} className="st-link" href={dayHref(d.weekday)} rel="nofollow">
        {back ? (
          <Ic className="dir">
            <path d="M19 12H6M11 7l-5 5 5 5" />
          </Ic>
        ) : null}
        {dayDate(d.date, ctx.locale, { weekday: "long" })}
        {back ? null : <Ic name="arrow" />}
      </SiteNavLink>
    ) : (
      <span />
    );
  const plural = { select: (n: number) => sitePlural(ctx.locale, n) };
  return (
    <>
      <nav aria-label={w.pickDay} className="st-daypick st-lpick" id={pickId}>
        {days.map((d) => {
          const on = d.weekday === pick;
          return (
            <SiteNavLink
              ctx={ctx}
              aria-current={on ? "true" : undefined}
              className={on ? "on" : undefined}
              data-selected={on ? "true" : undefined}
              href={dayHref(d.weekday)}
              key={d.weekday}
              rel="nofollow"
            >
              <small>{dayDate(d.date, ctx.locale, { weekday: "short" })}</small>
              {dayDate(d.date, ctx.locale, { day: "numeric" })}
            </SiteNavLink>
          );
        })}
      </nav>
      <div className={list ? "st-week st-lweek st-llist" : "st-week st-lweek"}>
        {days.map((d) => {
          const rows = dayRows(items, d.weekday, label);
          const on = d.date === today.date;
          const groups = new Set(rows.map((r) => r.item.key)).size;
          const count = fill(w[GROUPS[plural.select(groups)]], { n: groups }, ctx.locale);
          return (
            <section
              aria-labelledby={`${dayId(d.weekday)}-h`}
              className={d.weekday === pick ? "st-lday" : "st-lday st-lday-off"}
              id={dayId(d.weekday)}
              key={d.weekday}
            >
              <h3 className={on ? "st-week-h st-today" : "st-week-h"} id={`${dayId(d.weekday)}-h`}>
                {/* The desktop's column head ("Sat", "14 Nov · today"); the phone's day head
                    ("Saturday 14 November", "Today · 3 groups"). */}
                <span className="st-lday-de">
                  {dayDate(d.date, ctx.locale, { weekday: "short" })}
                  <small>
                    {dayDate(d.date, ctx.locale, { day: "numeric", month: "short" })}
                    {on ? ` · ${w.today}` : null}
                  </small>
                </span>
                <span className="st-lday-ph">
                  {dayDate(d.date, ctx.locale, { weekday: "long", day: "numeric", month: "long" })}
                </span>
                <span className="st-meta st-lday-ph">
                  {on ? `${w.todayLead} · ${count}` : count}
                </span>
              </h3>
              {rows.length ? (
                <ul className="st-week-c">
                  {rows.map((r) => {
                    const prog = programmes.get(r.item.key);
                    // "Football · Downtown Sports Park": the sport (registry) and the branch;
                    // the group's ages when neither is known.
                    const sport = (r.item.sports ?? []).map((k) => sportName(ctx, k)).find(Boolean);
                    const sub =
                      [sport, branchName(ctx, r.item.branch)].filter(Boolean).join(" · ") ||
                      (prog ? agesOf(ctx, prog) : "");
                    const cls = ["st-slot", sportClass(r.item.sports)].filter(Boolean).join(" ");
                    const start = timeText(r.start, ctx.locale);
                    const end = timeText(r.end, ctx.locale);
                    const body = (
                      <>
                        {/* One line on a desktop ("16:00 to 17:00"); on a phone the day list's
                            time column (canvas SiteTimetablePhone): the start, "to 17:00" under. */}
                        <span className="st-tnum">
                          <span className="st-slot-de">{clockSpan(start, end, ctx.locale)}</span>
                          <span className="st-slot-ps">{start}</span>
                          <small className="st-slot-ph">
                            {fill(w.until, { time: end }, ctx.locale)}
                          </small>
                        </span>
                        <span className="st-slot-b">
                          <b>{label(r.item)}</b>
                          {sub ? <span className="st-muted">{sub}</span> : null}
                        </span>
                        {prog ? <Ic className="st-slot-go" name="chevronEnd" size={18} /> : null}
                      </>
                    );
                    return (
                      <li key={`${r.item.key}-${r.start}`}>
                        {prog ? (
                          <SiteNavLink
                            ctx={ctx}
                            className={cls}
                            href={generatedHref(ctx, "programme", r.item.key)}
                          >
                            {body}
                          </SiteNavLink>
                        ) : (
                          <span className={cls}>{body}</span>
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
      {full ? (
        <nav aria-label={w.dayNav} className="row st-lnext">
          {dayLink(days[at - 1], true)}
          {dayLink(days[at + 1], false)}
        </nav>
      ) : null}
    </>
  );
}

/**
 * The full timetable's switch beside its heading (canvas SiteTimetable, desktop only): "Show as a
 * list" on the week grid, "Show the week" on the list. A plain link to the same page with `?view=`
 * changed, the filters kept, so the choice can be shared and Back undoes it.
 */
export function ViewSwitch({ ctx }: { ctx: SiteCtx }) {
  const w = words(ctx);
  const list = listView(ctx.query);
  return (
    <SiteNavLink
      ctx={ctx}
      className="st-btn st-btn-sm st-btn-ghost st-lview"
      href={filterHref(hrefIn(ctx, ctx.path), ctx.query, { view: list ? null : "list" })}
      rel="nofollow"
    >
      <Ic name={list ? "week" : "menu"} />
      {list ? w.showWeek : w.showList}
    </SiteNavLink>
  );
}

/** How many sessions these groups hold in a week (each weekly time once). */
export const weekSessions = (items: readonly SiteLiveItem[]) =>
  items.reduce((n, i) => n + (i.slots ?? []).length, 0);

/** "Saturday 14 November", the first day of the week in the visited language. */
export const weekStartText = (ctx: SiteCtx, week: { date: string }[]) =>
  dayDate(week[0]!.date, ctx.locale, { weekday: "long", day: "numeric", month: "long" });
