import type {
  PublicTrialsSection,
  SiteLink as SiteLinkValue,
  SiteLiveItem,
} from "@academorix/domain";

import { fill } from "@/lib/strings/frame";
import { liveItems, OUTBOUND_REL, timeText } from "@/lib/v2-view";

import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { hrefIn, isOutbound, PlacesOpen, SecHead, Section, Unavailable } from "../kit";
import { contactPage, pageHref, previewOf, words } from "../live/links";
import { upcomingTrials, wallNow } from "../live/model";

/*
 * Trial dates (canvas SiteSectionsLive, SiteHome, SiteBranch): each session still to come with its
 * date, time and the academy's place words; "Places open" and a Book button while it can be
 * booked (the academy's booking link: the trial flow it set), "Not open" otherwise. Never a count
 * of places. On the home page, when another page lists them all, three dates and a link there.
 * None to come: the "no dates" line with the way to contact the academy.
 */

const PREVIEW = 3;

const dayOf = (wall: string, locale: SiteCtx["locale"], o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale, { ...o, timeZone: "UTC" }).format(
    new Date(`${wall.slice(0, 10)}T12:00:00Z`),
  );

/** One trial date as a row: date block, label, time and place, the booking state. */
export function TrialRow({
  ctx,
  item,
  booking,
}: {
  ctx: SiteCtx;
  item: SiteLiveItem;
  booking: SiteLinkValue | null | undefined;
}) {
  const w = words(ctx);
  const label = t(ctx, item.label);
  const start = item.startsAt!;
  const end = item.endsAt ?? start;
  const time = `${timeText(start.slice(11, 16), ctx.locale)}–${timeText(end.slice(11, 16), ctx.locale)}`;
  const place = t(ctx, item.place);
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
            <a
              aria-label={`${fill(w.bookOf, { name: label, date })}${out ? ` ${ctx.v2.newTab}` : ""}`}
              className="st-btn st-btn-sm st-btn-ghost"
              href={href}
              rel={out ? OUTBOUND_REL : undefined}
              target={out ? "_blank" : undefined}
            >
              {w.book}
              {out ? <Ic name="ext" size={16} /> : null}
            </a>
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
  const coming = items ? upcomingTrials(items, now.wall) : [];
  const all = previewOf(ctx, "trials");
  const shown = all ? coming.slice(0, PREVIEW) : coming;
  const contact = contactPage(ctx);
  return (
    <Section ctx={ctx} s={s}>
      <SecHead
        ctx={ctx}
        end={
          all && coming.length ? (
            <a className="st-link" href={pageHref(ctx, all)}>
              {w.allTrials}
              <Ic name="arrow" size={16} />
            </a>
          ) : null
        }
        first={first}
        title={s.title}
      />
      {items === null ? (
        <Unavailable ctx={ctx} />
      ) : !shown.length ? (
        <div className="st-unavail">
          <Ic name="calendar" size={18} />
          <span className="grow">{ctx.v2.noTrials}</span>
          {contact && contact.path !== ctx.page.path ? (
            <a className="st-link" href={pageHref(ctx, contact)}>
              {w.contactUs}
            </a>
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
