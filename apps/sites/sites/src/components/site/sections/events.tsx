import {
  upcomingSiteEvents,
  type SiteEventItem,
  type SiteEventsSectionV2,
  type SiteLocale,
} from "@academorix/domain";

import { fill, type FrameLabels, type SectionStrings } from "@/src/functions/words.function";
import { joinParts } from "@/src/functions/site-url.function";

import { Head } from "../authored/head";
import { Directions } from "../authored/links";
import { Body, FallbackLine, langOf, W } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { SiteLink, Section } from "../kit";
import { CLOCK, clockSpan } from "@/src/functions/v2-view.function";
import { siteDate, siteDateRange, siteMoney, sitePlural } from "@/src/functions/intl.function";

/*
 * Events (canvas SiteEvents "Coming up"): the academy's sessions, camps and trial days as dated
 * cards, soonest first. An event that ended before yesterday is gone (a day of slack: the times are
 * the venue's own); a cancelled one stays, struck through with the word "Cancelled" and no booking
 * link; one over several days shows its first and last day and the time each day. The Event data
 * for search is built by the route from the same items.
 */
export function EventsSection({
  s,
  ctx,
  first,
}: {
  s: SiteEventsSectionV2;
  ctx: SiteCtx;
  first: boolean;
}) {
  const items = upcomingSiteEvents(s.items, ctx.now);
  const titled = !!t(ctx, s.title);
  return (
    <Section ctx={ctx} s={s}>
      <FallbackLine ctx={ctx} s={s} />
      <Head ctx={ctx} first={first} title={s.title} />
      {items.length === 0 ? (
        <p className="st-unavail">
          <Ic name="calendar" size={18} />
          <span>{ctx.labels.eventsNone}</span>
        </p>
      ) : (
        <ul className="st-grid st-c2">
          {items.map((e, i) => (
            <EventCard ctx={ctx} e={e} key={i} level={titled ? "h3" : "h2"} />
          ))}
        </ul>
      )}
    </Section>
  );
}

const KIND: Record<SiteEventItem["type"], keyof FrameLabels> = {
  session: "eventSession",
  camp: "eventCamp",
  trial: "eventTrial",
};

function EventCard({ e, ctx, level: H }: { e: SiteEventItem; ctx: SiteCtx; level: "h2" | "h3" }) {
  const words = ctx.words.sections;
  const title = t(ctx, e.title);
  const kind = KIND[e.type] ? (ctx.labels[KIND[e.type]] as string) : null;
  const when = whenLines(e, ctx.locale, words);
  const where = joinParts([t(ctx, e.venue), t(ctx, e.address), t(ctx, e.city)], ctx.locale);
  const address = joinParts([t(ctx, e.address), t(ctx, e.city)], ctx.locale);
  const block = dateBlock(e, ctx.locale, words);
  const book = ctx.labels.eventBook;
  return (
    <li className={e.cancelled ? "st-card st-cancelled" : "st-card"}>
      <div className="st-evt-b">
        <span className="st-date">
          <small>{block.top}</small>
          <b>{block.day}</b>
          <small>{block.end}</small>
        </span>
        <div className="st-evt-w">
          {kind || e.cancelled ? (
            <div className="st-card-top">
              {kind ? <span className="tag">{kind}</span> : <span />}
              {e.cancelled ? (
                <span className="st st-bad">
                  <Ic name="close" size={12} />
                  {ctx.labels.eventCancelled}
                </span>
              ) : null}
            </div>
          ) : null}
          <H className="st-h3">
            {e.cancelled ? (
              <s>
                <W ctx={ctx} v={e.title} />
              </s>
            ) : (
              <W ctx={ctx} v={e.title} />
            )}
          </H>
          <ul className="st-facts">
            <li>
              <Ic name="calendar" />
              <time dateTime={e.startsAt}>{when[0]}</time>
            </li>
            {when[1] ? (
              <li>
                <Ic name="clock" />
                <span>{when[1]}</span>
              </li>
            ) : null}
            {where ? (
              <li>
                <Ic name="pin" />
                <span {...langOf(ctx, e.venue)}>{where}</span>
              </li>
            ) : null}
          </ul>
          <Body className="st-small st-muted" ctx={ctx} v={e.description} />
          {e.price && !e.cancelled ? (
            <p className="st-price st-sm">
              <b>
                {e.price.amountMinor === 0
                  ? ctx.labels.eventFree
                  : siteMoney({ amountMinor: e.price.amountMinor, currency: e.price.currency })}
              </b>
            </p>
          ) : null}
        </div>
      </div>
      {e.cancelled ? (
        <div className="st-card-foot">
          <span className="st-small st-muted">{words.cancelledNote}</span>
        </div>
      ) : e.bookingUrl || address ? (
        <div className="st-card-foot">
          {e.bookingUrl ? (
            <SiteLink
              className="st-link"
              ctx={ctx}
              link={{ label: { [ctx.locale]: book }, href: e.bookingUrl }}
            >
              <span aria-hidden="true">{book}</span>
              <span className="sr">
                {fill(words.actionFor, { action: book, title }, ctx.locale)}
              </span>
            </SiteLink>
          ) : null}
          {address ? (
            <Directions address={address} ctx={ctx} place={t(ctx, e.venue) || address} />
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

const DAY = 86_400_000;
const wall = (v: string) => new Date(`${v}:00Z`);

/** The card's date block: weekday, day, month; over several days: month, first day, "to 24". */
function dateBlock(e: SiteEventItem, locale: SiteLocale, words: SectionStrings) {
  const a = wall(e.startsAt);
  const b = wall(e.endsAt);
  const f = (o: Intl.DateTimeFormatOptions, d: Date) =>
    siteDate(locale, d, { ...o, timeZone: "UTC" });
  const day = f({ day: "numeric" }, a);
  if (e.startsAt.slice(0, 10) === e.endsAt.slice(0, 10))
    return { top: f({ weekday: "short" }, a), day, end: f({ month: "short" }, a) };
  const sameMonth = e.startsAt.slice(0, 7) === e.endsAt.slice(0, 7);
  return {
    top: f({ month: "short" }, a),
    day,
    end: fill(
      words.until,
      {
        day: sameMonth ? f({ day: "numeric" }, b) : f({ day: "numeric", month: "short" }, b),
      },
      locale,
    ),
  };
}

/**
 * The when lines: "Saturday 12 December, 15:00 to 18:00"; over several days "4 days, Monday 21 to
 * Thursday 24 December" and "09:00 to 13:00 each day". Wall times are formatted as UTC, so no zone
 * moves them.
 */
function whenLines(e: SiteEventItem, locale: SiteLocale, words: SectionStrings): string[] {
  const a = wall(e.startsAt);
  const b = wall(e.endsAt);
  const DATE: Intl.DateTimeFormatOptions = {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  };
  const date = {
    format: (d: Date) => siteDate(locale, d, DATE),
    formatRange: (x: Date, y: Date) => siteDateRange(locale, x, y, DATE),
  };
  const time = { format: (d: Date) => siteDate(locale, d, { ...CLOCK, timeZone: "UTC" }) };
  if (e.startsAt.slice(0, 10) === e.endsAt.slice(0, 10))
    return [joinParts([date.format(a), clockSpan(time.format(a), time.format(b), locale)], locale)];
  const days =
    Math.round(
      (Date.parse(`${e.endsAt.slice(0, 10)}T00:00Z`) -
        Date.parse(`${e.startsAt.slice(0, 10)}T00:00Z`)) /
        DAY,
    ) + 1;
  const rule = sitePlural(locale, days);
  const count = fill(words.days[rule] ?? words.days.other, { n: days }, locale);
  // The daily hours: the first day's start to the last day's end, as clock times.
  const clock = (d: Date) => new Date(Date.UTC(1970, 0, 1, d.getUTCHours(), d.getUTCMinutes()));
  const from = clock(a);
  const to = clock(b);
  const lines = [joinParts([count, date.formatRange(a, b)], locale)];
  if (to > from)
    lines.push(
      fill(words.eachDay, { time: clockSpan(time.format(from), time.format(to), locale) }, locale),
    );
  return lines;
}
