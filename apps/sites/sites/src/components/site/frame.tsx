import { announcementState, type SiteLocale } from "@academorix/domain";
import type { ReactNode } from "react";

import { howVerifiedLink, landingOrigin } from "@/src/functions/app-links.function";
import { generatedKey } from "@/src/functions/generated-pages.function";
import { announcementLink } from "@/src/functions/offers.function";
import { themeSwitchOn } from "@/src/functions/site-theme.function";
import { dirFor } from "@/src/functions/site-url.function";
import { fill, LANGUAGE_NAMES } from "@/src/functions/words.function";
import { commaOf } from "@/src/functions/locales.function";
import { timeText, wherePage } from "@/src/functions/v2-view.function";

import { REGISTER_BASE, TRIAL_BASE } from "./booking/model";
import { BranchRow, BranchSwitch } from "./branch-switch";
import { academyMark, t, type SiteCtx } from "./ctx";
import { ExtLink } from "./ext";
import { Ic } from "./icons";
import { headerLangsAreMenu, langHref, LangMenu, LangRow, langsAreMenu } from "./lang-menu";
import { Btn, hrefIn, isOutbound, SiteLink, SiteNavLink } from "./kit";
import { upcomingTrials, wallNow } from "./live/model";
import { Crest } from "./media";
import { MarksSheet } from "./marks";
import { MenuEnhance } from "./menu-enhance";
import { PopEnhance } from "./pop-enhance";
import { StickyEnhance } from "./sticky-enhance";
import { ThemeSwitch } from "./theme-switch";
import { markDay, siteDate, siteMoney } from "@/src/functions/intl.function";
import { FootAppLine } from "./app/banner";
import { SiteButton } from "./site-button";

/*
 * The frame of every revamped academy page (canvas SiteHome, SiteMenuPhone; site.css parts 5 to 7):
 * the announcement bar, the header (logo, navigation, the other language, the one filled button),
 * the branch switcher (two branches or more), the full-screen phone menu and the footer. The menu,
 * the button and the links are the academy's own (`doc.header`, `doc.footer`); the frame's own
 * words come from `ctx.frame` / `ctx.labels`.
 */

/**
 * The header is the one place a link asks to be prefetched (a full prefetch when it is in view,
 * production only): the main menu's five or so pages and the logo (the way home) open at once. Every other link
 * (cards, footer, the phone menu, the language switch) fetches only when pressed. A prefetch is a
 * render of that page on the server, so this is the one switch for the cost: `false` turns the
 * menu's prefetch off too, `undefined` makes it Next's own (the layout only, no page).
 */
const MENU_PREFETCH: boolean | undefined = true;

const isCurrent = (ctx: SiteCtx, href: string) =>
  !ctx.missing && !href.includes("#") && href.split("?")[0] === ctx.page.path;

/**
 * Where you are, for a menu link (ACA-998): the page shown ("page") or the section it sits under
 * ("true"), so a visitor deep in a section still sees where they are. The not-found view marks
 * nothing.
 */
const whereIn = (ctx: SiteCtx, href: string) =>
  ctx.missing ? undefined : wherePage(href, ctx.page.path);

/**
 * The language link written in itself (its own `lang` and `dir`), to the same page in that
 * language: the footer's and the phone menu's side-by-side links.
 */
function LangLink({
  ctx,
  to,
  children,
}: {
  ctx: SiteCtx;
  to: SiteLocale;
  /** A mark before the name (the phone menu's check, the footer's globe, on the visited language). */
  children?: ReactNode;
}) {
  return (
    <SiteNavLink
      aria-current={to === ctx.locale ? "true" : undefined}
      ctx={ctx}
      data-selected={to === ctx.locale ? "true" : undefined}
      href={langHref(ctx, to)}
      hrefLang={to}
      lang={to}
    >
      {children}
      <span dir={dirFor(to)}>{LANGUAGE_NAMES[to]}</span>
    </SiteNavLink>
  );
}

export function SkipLink({ ctx }: { ctx: SiteCtx }) {
  return (
    <SiteNavLink plain className="st-skip" href="#content">
      {ctx.labels.skip}
    </SiteNavLink>
  );
}

/**
 * The announcement bar (canvas SiteHome, EditorAnnouncementBar). The page checks the bar's own
 * dates against this request's time, so a bar that has not started or has ended is not drawn even
 * when the page was prepared a little earlier; a link to an offer opens Fees and offers at that
 * offer while it runs (the API sends the offer's key only then), the section alone after.
 */
export function Announcement({ ctx }: { ctx: SiteCtx }) {
  const a = ctx.doc.announcement;
  const text = a ? t(ctx, a.text) : "";
  if (!a || !text || announcementState(a, ctx.now) !== "live") return null;
  const link = announcementLink(a.link, a.offer);
  return (
    <section aria-label={ctx.frame.announcementLabel} className="st-announce dark">
      <Ic name="announce" />
      <span>{text}</span>
      {link && t(ctx, link.label) ? (
        <SiteLink className="st-link" ctx={ctx} link={link}>
          {t(ctx, link.label)}
          <Ic name="arrow" size={16} />
        </SiteLink>
      ) : null}
    </section>
  );
}

function Logo({ ctx, prefetch }: { ctx: SiteCtx; prefetch?: boolean }) {
  return (
    <SiteNavLink className="st-logo" ctx={ctx} href={hrefIn(ctx, "/")} prefetch={prefetch}>
      <Crest logo={ctx.academy.logo} name={ctx.academy.name} />
      <b>{ctx.academy.name}</b>
      {/* The link's name is its visible words, then "home" (WCAG 2.5.3: the label is in the name). */}
      <span className="sr">
        {commaOf(ctx.locale)}
        {ctx.labels.home}
      </span>
    </SiteNavLink>
  );
}

/**
 * The Verified academy chip and its popover "What this means" (board VerifiedMarksPublic). A native
 * <details>: the chip is its summary, so it opens without script, and `PopEnhance` adds Escape, a
 * click outside and focus return. The popover says what the mark covers (the catalogue's words), the
 * day it was last checked when the server sent one, and the link to how academies are verified. It
 * opens 8 px below the chip, aligned to its start edge; in the footer above it; on a phone as a sheet
 * at the foot of the screen (src/styles/v3/marks/57-marks.css). Drawn only for a mark the server sent.
 */
function VerifiedChip({ ctx, up }: { ctx: SiteCtx; up?: boolean }) {
  const mark = academyMark(ctx);
  if (!mark) return null;
  const c = ctx.words.content;
  const day = markDay(mark.checkedOn, ctx.locale);
  return (
    <details className={up ? "w11-vp w11-vp-up" : "w11-vp"}>
      <MarksSheet />
      <summary aria-label={c.verifiedAcademyAria} className="st st-ok w11-vc">
        <Ic name="shield" />
        <span className="w11-w">{c.verifiedAcademy}</span>
      </summary>
      <div aria-label={c.verifiedAcademy} className="pop w11-pop" role="group">
        <p className="w11-pt">{c.verifiedMeans}</p>
        <p className="st-small">
          {c.verifiedAcademyWhat}
          {day ? ` ${fill(c.verifiedLast, { date: day }, ctx.locale)}` : ""}
        </p>
        <ExtLink
          className="st-link"
          data-pop-item=""
          href={howVerifiedLink(landingOrigin(process.env.ACADEMORIX_APP_ENV))}
          v2={ctx.v2}
        >
          {c.verifiedHow}
        </ExtLink>
      </div>
      <PopEnhance />
    </details>
  );
}

/**
 * The academy's name with the server's Verified academy chip beside it (board VerifiedMarksPublic:
 * "beside the name on every page"). A 28 px chip in the line's own flow, never in a browser
 * toolbar, that opens the "What this means" popover. No mark sent, no chip: the logo stands alone
 * exactly as before. On a phone the header and the phone menu keep the shield and the words stay for
 * screen readers (the footer has the room for both).
 */
function NameLine({
  ctx,
  prefetch,
  bar,
  up,
}: {
  ctx: SiteCtx;
  prefetch?: boolean;
  /** The header's and the phone menu's line (a phone keeps only the shield there). */
  bar?: boolean;
  /** The footer's line: the popover opens above the chip, the bottom of the page. */
  up?: boolean;
}) {
  const logo = <Logo ctx={ctx} prefetch={prefetch} />;
  if (!academyMark(ctx)) return logo;
  return (
    <div className={bar ? "w11-nm w11-bar" : "w11-nm"}>
      {logo}
      <VerifiedChip ctx={ctx} up={up} />
    </div>
  );
}

/** A generated trial or registration page: its form's own button is the page's main action. */
const bookingPage = (ctx: SiteCtx) =>
  ctx.page.id === "generated" &&
  [TRIAL_BASE, REGISTER_BASE].some((b) => ctx.page.path === b || ctx.page.path.startsWith(`${b}/`));

/**
 * The page opens with its own primary button (a hero's, a call to action's, an open day's; a programme
 * page's or a booking form's own): one main action per view, so the header's steps back to the flat secondary.
 */
function leadHasPrimary(ctx: SiteCtx): boolean {
  if (ctx.page.id === "generated")
    return !!generatedKey(ctx.page.path, "programme") || bookingPage(ctx);
  const lead = ctx.page.sections[0] as { kind?: string; cta?: unknown; link?: unknown } | undefined;
  return lead?.kind === "hero" || lead?.kind === "openday"
    ? !!lead.cta
    : lead?.kind === "cta"
      ? !!lead.link
      : false;
}

export function SiteHeader({ ctx }: { ctx: SiteCtx }) {
  const { doc } = ctx;
  const links = doc.header.links.filter((l) => t(ctx, l.label));
  return (
    <header className="st-head">
      <div className="st-wrap">
        {/* The header's logo is the way home: prefetched with the menu, except on the home page itself. */}
        <NameLine bar ctx={ctx} prefetch={isCurrent(ctx, "/") ? false : MENU_PREFETCH} />
        {links.length ? (
          <nav aria-label={ctx.labels.headerNav} className="st-nav">
            {links.map((l, i) => (
              <SiteLink
                ctx={ctx}
                current={whereIn(ctx, l.href)}
                key={i}
                link={l}
                prefetch={MENU_PREFETCH}
              />
            ))}
          </nav>
        ) : null}
        <div className="st-headtools">
          <BranchSwitch ctx={ctx} />
          {/* A choice only when there is one: the quiet trigger opens every language (ACA-1038). */}
          {headerLangsAreMenu(ctx) ? <LangMenu ctx={ctx} /> : null}
          <Btn
            ctx={ctx}
            link={doc.header.button}
            look={leadHasPrimary(ctx) ? "ghost" : "fill"}
            small
          />
          <PhoneMenu ctx={ctx} />
        </div>
      </div>
    </header>
  );
}

/**
 * The phone menu (canvas SiteMenuPhone): a full-screen panel (ui.md: on a phone the site's header
 * becomes a full-screen menu). A <details>, so it opens without script; `MenuEnhance` adds Escape,
 * the close button and focus return. The pages as rows with the reading-way chevron (stacked items
 * never touch: the list keeps a 4 px gap and 6 px padding), the current page with its tint and the
 * start-edge mark; the languages side by side, the visited one with its check; then the one button.
 * The group headings stay for screen readers only (the board draws none).
 */
function PhoneMenu({ ctx }: { ctx: SiteCtx }) {
  const { doc } = ctx;
  const links = doc.header.links.filter((l) => t(ctx, l.label));
  if (!links.length && ctx.languages.length < 2 && !doc.header.button) return null;
  const chevron = <Ic className="st-menu-end" name="chevronEnd" size={18} />;
  return (
    <details className="st-menuwrap" data-st-menu="">
      <summary className="st-menubtn">
        <Ic name="menu" />
        {ctx.v2.menu}
      </summary>
      <div className="st-menu-panel" role="dialog" aria-label={ctx.v2.menu}>
        <div className="st-menu-top">
          <NameLine bar ctx={ctx} />
          <SiteButton
            aria-label={ctx.frame.closeMenu}
            className="st-menubtn"
            data-st-menu-close=""
            type="button"
          >
            <Ic name="close" />
            {ctx.frame.close}
          </SiteButton>
        </div>
        <nav aria-label={ctx.labels.headerNav} className="st-menu">
          {links.length ? (
            <>
              <h2 className="sr">{ctx.frame.pages}</h2>
              <ul className="st-menu-l">
                <li>
                  <SiteNavLink
                    aria-current={isCurrent(ctx, "/") ? "page" : undefined}
                    ctx={ctx}
                    href={hrefIn(ctx, "/")}
                  >
                    {ctx.labels.home}
                    {chevron}
                  </SiteNavLink>
                </li>
                {links.map((l, i) => (
                  <li key={i}>
                    <SiteLink ctx={ctx} current={whereIn(ctx, l.href)} link={l}>
                      {isOutbound(hrefIn(ctx, l.href)) ? undefined : (
                        <>
                          {t(ctx, l.label)}
                          {chevron}
                        </>
                      )}
                    </SiteLink>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <BranchRow ctx={ctx} />
          {ctx.languages.length > 1 ? (
            <>
              <h2 className="sr" id="st-menu-lang">
                {ctx.frame.language}
              </h2>
              {langsAreMenu(ctx) ? (
                <LangRow ctx={ctx} />
              ) : (
                <div aria-labelledby="st-menu-lang" className="st-menu-langs" role="group">
                  {ctx.languages.map((l) => (
                    <LangLink ctx={ctx} key={l} to={l}>
                      {l === ctx.locale ? <Ic name="check" size={16} /> : null}
                    </LangLink>
                  ))}
                </div>
              )}
            </>
          ) : null}
        </nav>
        {themeSwitchOn(doc.design) ? (
          <div aria-label={ctx.frame.themeAppearance} className="st-mth" role="group">
            <span className="st-menu-h">{ctx.frame.themeAppearance}</span>
            <Appearance ctx={ctx} wide />
          </div>
        ) : null}
        {doc.header.button ? (
          <div className="st-menu-foot">
            <Btn block ctx={ctx} link={doc.header.button} />
          </div>
        ) : null}
      </div>
      <MenuEnhance />
    </details>
  );
}

/** The System / Light / Dark control, when the academy's mode follows the visitor and allows it. */
function Appearance({ ctx, wide }: { ctx: SiteCtx; wide?: boolean }) {
  if (!themeSwitchOn(ctx.doc.design)) return null;
  const f = ctx.frame;
  return (
    <ThemeSwitch
      label={f.themeAppearance}
      wide={wide}
      words={{ system: f.themeSystem, light: f.themeLight, dark: f.themeDark }}
    />
  );
}

/** "Sat 21 Nov" and the start time of the next trial that can still be booked, if any. */
function nextTrial(ctx: SiteCtx): { date: string; time: string; at: string } | null {
  const live = ctx.live;
  if (!live) return null;
  const now = wallNow(ctx.now, live.timeZone);
  const items = live.sections.filter((x) => x.kind === "trials").flatMap((x) => x.items);
  const next = upcomingTrials(
    items.filter((i) => i.bookable),
    now.wall,
  )[0];
  if (!next?.startsAt) return null;
  const date = siteDate(ctx.locale, new Date(`${next.startsAt.slice(0, 10)}T12:00:00Z`), {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  return { date, time: timeText(next.startsAt.slice(11, 16), ctx.locale), at: next.startsAt };
}

/**
 * The bar that stays at the foot of a phone screen (canvas SiteHomePhone, SiteHomePhoneAr,
 * st-stickybar): the header's one button, kept in reach. Only when the header has a button, never
 * on the page that button opens, a booking form's page or on the not-found view; phones only (CSS). When the button leads
 * to the trial booking, the first line and the next trial date that can be booked go beside it.
 */
function StickyBar({ ctx }: { ctx: SiteCtx }) {
  const button = ctx.doc.header.button;
  if (!button || !t(ctx, button.label) || ctx.missing) return null;
  if (isCurrent(ctx, button.href) || bookingPage(ctx)) return null;
  const trial = /(^|\/)trials?(\b|\/|$)|#[^#]*trial/.test(button.href);
  const next = trial ? nextTrial(ctx) : null;
  return (
    <aside
      aria-label={ctx.frame.stickyLabel}
      className="st-stickybar"
      data-st-sticky=""
      id="st-sticky"
    >
      {trial ? (
        <span className="st-sticky-w">
          <b className="st-h4">{ctx.frame.stickyTitle}</b>
          {ctx.terms.trial?.kind === "priced" ? (
            <span className="st-meta">
              {fill(
                ctx.frame.stickyPrice,
                {
                  price: siteMoney({
                    amountMinor: ctx.terms.trial.priceMinor,
                    currency: ctx.terms.trial.currency,
                  }),
                },
                ctx.locale,
              )}
            </span>
          ) : null}
          {next ? (
            <time className="st-meta" dateTime={next.at}>
              {fill(ctx.frame.stickyNext, { date: next.date, time: next.time }, ctx.locale)}
            </time>
          ) : null}
        </span>
      ) : null}
      <Btn block={!trial} ctx={ctx} link={button} />
      <StickyEnhance />
    </aside>
  );
}

export function SiteFooter({ ctx }: { ctx: SiteCtx }) {
  return (
    <>
      <Footer ctx={ctx} />
      <StickyBar ctx={ctx} />
    </>
  );
}

function Footer({ ctx }: { ctx: SiteCtx }) {
  const { doc } = ctx;
  const tagline = t(ctx, doc.footer.tagline);
  const links = doc.footer.links.filter((l) => t(ctx, l.label));
  const explore = doc.header.links.filter((l) => t(ctx, l.label));
  return (
    <footer className={themeSwitchOn(doc.design) ? "st-foot dark st-foot-sw" : "st-foot dark"}>
      <div className="st-wrap">
        <div className="st-foot-top">
          <div className="col g12" style={{ alignItems: "flex-start" }}>
            <NameLine ctx={ctx} up />
            {tagline ? (
              <p className="st-small st-muted" style={{ maxWidth: "30em" }}>
                {tagline}
              </p>
            ) : null}
            {ctx.languages.length > 1 || themeSwitchOn(doc.design) ? (
              <div className="st-ft">
                {ctx.languages.length > 1 ? (
                  langsAreMenu(ctx) ? (
                    <LangMenu ctx={ctx} up />
                  ) : (
                    <nav aria-label={ctx.labels.languages} className="st-langs">
                      {ctx.languages.map((l) => (
                        <LangLink ctx={ctx} key={l} to={l}>
                          {l === ctx.locale ? <Ic name="globe" size={16} /> : null}
                        </LangLink>
                      ))}
                    </nav>
                  )
                ) : null}
                {ctx.languages.length > 1 && themeSwitchOn(doc.design) ? (
                  <span aria-hidden="true" className="st-vr" />
                ) : null}
                <Appearance ctx={ctx} />
              </div>
            ) : null}
          </div>
          {explore.length ? (
            <nav aria-label={ctx.frame.explore}>
              <h2 className="st-foot-h">{ctx.frame.explore}</h2>
              <ul className="st-foot-links">
                {explore.map((l, i) => (
                  <li key={i}>
                    <SiteLink ctx={ctx} link={l} />
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
          {doc.header.button ? (
            <div>
              <h2 className="st-foot-h">{ctx.frame.getInTouch}</h2>
              <ul className="st-foot-links">
                <li>
                  <SiteLink ctx={ctx} link={doc.header.button} />
                </li>
              </ul>
            </div>
          ) : null}
          {links.length ? (
            <nav aria-label={ctx.frame.policies}>
              <h2 className="st-foot-h">{ctx.frame.policies}</h2>
              <ul className="st-foot-links">
                {links.map((l, i) => (
                  <li key={i}>
                    <SiteLink ctx={ctx} link={l} />
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
        </div>
        <FootAppLine ctx={ctx} />
        <div className="st-foot-bottom">
          <span>
            {fill(
              ctx.frame.copyright,
              { year: ctx.now.getUTCFullYear(), name: ctx.academy.name },
              ctx.locale,
            )}
          </span>
          <span className="st-powered" lang="en">
            <span lang={ctx.locale}>{ctx.frame.poweredBy}</span> <b>Academorix</b>
          </span>
        </div>
      </div>
    </footer>
  );
}
