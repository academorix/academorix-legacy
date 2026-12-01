import type { SiteLink as SiteLinkValue, SiteText } from "@academorix/domain";
import type { ReactNode } from "react";

import { commaOf } from "@/src/functions/locales.function";
import { type BookingStrings, fill } from "@/src/functions/words.function";
import { localizeHref } from "@/src/functions/site-url.function";
import { directionsUrl } from "@/src/functions/v2-view.function";

import { t, type SiteCtx } from "../ctx";
import { ExtLink } from "../ext";
import { Ic, type IconName } from "../icons";
import { Btn, hrefIn, SiteNavLink } from "../kit";
import { AcademyShell } from "../page";
import { telHref, type ContactWays } from "./model";

/*
 * The pieces the booking hand-off pages share (canvas SiteTrialBook, SiteRegister, SiteContact).
 * Server components, no client script: a choice is a plain link to a path, the selected one is
 * marked with `aria-current` and the filled radio, the hand-off is the academy's own link.
 */

/** The element ids the pages link to (frame ids, never an academy anchor: those are `s-…`). */
export const IDS = { ways: "bk-ways" } as const;

/**
 * The page frame: the academy's shell, then one section with the breadcrumb and the two columns
 * (the step on the start side, the academy's contact details beside it).
 */
export function BookingFrame({
  ctx,
  s,
  ld,
  here,
  aside,
  children,
}: {
  ctx: SiteCtx;
  s: BookingStrings;
  ld: object[];
  /** The breadcrumb's last step (this page's name). */
  here: string;
  aside: ReactNode;
  children: ReactNode;
}) {
  return (
    <AcademyShell ctx={ctx} ld={ld}>
      <section className="st-sec st-tight bk" aria-labelledby="bk-h">
        <div className="st-wrap">
          <nav aria-label={s.breadcrumb} className="st-crumbs">
            <SiteNavLink ctx={ctx} href={localizeHref("/", ctx.locale, ctx.fallback)}>
              {ctx.labels.home}
            </SiteNavLink>
            <Ic name="chevronEnd" size={14} />
            <span aria-current="page">{here}</span>
          </nav>
          <div className={aside ? "st-split st-wide st-top bk-cols" : "bk-cols"}>
            <div className="bk-main">{children}</div>
            {aside}
          </div>
        </div>
      </section>
    </AcademyShell>
  );
}

/** The step head: the step line with the brand's speed bars, the page's h1 and its lead. */
export function StepHead({
  s,
  step,
  title,
  lead,
}: {
  s: BookingStrings;
  /** Which step of the hand-off this is; none when there is nothing to hand off to. */
  step: { n: number; total: number; name: string } | null;
  title: string;
  lead?: string | null;
}) {
  return (
    <div className="st-stephead">
      {step ? (
        <>
          <span className="st-eyebrow">
            {fill(s.stepOf, { n: step.n, total: step.total })} · {step.name}
          </span>
          <div aria-hidden="true" className="segs">
            {Array.from({ length: step.total }, (_, i) => (
              <span className={i < step.n ? "speed done" : "speed"} key={i}>
                <i />
              </span>
            ))}
          </div>
        </>
      ) : null}
      <h1 className="st-h1" id="bk-h">
        {title}
      </h1>
      {lead ? <p className="st-body st-muted">{lead}</p> : null}
    </div>
  );
}

/** A notice line: icon and words (colour is never the only signal). */
export function Notice({ tone, children }: { tone?: "warn" | null; children: ReactNode }) {
  return (
    <div
      className={tone ? `notice ${tone}` : "notice"}
      role={tone === "warn" ? "alert" : undefined}
    >
      <Ic name={tone === "warn" ? "warning" : "info"} size={18} />
      <span>{children}</span>
    </div>
  );
}

/**
 * One choice as a card link (the canvas's day card): the radio mark shows which is selected
 * (`aria-current`), so a choice never looks like a hovered card. Not a link when `href` is null:
 * `off` shows it switched off (`aria-disabled`, its reason as words in `end`); otherwise it is a
 * plain card with no radio (nothing to choose: the academy set no link to hand off to).
 */
export function ChoiceCard({
  ctx,
  href,
  off,
  selected,
  lead,
  title,
  meta,
  end,
}: {
  ctx: SiteCtx;
  href: string | null;
  off?: boolean;
  selected?: boolean;
  /** A date block or a pictogram before the words. */
  lead?: ReactNode;
  title: string;
  meta?: ReactNode;
  end?: ReactNode;
}) {
  const plain = !href && !off;
  const inner = (
    <>
      {plain ? null : <span aria-hidden="true" className={selected ? "radio on" : "radio"} />}
      {lead}
      <span className="bk-card-w">
        <b className="st-h4">{title}</b>
        {meta}
      </span>
      {end ? <span className="bk-card-e">{end}</span> : null}
    </>
  );
  if (plain) return <div className="bk-static">{inner}</div>;
  if (!href)
    return (
      <div aria-disabled="true" className="st-daycard st-off">
        {inner}
      </div>
    );
  return (
    <SiteNavLink
      aria-current={selected ? "true" : undefined}
      className={selected ? "st-daycard on" : "st-daycard"}
      ctx={ctx}
      data-selected={selected ? "true" : undefined}
      href={href}
    >
      {inner}
    </SiteNavLink>
  );
}

/** A group of choices: a heading (the canvas's legend) and the cards as a list. */
export function Choices({
  title,
  id,
  grid,
  note,
  children,
}: {
  title: string;
  id: string;
  /** Two columns on a wide screen (short choices such as places). */
  grid?: boolean;
  note?: string | null;
  children: ReactNode[];
}) {
  return (
    <section aria-labelledby={id} className="bk-choice">
      <h2 className="bk-legend" id={id}>
        {title}
      </h2>
      <ul className={grid ? "bk-list st-grid st-c2" : "bk-list"}>
        {children.map((c, i) => (
          <li key={i}>{c}</li>
        ))}
      </ul>
      {note ? <span className="st-meta">{note}</span> : null}
    </section>
  );
}

/** The date block of a trial: short weekday, day number, short month. */
export function DateBlock({ day, num, month }: { day: string; num: string; month: string }) {
  return (
    <span aria-hidden="true" className="st-date">
      <small>{day}</small>
      <b>{num}</b>
      <small>{month}</small>
    </span>
  );
}

/** What was picked, in one line, with a way back to change it. */
export function Picked({
  ctx,
  s,
  icon,
  tag,
  children,
  change,
}: {
  ctx: SiteCtx;
  s: BookingStrings;
  icon: IconName;
  tag?: ReactNode;
  children: ReactNode;
  /** The site path of the list. */
  change: string;
}) {
  return (
    <div className="st-picked">
      {tag ?? <Ic name={icon} size={16} />}
      <span className="grow">{children}</span>
      <SiteNavLink ctx={ctx} className="st-link bk-change" href={hrefIn(ctx, change)}>
        {s.change}
      </SiteNavLink>
    </div>
  );
}

/** The hand-off: back to the list, and the academy's own link as the one filled button. */
export function HandOffNav({
  ctx,
  s,
  back,
  link,
}: {
  ctx: SiteCtx;
  s: BookingStrings;
  /** The site path of the list; none on a single-step page. */
  back: string | null;
  link: SiteLinkValue;
}) {
  return (
    <div className="st-stepnav">
      {back ? (
        <SiteNavLink ctx={ctx} className="st-link" href={hrefIn(ctx, back)}>
          <Ic name="chevronStart" size={16} />
          {s.back}
        </SiteNavLink>
      ) : (
        <span />
      )}
      <Btn ctx={ctx} link={link}>
        {t(ctx, link.label) || s.continue}
      </Btn>
    </div>
  );
}

/** A quiet line with an info icon (the canvas's note above the button). */
export function FormNote({ children }: { children: ReactNode }) {
  return (
    <p className="st-formnote">
      <Ic name="info" size={16} />
      <span>{children}</span>
    </p>
  );
}

/** "Street 12, Al Barsha, Dubai" from the academy's address parts, in the visited language. */
const joinAddress = (ctx: SiteCtx, parts: SiteText[]): string =>
  parts
    .map((p) => t(ctx, p))
    .filter(Boolean)
    .join(commaOf(ctx.locale));

/**
 * The academy's call / email / visit details beside the hand-off (canvas SiteContact, the branch
 * contact list): only what it published in its own contact section.
 */
export function Ways({ ctx, s, ways }: { ctx: SiteCtx; s: BookingStrings; ways: ContactWays }) {
  const address = ways.address.length ? joinAddress(ctx, ways.address) : "";
  const directions = address ? directionsUrl({ address }) : null;
  return (
    <aside aria-labelledby="bk-ways-h" className="st-card bk-ways" id={IDS.ways}>
      <h2 className="st-h3" id="bk-ways-h">
        {s.waysTitle}
      </h2>
      <ul className="st-facts">
        {ways.phone ? (
          <li>
            <Ic name="phone" size={16} />
            <SiteNavLink plain className="st-link" href={telHref(ways.phone)}>
              <span className="st-ltr">{ways.phone}</span>
            </SiteNavLink>
          </li>
        ) : null}
        {ways.email ? (
          <li>
            <Ic name="mail" size={16} />
            <SiteNavLink plain className="st-link" href={`mailto:${ways.email}`}>
              <span className="st-ltr" lang="en">
                {ways.email}
              </span>
            </SiteNavLink>
          </li>
        ) : null}
        {address ? (
          <li>
            <Ic name="pin" size={16} />
            <span>{address}</span>
          </li>
        ) : null}
      </ul>
      {directions ? (
        <ExtLink className="st-link" href={directions} v2={ctx.v2}>
          {ctx.v2.directions}
        </ExtLink>
      ) : null}
      {ways.page ? (
        <SiteNavLink ctx={ctx} className="st-link" href={hrefIn(ctx, ways.page)}>
          {s.allContact}
          <Ic name="arrow" size={16} />
        </SiteNavLink>
      ) : null}
    </aside>
  );
}
