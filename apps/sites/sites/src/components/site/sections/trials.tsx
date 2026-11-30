import type {
  PublicTrialsSection,
  SiteLink as SiteLinkValue,
  SiteLiveItem,
} from "@academorix/domain";

import { fill } from "@/src/functions/words.function";
import { liveItems, timeText } from "@/src/functions/v2-view.function";

import { t, type SiteCtx } from "../ctx";
import { ExtLink } from "../ext";
import { Ic } from "../icons";
import { hrefIn, isOutbound, PlacesOpen, SecHead, Section, SiteNavLink, Unavailable } from "../kit";
import { branchGroup, FilterBar, NoMatch, runDays, sportGroup } from "../live/filters";
import { branchesOf, contactPage, inChosenBranch, pageHref, previewOf, words } from "../live/links";
import { isFiltered, matches, readFilter, upcomingTrials, wallNow } from "../live/model";
import { branchName } from "../live/programme-card";
import { inSiteOrder, sportsOf } from "../live/sport";
import { siteDate } from "@/src/functions/intl.function";

/*
 * Trial dates (canvas SiteSectionsLive, SiteHome, SiteBranch): each session still to come with its
 * date, time and the academy's place words; "Places open" and a Book button while it can be
 * booked (the academy's booking link: the trial flow it set), "Not open" otherwise. Never a count
 * of places. On the home page, when another page lists them all, three dates and a link there;
 * elsewhere sport and branch filters (query parameters, each row only when it splits the list)
 * with the "no match" state. None to come: the "no dates" line with the way to contact the academy.
 */

const PREVIEW = 3;

const dayOf = (wall: string, locale: SiteCtx["locale"], o: Intl.DateTimeFormatOptions) =>
  siteDate(locale, new Date(`${wall.slice(0, 10)}T12:00:00Z`), { ...o, timeZone: "UTC" });

/** One trial date as a row: date block, label, time and place, the booking state. */
export function TrialRow({
  ctx,
  item,
  booking,
  detail,
}: {
  ctx: SiteCtx;
  item: SiteLiveItem;
  booking: SiteLinkValue | null | undefined;
  /** Words after the time instead of the place (a branch's own page: the ages). */
  detail?: string;
}) {
  const w = words(ctx);
  const label = t(ctx, item.label);
  const start = item.startsAt!;
  const end = item.endsAt ?? start;
  const time = fill(
    ctx.words.content.timeRange,
    {
      start: timeText(start.slice(11, 16), ctx.locale),
      end: timeText(end.slice(11, 16), ctx.locale),
    },
    ctx.locale,
  );
  // The academy's place words, else the branch's public name.
  const place = detail ?? (t(ctx, item.place) || branchName(ctx, item.branch));
  const date = dayOf(start, ctx.locale, { weekday: "short", day: "numeric", month: "short" });
  const href = booking ? hrefIn(ctx, booking.href) : null;
  const out = href ? isOutbound(href) : false;
  return (
    <li className="st-trial">
      <span className="st-date">
        <small>{dayOf(start, ctx.locale, { weekday: "short" })}</small>
        <b>{dayOf(start, ctx.locale, { day: "numeric" })}</b>
        <small>{dayOf(start, ctx.locale, { month: "short" })}</small>
      </span>
      <div className="st-trial-b">
        <h3 className="st-h4">{label}</h3>
        <span className="st-meta">
          <time dateTime={start}>{time}</time>
          {place ? ` · ${place}` : null}
        </span>
      </div>
      {item.bookable ? (
        <>
          <PlacesOpen ctx={ctx} />
          {href ? (
            out ? (
              <ExtLink
                className="st-btn st-btn-sm st-btn-ghost"
                href={href}
                label={fill(w.bookOf, { name: label, date }, ctx.locale)}
                v2={ctx.v2}
              >
                {w.book}
              </ExtLink>
            ) : (
              <SiteNavLink
                ctx={ctx}
                aria-label={fill(w.bookOf, { name: label, date }, ctx.locale)}
                className="st-btn st-btn-sm st-btn-ghost"
                href={href}
              >
                {w.book}
              </SiteNavLink>
            )
          ) : null}
        </>
      ) : (
        <span className="st-meta">{w.notOpen}</span>
      )}
    </li>
  );
}

export function TrialsSection({
  s,
  ctx,
  first,
}: {
  s: PublicTrialsSection;
  ctx: SiteCtx;
  first: boolean;
}) {
  const w = words(ctx);
  const items = liveItems(ctx.live, s.id);
  const now = wallNow(ctx.now, ctx.live?.timeZone ?? "UTC");
  const upcoming = items ? upcomingTrials(items, now.wall) : [];
  const all = previewOf(ctx, "trials");
  // The full list filters by sport and branch (query parameters read on the server).
  const sports = all ? [] : inSiteOrder(ctx, sportsOf(upcoming));
  const branches = all ? [] : branchesOf(ctx, upcoming);
  const f = readFilter(all ? undefined : ctx.query, {
    sports: new Set(sports),
    branches: new Set(branches.map((b) => b.key)),
  });
  const coming = upcoming.filter((i) => matches(i, f));
  const sportOnly = upcoming.filter((i) => matches(i, { ...f, branch: null }));
  const shown = all ? inChosenBranch(ctx, coming).slice(0, PREVIEW) : coming;
  const contact = contactPage(ctx);
  return (
    <Section ctx={ctx} s={s}>
      <SecHead
        ctx={ctx}
        end={
          all && coming.length ? (
            <SiteNavLink ctx={ctx} className="st-link" href={pageHref(ctx, all)}>
              {w.allTrials}
              <Ic name="arrow" size={16} />
            </SiteNavLink>
          ) : null
        }
        first={first}
        title={s.title}
      />
      {all || (!coming.length && isFiltered(f)) ? null : (
        <FilterBar
          ctx={ctx}
          groups={[sportGroup(ctx, sports, f), branchGroup(ctx, branches, f)]}
          sectionId={s.id}
        />
      )}
      {items === null ? (
        <Unavailable ctx={ctx} />
      ) : !shown.length && isFiltered(f) ? (
        <NoMatch
          branchName={branches.find((b) => b.key === f.branch)?.label ?? null}
          ctx={ctx}
          days={runDays(ctx, sportOnly)}
          f={f}
          runsAt={branchesOf(ctx, sportOnly).map((b) => b.label)}
          sectionId={s.id}
        />
      ) : !shown.length ? (
        <div className="st-unavail">
          <Ic name="calendar" size={18} />
          <span className="grow">{ctx.v2.noTrials}</span>
          {contact && contact.path !== ctx.page.path ? (
            <SiteNavLink ctx={ctx} className="st-link" href={pageHref(ctx, contact)}>
              {w.contactUs}
            </SiteNavLink>
          ) : null}
        </div>
      ) : (
        <ul className="st-ltrials">
          {shown.map((it) => (
            <TrialRow booking={s.booking} ctx={ctx} item={it} key={it.key} />
          ))}
        </ul>
      )}
    </Section>
  );
}
