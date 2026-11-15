import { playUrl } from "@/lib/app-links";
import { fill } from "@/lib/strings/frame";

import type { SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { AppBannerEnhance } from "./banner-enhance";
import { AppIcon, appHref, appOf, appWords, getAppTitle } from "./parts";

/*
 * The app banner on phones (canvas SiteAppBanner, EditorApp "Show the app banner on phones"): a
 * slim bar above the page with the app's icon, its name, one line and Get. For the academy's own
 * app, Safari on an iPhone shows Apple's own banner instead (the `apple-itunes-app` tag, set in
 * the page's metadata) and this bar stays hidden there; everywhere else this bar. The Academorix
 * app reads "Get the Academorix app, then find <academy>" and its Get opens the landing's `/app`
 * with the academy chosen, which picks the store.
 *
 * It starts hidden and only a phone-width page with script shows it (AppBannerEnhance): closed
 * once, it stays closed on that device (the browser's own storage, no cookie, nothing sent). It
 * sits in the page's flow, so it never covers the sticky booking bar.
 */
export function AppBanner({ ctx }: { ctx: SiteCtx }) {
  const app = appOf(ctx);
  if (!app || app.phones === false || ctx.preview) return null;
  const w = appWords(ctx);
  const own = app.which === "own";
  const href = own ? playUrl(app.playPackage, null) : appHref(ctx, app);
  if (!href) return null;
  return (
    <aside
      aria-label={w.getTheApp}
      className="ap-bnr"
      data-own={own ? "1" : undefined}
      data-st-appbar=""
      hidden
    >
      <button aria-label={w.closeBanner} className="ap-x" data-st-appbar-x="" type="button">
        <Ic name="close" />
      </button>
      <AppIcon app={app} ctx={ctx} />
      <span className="t">
        <b lang={own ? undefined : "en"}>{app.name}</b>
        <span>
          {own ? fill(w.bannerOwn, { academy: ctx.academy.name }) : getAppTitle(ctx, app)}
        </span>
      </span>
      <a
        aria-label={`${
          own
            ? fill(w.bannerOwnLabel, { app: app.name })
            : fill(w.bannerSharedLabel, { academy: ctx.academy.name })
        } ${ctx.v2.newTab}`}
        className="st-btn st-btn-sm st-btn-ghost"
        href={href}
        rel="noopener noreferrer"
        target="_blank"
      >
        {w.get}
      </a>
      <AppBannerEnhance />
    </aside>
  );
}

/**
 * The footer's app line (canvas SiteSectionsText "Footer app line", SiteTimetable, SiteLegal):
 * "Get the Elite Sports app", one line, and the stores' official badges as pictures.
 */
export function FootAppLine({ ctx }: { ctx: SiteCtx }) {
  const app = appOf(ctx);
  if (!app) return null;
  const w = appWords(ctx);
  const apple = /^\d{6,12}$/.test(app.appStoreId)
    ? `https://apps.apple.com/app/id${app.appStoreId}`
    : null;
  const play = playUrl(app.playPackage, app.academy);
  return (
    <div className="st-appline">
      <div className="st-appline-w">
        <b>{getAppTitle(ctx, app)}</b>
        <span>{w.footLine}</span>
      </div>
      <span className="st-badges">
        {apple ? (
          <a className="st-badge" href={apple} rel="noopener noreferrer" target="_blank">
            <img
              alt={`${fill(w.appStoreLabel, { app: app.name })} ${ctx.v2.newTab}`}
              height={40}
              src="/v3/badges/app-store.svg"
              width={120}
            />
          </a>
        ) : null}
        {play ? (
          <a className="st-badge" href={play} rel="noopener noreferrer" target="_blank">
            <img
              alt={`${fill(w.playLabel, { app: app.name })} ${ctx.v2.newTab}`}
              height={40}
              src="/v3/badges/google-play.svg"
              width={135}
            />
          </a>
        ) : null}
      </span>
    </div>
  );
}
