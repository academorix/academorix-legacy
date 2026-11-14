import type { SiteLocale } from "@academorix/domain";

import { LANGUAGE_NAMES } from "@/lib/labels";
import { localizeHref } from "@/lib/site-url";
import { fill } from "@/lib/strings/frame";

import { t, type SiteCtx } from "./ctx";
import { Ic } from "./icons";
import { Btn, hrefIn, SiteLink } from "./kit";
import { Crest } from "./media";
import { MenuEnhance } from "./menu-enhance";

/*
 * The frame of every revamped academy page (canvas SiteHome, SiteMenuPhone; site.css parts 5 to 7):
 * the announcement bar, the header (logo, navigation, the other language, the one filled button),
 * the full-screen phone menu and the footer. The menu, the button and the links are the academy's
 * own (`doc.header`, `doc.footer`); the frame's own words come from `ctx.frame` / `ctx.labels`.
 */

const isCurrent = (ctx: SiteCtx, href: string) =>
  !ctx.missing && !href.includes("#") && href.split("?")[0] === ctx.page.path;

/** The language link written in itself, to the same page in that language. */
function LangLink({ ctx, to, className }: { ctx: SiteCtx; to: SiteLocale; className?: string }) {
  return (
    <a
      aria-current={to === ctx.locale ? "true" : undefined}
      className={className}
      href={localizeHref(ctx.missing ? "/" : ctx.page.path, to, ctx.fallback)}
      hrefLang={to}
      lang={to}
    >
      {LANGUAGE_NAMES[to]}
    </a>
  );
}

export function SkipLink({ ctx }: { ctx: SiteCtx }) {
  return (
    <a className="st-skip" href="#content">
      {ctx.labels.skip}
    </a>
  );
}

export function Announcement({ ctx }: { ctx: SiteCtx }) {
  const a = ctx.doc.announcement;
  const text = a && !a.hidden ? t(ctx, a.text) : "";
  if (!a || !text) return null;
  return (
    <div className="st-announce dark">
      <Ic name="announce" />
      <span>{text}</span>
      {a.link && t(ctx, a.link.label) ? (
        <SiteLink className="st-link" ctx={ctx} link={a.link}>
          {t(ctx, a.link.label)}
          <Ic name="arrow" size={16} />
        </SiteLink>
      ) : null}
    </div>
  );
}

function Logo({ ctx }: { ctx: SiteCtx }) {
  return (
    <a
      aria-label={fill(ctx.frame.homeOf, { name: ctx.academy.name })}
      className="st-logo"
      href={hrefIn(ctx, "/")}
    >
      <Crest logo={ctx.academy.logo} name={ctx.academy.name} />
      <b>{ctx.academy.name}</b>
    </a>
  );
}

export function SiteHeader({ ctx }: { ctx: SiteCtx }) {
  const { doc } = ctx;
  const other = ctx.languages.find((l) => l !== ctx.locale) ?? null;
  const links = doc.header.links.filter((l) => t(ctx, l.label));
  return (
    <header className="st-head">
      <div className="st-wrap">
        <Logo ctx={ctx} />
        {links.length ? (
          <nav aria-label={ctx.labels.headerNav} className="st-nav">
            {links.map((l, i) => (
              <SiteLink ctx={ctx} current={isCurrent(ctx, l.href)} key={i} link={l} />
            ))}
          </nav>
        ) : null}
        <div className="st-headtools">
          {other ? <LangLink className="st-lang" ctx={ctx} to={other} /> : null}
          <Btn ctx={ctx} link={doc.header.button} small />
          <PhoneMenu ctx={ctx} />
        </div>
      </div>
    </header>
  );
}

/**
 * The phone menu: a full-screen panel (ui.md: on a phone the site's header becomes a full-screen
 * menu). A <details>, so it opens without script; `MenuEnhance` adds Escape, the close button and
 * focus return. Pages, then languages, then the one button; groups are lists whose items keep a
 * 4 px gap and 6 px padding (stacked items never touch); the current page carries its tint.
 */
function PhoneMenu({ ctx }: { ctx: SiteCtx }) {
  const { doc } = ctx;
  const links = doc.header.links.filter((l) => t(ctx, l.label));
  if (!links.length && ctx.languages.length < 2 && !doc.header.button) return null;
  return (
    <details className="st-menuwrap" data-st-menu="">
      <summary className="st-menubtn">
        <Ic name="menu" />
        {ctx.v2.menu}
      </summary>
      <div className="st-menu-panel" role="dialog" aria-label={ctx.v2.menu}>
        <div className="st-menu-top">
          <Logo ctx={ctx} />
          <button className="st-menubtn" data-st-menu-close="" type="button">
            <Ic name="close" />
            {ctx.frame.closeMenu}
          </button>
        </div>
        <nav aria-label={ctx.labels.headerNav} className="st-menu">
          {links.length ? (
            <>
              <h2 className="st-menu-h">{ctx.frame.pages}</h2>
              <ul className="st-menu-l">
                <li>
                  <a
                    aria-current={isCurrent(ctx, "/") ? "page" : undefined}
                    href={hrefIn(ctx, "/")}
                  >
                    <Ic name="home" />
                    {ctx.labels.home}
                  </a>
                </li>
                {links.map((l, i) => (
                  <li key={i}>
                    <SiteLink ctx={ctx} current={isCurrent(ctx, l.href)} link={l} />
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {ctx.languages.length > 1 ? (
            <>
              <h2 className="st-menu-h">{ctx.frame.language}</h2>
              <ul className="st-menu-l">
                {ctx.languages.map((l) => (
                  <li key={l}>
                    <LangLink ctx={ctx} to={l} />
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </nav>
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

export function SiteFooter({ ctx }: { ctx: SiteCtx }) {
  const { doc } = ctx;
  const tagline = t(ctx, doc.footer.tagline);
  const links = doc.footer.links.filter((l) => t(ctx, l.label));
  const explore = doc.header.links.filter((l) => t(ctx, l.label));
  return (
    <footer className="st-foot dark">
      <div className="st-wrap">
        <div className="st-foot-top">
          <div className="col g12" style={{ alignItems: "flex-start" }}>
            <Logo ctx={ctx} />
            {tagline ? (
              <p className="st-small st-muted" style={{ maxWidth: "30em" }}>
                {tagline}
              </p>
            ) : null}
            {ctx.languages.length > 1 ? (
              <nav aria-label={ctx.labels.languages} className="st-langs">
                {ctx.languages.map((l) => (
                  <LangLink ctx={ctx} key={l} to={l} />
                ))}
              </nav>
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
        <div className="st-foot-bottom">
          <span>
            {fill(ctx.frame.copyright, { year: ctx.now.getUTCFullYear(), name: ctx.academy.name })}
          </span>
          <span className="st-powered" lang="en">
            <span lang={ctx.locale}>{ctx.frame.poweredBy}</span> <b>Academorix</b>
          </span>
        </div>
      </div>
    </footer>
  );
}
