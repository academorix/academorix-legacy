import type { PublicScheduleSection } from "@academorix/domain";
import type { ReactNode } from "react";

import { fill, plural } from "@/src/functions/words.function";
import { liveItems } from "@/src/functions/v2-view.function";

import type { SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { SecHead, Section, SiteNavLink, Unavailable } from "../kit";
import { branchGroup, FilterBar, NoMatch, runDays, sportGroup } from "../live/filters";
import { branchesOf, inChosenBranch, pageHref, previewOf, words } from "../live/links";
import { listView, matches, readFilter } from "../live/model";
import { inSiteOrder, sportsOf } from "../live/sport";
import {
  sectionWeek,
  ViewSwitch,
  WeekGrid,
  weekRange,
  weekSessions,
  weekStartText,
} from "../live/timetable";

/*
 * The timetable (canvas SiteTimetable, SiteTimetablePhone, SiteHome "This week", SiteGenStates):
 * the weekly times of the groups the academy chose, as the week around today in the academy's
 * own order and time zone, each block in its sport's colour with the sport and the branch.
 *
 *   - Full timetable: branch and sport filters (query parameters read on the server, each row
 *     only when it splits the list), "Week of Saturday 14 November · 19 sessions", and the
 *     "no match" state with where the sport does run and "Clear filters". Beside the heading, on
 *     a desktop, "Show as a list" (`?view=list`) draws the week as a list and "Show the week" back.
 *   - Home preview (another page holds the timetable): the week's dates and "Full timetable".
 *
 * No group with a weekly time: "Ask us for this term's training times". No live data: the "not
 * available" line.
 */
export function ScheduleSection({
  s,
  ctx,
  first,
}: {
  s: PublicScheduleSection;
  ctx: SiteCtx;
  first: boolean;
}) {
  const w = words(ctx);
  const c = ctx.words.content;
  const items = liveItems(ctx.live, s.id);
  const timed = (items ?? []).filter((i) => (i.slots ?? []).length > 0);
  const all = previewOf(ctx, "schedule");
  const { days } = sectionWeek(ctx, s.weekStart);
  const headWith = (end: ReactNode) => (
    <SecHead ctx={ctx} end={end} first={first} title={s.title} />
  );
  const head = headWith(
    all && timed.length ? (
      <SiteNavLink ctx={ctx} className="st-link" href={pageHref(ctx, all)}>
        {w.fullTimetable}
        <Ic name="arrow" size={16} />
      </SiteNavLink>
    ) : null,
  );
  if (items === null || !timed.length)
    return (
      <Section ctx={ctx} s={s}>
        {head}
        {items === null ? (
          <Unavailable ctx={ctx} />
        ) : (
          <p className="st-unavail">
            <Ic name="info" size={18} />
            <span>{ctx.v2.scheduleNone}</span>
          </p>
        )}
      </Section>
    );
  if (all)
    return (
      <Section ctx={ctx} s={s}>
        {head}
        <p className="st-count st-lrange">{weekRange(ctx, days)}</p>
        <WeekGrid
          ctx={ctx}
          items={inChosenBranch(ctx, timed)}
          sectionId={s.id}
          weekStart={s.weekStart}
        />
      </Section>
    );

  const sports = inSiteOrder(ctx, sportsOf(timed));
  const branches = branchesOf(ctx, timed);
  const f = readFilter(ctx.query, {
    sports: new Set(sports),
    branches: new Set(branches.map((b) => b.key)),
  });
  const shown = timed.filter((i) => matches(i, f));
  const sportOnly = timed.filter((i) => matches(i, { ...f, branch: null }));
  const n = weekSessions(shown);
  return (
    <Section ctx={ctx} s={s}>
      {shown.length ? headWith(<ViewSwitch ctx={ctx} />) : head}
      {shown.length ? (
        <FilterBar
          ctx={ctx}
          groups={[branchGroup(ctx, branches, f), sportGroup(ctx, sports, f)]}
          sectionId={s.id}
          sheet
        />
      ) : null}
      {shown.length ? (
        <>
          <p className="st-count st-lrange">
            {fill(
              c.weekOf,
              {
                date: weekStartText(ctx, days),
                sessions: plural(ctx.locale, c.sessions, n),
              },
              ctx.locale,
            )}
          </p>
          <WeekGrid
            full
            ctx={ctx}
            items={shown}
            list={listView(ctx.query)}
            sectionId={s.id}
            weekStart={s.weekStart}
          />
        </>
      ) : (
        <NoMatch
          branchName={branches.find((b) => b.key === f.branch)?.label ?? null}
          ctx={ctx}
          days={runDays(ctx, sportOnly)}
          f={f}
          runsAt={branchesOf(ctx, sportOnly).map((b) => b.label)}
          sectionId={s.id}
        />
      )}
    </Section>
  );
}
