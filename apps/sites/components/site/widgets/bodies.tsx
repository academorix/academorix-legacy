import type {
  PublicBranchesSection,
  PublicProgrammesSection,
  PublicScheduleSection,
  PublicSitePage,
  PublicTrialsSection,
  SiteLiveItem,
} from "@academorix/domain";

import {
  agesLine,
  dateBlock,
  daysLine,
  directionsUrl,
  sportNames,
  clockSpan,
  timeText,
  weekdayName,
  weekOrder,
  whenLine,
} from "@/lib/v2-view";

import { t } from "../ctx";
import { Ic } from "../icons";
import { Availability, PlacesOpen, Price, sportName } from "../kit";
import { linkOr, SeeAll, sectionHref, WLink, type WidgetCtx } from "./common";
import { intl } from "@/lib/intl";

/*
 * The bodies of the display widgets (canvas EmbedCatalogue, EmbedTrialHost): the academy's chosen
 * records as its own site shows them, in the site's kit classes. Server components; every word is
 * the academy's (through `t`) or the widgets' strings; content is React text, never HTML.
 */

interface Body<S> {
  ctx: WidgetCtx;
  page: PublicSitePage;
  section: S;
  items: SiteLiveItem[];
}

/** "28 November" for screen readers (the date block beside it is drawn, not read). */
const fullDate = (wall: string, ctx: WidgetCtx) =>
  new Intl.DateTimeFormat(intl(ctx.locale), {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${wall.slice(0, 10)}T12:00:00Z`));

/** One day's sessions: time range, group, place. Days with no session are left out. */
function weekOf(
  items: SiteLiveItem[],
  ctx: WidgetCtx,
  weekStart: PublicScheduleSection["weekStart"],
) {
  return weekOrder(weekStart)
    .map((day) => ({
      day,
      slots: items
        .flatMap((i) =>
          (i.slots ?? [])
            .filter((s) => s.weekday === day)
            .map((s) => ({
              key: `${i.key}-${s.start}`,
              start: s.start,
              time: clockSpan(
                timeText(s.start, ctx.locale),
                timeText(s.end, ctx.locale),
                ctx.locale,
              ),
              label: t(ctx, i.label),
              place: t(ctx, i.place),
            })),
        )
        .sort((a, b) => a.start.localeCompare(b.start)),
    }))
    .filter((d) => d.slots.length > 0);
}

/** `<academorix-timetable>`: the chosen groups' weekly times, one column per training day. */
export function TimetableBody({ ctx, page, section, items }: Body<PublicScheduleSection>) {
  const week = weekOf(items, ctx, section.weekStart);
  return (
    <>
      {week.length ? (
        <div className="st-wk">
          <p className="sr">{ctx.w.week}</p>
          <div className="st-week st-week-sm">
            {week.map((d) => (
              <div className="st-wk-day" key={d.day}>
                <h3 className="st-week-h">{weekdayName(d.day, ctx.locale, "long")}</h3>
                <ul className="st-week-c">
                  {d.slots.map((s) => (
                    <li className="st-slot" key={s.key}>
                      <span className="st-tnum">{s.time}</span>
                      <b>{s.label}</b>
                      {s.place ? <span className="st-muted">{s.place}</span> : null}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <p className="st-unavail">
          <Ic name="info" size={18} />
          <span>{ctx.v2.scheduleNone}</span>
        </p>
      )}
      <SeeAll ctx={ctx} href={sectionHref(page, section.anchor)} label={ctx.w.seeAll.timetable} />
    </>
  );
}

/** `<academorix-programmes>`: programme cards with ages, days, place, availability and the fee. */
export function ProgrammesBody({ ctx, page, section, items }: Body<PublicProgrammesSection>) {
  const register = section.register?.href
    ? linkOr(ctx, section.register, "/", ctx.w.register)
    : null;
  return (
    <>
      {items.length ? (
        <ul className="st-wgrid">
          {items.map((i) => {
            const ages = agesLine(i.minAge, i.maxAge, {
              ages: ctx.v2.ages,
              agesTo: "",
              agesUpTo: ctx.v2.agesUpTo,
            });
            const days = daysLine(i.slots ?? [], ctx.locale);
            const place = t(ctx, i.place);
            return (
              <li className="st-card" key={i.key}>
                {i.availability ? (
                  <div className="st-card-top">
                    <Availability ctx={ctx} value={i.availability} />
                  </div>
                ) : null}
                <h3 className="st-h3">{t(ctx, i.label)}</h3>
                <ul className="st-facts">
                  {ages ? (
                    <li>
                      <Ic name="people" />
                      {ages}
                    </li>
                  ) : null}
                  {days ? (
                    <li>
                      <Ic name="clock" />
                      {days}
                    </li>
                  ) : null}
                  {place ? (
                    <li>
                      <Ic name="pin" />
                      {place}
                    </li>
                  ) : null}
                </ul>
                {section.showFee ? <Price ctx={ctx} fee={i.fee} small /> : null}
                {register && i.availability !== "full" ? (
                  <div className="st-card-foot">
                    <WLink
                      book
                      className="st-btn st-btn-sm st-btn-line"
                      ctx={ctx}
                      href={register.href}
                    >
                      {register.label}
                      <span className="sr">: {t(ctx, i.label)}</span>
                    </WLink>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="st-unavail">
          <Ic name="info" size={18} />
          <span>{ctx.w.nothing}</span>
        </p>
      )}
      <SeeAll ctx={ctx} href={sectionHref(page, section.anchor)} label={ctx.w.seeAll.programmes} />
    </>
  );
}

/** The academy's booking link for trials, or its generated trial page. */
const bookingOf = (ctx: WidgetCtx, section: PublicTrialsSection, label: string) =>
  linkOr(ctx, section.booking, "/trial", label);

/** `<academorix-open-day>`: one banner with the next trial session and one button. */
export function OpenDayBody({ ctx, page, section, items }: Body<PublicTrialsSection>) {
  const next = items[0];
  const book = bookingOf(ctx, section, ctx.w.bookPlace);
  if (!next?.startsAt)
    return (
      <>
        <p className="st-unavail">
          <Ic name="calendar" size={18} />
          <span>{ctx.v2.noTrials}</span>
        </p>
        <SeeAll ctx={ctx} href={sectionHref(page, section.anchor)} label={ctx.w.visitSite} />
      </>
    );
  const d = dateBlock(next.startsAt, ctx.locale);
  const place = t(ctx, next.place);
  return (
    <div className="st-odb st-onbrand">
      <span aria-hidden="true" className="st-date">
        <small>{d.month}</small>
        <b>{d.day}</b>
      </span>
      <div className="st-odb-b">
        <h3 className="st-h3">{t(ctx, next.label)}</h3>
        <span className="st-small">
          <span className="sr">{fullDate(next.startsAt, ctx)}, </span>
          {next.endsAt ? whenLine(next.startsAt, next.endsAt, ctx.locale) : null}
          {place ? ` · ${place}` : null}
        </span>
      </div>
      {next.bookable === false ? (
        <span className="st">
          <Ic name="full" size={12} />
          {ctx.w.full}
        </span>
      ) : (
        <WLink book className="st-btn st-btn-light" ctx={ctx} href={book.href}>
          {book.label}
        </WLink>
      )}
    </div>
  );
}

/**
 * `<academorix-trial>`: the hand-off (owner brief, 14 Nov). The next dates and one button to the
 * academy's own booking page in a new tab; never a form, nothing typed in the frame.
 */
export function TrialBody({ ctx, page, section, items }: Body<PublicTrialsSection>) {
  const book = bookingOf(ctx, section, ctx.w.bookTrial);
  const shown = items.slice(0, 4);
  return (
    <>
      {shown.length ? (
        <ul className="st-wtrials">
          {shown.map((i) => {
            if (!i.startsAt) return null;
            const d = dateBlock(i.startsAt, ctx.locale);
            const place = t(ctx, i.place);
            return (
              <li className="st-trial" key={i.key}>
                <span aria-hidden="true" className="st-date">
                  <small>{d.month}</small>
                  <b>{d.day}</b>
                </span>
                <span className="col g2 grow st-wtrial-b">
                  <b className="st-h4">{t(ctx, i.label)}</b>
                  <span className="st-meta">
                    <span className="sr">{fullDate(i.startsAt, ctx)}, </span>
                    {i.endsAt ? whenLine(i.startsAt, i.endsAt, ctx.locale) : null}
                    {place ? ` · ${place}` : null}
                  </span>
                </span>
                {i.bookable ? (
                  <PlacesOpen ctx={ctx} />
                ) : (
                  <span className="st">
                    <Ic name="full" size={12} />
                    {ctx.w.full}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="st-unavail">
          <Ic name="calendar" size={18} />
          <span>{ctx.v2.noTrials}</span>
        </p>
      )}
      <div className="st-whandoff">
        <WLink book className="st-btn st-btn-block" ctx={ctx} href={book.href}>
          {book.label}
        </WLink>
        <span className="st-meta">{ctx.w.bookNote}</span>
      </div>
      {items.length > shown.length ? (
        <SeeAll ctx={ctx} href={sectionHref(page, section.anchor)} label={ctx.w.seeAll.trial} />
      ) : null}
    </>
  );
}

/**
 * `<academorix-branches>`: the branches with their address, sports and "Get directions" (a plain
 * map search link, no map script). No drawn map yet: the static map drawn at publish (open decision
 * D) has no tiles in the backend (backend gap).
 */
export function BranchesBody({ ctx, page, section, items }: Body<PublicBranchesSection>) {
  return (
    <>
      {items.length ? (
        <ul className="st-cbr">
          {items.map((i, n) => {
            const name = t(ctx, i.label);
            const address = t(ctx, i.address);
            const sports = sportNames(i.sports, (k) => sportName(ctx, k));
            const dir = directionsUrl({ address, location: i.location ?? null });
            return (
              <li key={i.key}>
                <span aria-hidden="true" className="st-pinnum">
                  {n + 1}
                </span>
                <span className="col g2 grow st-wbranch">
                  <b className="st-h4">{name}</b>
                  {address ? <span className="st-meta">{address}</span> : null}
                  {sports.length ? (
                    <span className="st-meta">
                      {new Intl.ListFormat(intl(ctx.locale), {
                        style: "short",
                        type: "conjunction",
                      }).format(sports)}
                    </span>
                  ) : null}
                  {dir ? (
                    <a className="st-link" href={dir} rel="noopener noreferrer" target="_blank">
                      {ctx.v2.directions}
                      <span className="sr">
                        {" "}
                        {name} {ctx.v2.newTab}
                      </span>
                      <Ic name="ext" size={16} />
                    </a>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="st-unavail">
          <Ic name="info" size={18} />
          <span>{ctx.w.nothing}</span>
        </p>
      )}
      <SeeAll ctx={ctx} href={sectionHref(page, section.anchor)} label={ctx.w.seeAll.branches} />
    </>
  );
}
