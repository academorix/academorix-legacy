import type { PublicScheduleSection } from "@academorix/domain";

import { liveItems } from "@/lib/v2-view";

import type { SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { SecHead, Section, Unavailable } from "../kit";
import { pageHref, previewOf, words } from "../live/links";
import { sectionWeek, WeekGrid, weekRange } from "../live/timetable";

/*
 * The timetable (canvas SiteTimetable, SiteTimetablePhone, SiteHome "This week"): the weekly
 * times of the groups the academy chose, as the week around today in the academy's own order and
 * time zone. On the home page, when another page holds the timetable, a "Full timetable" link.
 * No group with a weekly time: "Ask us for this term's training times". No live data: the "not
 * available" line. Branch and sport filters wait for the branch and sport of each group in the
 * live data (a backend gap).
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
  const items = liveItems(ctx.live, s.id);
  const timed = (items ?? []).filter((i) => (i.slots ?? []).length > 0);
  const all = previewOf(ctx, "schedule");
  const { days } = sectionWeek(ctx, s.weekStart);
  return (
    <Section ctx={ctx} s={s}>
      <SecHead
        ctx={ctx}
        end={
          all && timed.length ? (
            <a className="st-link" href={pageHref(ctx, all)}>
              {w.fullTimetable}
              <Ic name="arrow" size={16} />
            </a>
          ) : null
        }
        first={first}
        title={s.title}
      />
      {items === null ? (
        <Unavailable ctx={ctx} />
      ) : !timed.length ? (
        <p className="st-unavail">
          <Ic name="info" size={18} />
          <span>{ctx.v2.scheduleNone}</span>
        </p>
      ) : (
        <>
          <p className="st-count st-lrange">{weekRange(ctx, days)}</p>
          <WeekGrid ctx={ctx} items={timed} sectionId={s.id} weekStart={s.weekStart} />
        </>
      )}
    </Section>
  );
}
