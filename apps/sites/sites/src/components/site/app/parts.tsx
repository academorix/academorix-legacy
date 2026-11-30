import type { PublicSiteApp } from "@academorix/domain";

import {
  appLink,
  appStoreUrl,
  landingOrigin,
  playUrl,
  printedLink,
} from "@/src/functions/app-links.function";
import { commaOf, isRtl } from "@/src/functions/locales.function";
import { fill, type KindsStrings } from "@/src/functions/words.function";

import type { SiteCtx } from "../ctx";
import { ExtLink } from "../ext";
import { Ic } from "../icons";
import { Crest, PhoneStatus, QrCode } from "../media";

/*
 * The app pieces every place shares (canvas SiteGetApp, SiteAppBanner, SiteAppDone): the app's
 * icon (the academy's crest for its own app, the Academorix bars for the shared app), the two store
 * badges, the QR code with its printed link. The app is the document's `app` (marketing's
 * `sitePromotedApp`); nothing here is chosen by hand. The app pieces' own classes (`ap-*`, the
 * phone picture) live in a second stylesheet, `/v3/app.css`, linked by the parts that draw them
 * (`AppSheet`), so the site's one sheet stays in its budget.
 */

export const appWords = (ctx: Pick<SiteCtx, "words">): KindsStrings => ctx.words.kinds;

/** The app the site promotes, or null when the service sent none. */
export const appOf = (ctx: SiteCtx): PublicSiteApp | null => ctx.doc.app ?? null;

/** The link a family opens or scans (the site's `/app`, or the landing's with the academy). */
export const appHref = (ctx: SiteCtx, app: PublicSiteApp): string =>
  appLink(app, ctx.origin, landingOrigin(process.env.ACADEMORIX_APP_ENV));

/** The app pieces' stylesheet (React puts it in the head once, however many parts ask). */
export function AppSheet() {
  return <link href="/v3/generated/app.css?v=3" precedence="default" rel="stylesheet" />;
}

/** "Get the Elite Sports app" or "Get the Academorix app, then find Dunes Swim School". */
export const getAppTitle = (ctx: SiteCtx, app: PublicSiteApp): string => {
  const w = appWords(ctx);
  return app.which === "own"
    ? fill(w.getOwn, { app: app.name }, ctx.locale)
    : fill(w.getShared, { academy: ctx.academy.name }, ctx.locale);
};

/** The app's icon: the academy's crest (its own app) or the Academorix bars (the shared app). */
export function AppIcon({
  ctx,
  app,
  size,
}: {
  ctx: SiteCtx;
  app: PublicSiteApp;
  size?: "lg" | "xl";
}) {
  const w = appWords(ctx);
  const cls = [
    "ap-ic",
    app.which === "own" ? null : "ap-ax",
    size === "lg" ? "ap-lg" : size === "xl" ? "ap-xl" : null,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <span aria-label={fill(w.appIcon, { app: app.name }, ctx.locale)} className={cls} role="img">
      {app.which === "own" ? (
        <Crest logo={ctx.academy.logo} name={ctx.academy.name} />
      ) : (
        <span>
          <i />
          <i />
          <i />
        </span>
      )}
    </span>
  );
}

/**
 * The two store badges, each the app's own listing in a new tab. The app section can switch either
 * off (board EditorSectionAppDownload "App Store badge", "Google Play badge"): `show` says which
 * stay; both off draws nothing.
 */
export function StoreBadges({
  ctx,
  app,
  small,
  show,
}: {
  ctx: SiteCtx;
  app: PublicSiteApp;
  small?: boolean;
  show?: { appStore?: boolean; googlePlay?: boolean };
}) {
  const w = appWords(ctx);
  const apple = show?.appStore === false ? null : appStoreUrl(app.appStoreId);
  const play = show?.googlePlay === false ? null : playUrl(app.playPackage, app.academy);
  if (!apple && !play) return null;
  const cls = small ? "ap-badge ap-sm" : "ap-badge";
  // The link's name starts with the words the badge shows ("Download on the App Store"), then the
  // app (WCAG 2.5.3: the visible label is in the name).
  const comma = commaOf(ctx.locale);
  const named = (lead: string, store: string) => `${lead} ${store}${comma}${app.name}`;
  const store = (name: string) =>
    isRtl(ctx.locale) ? (
      <b dir="ltr" lang="en">
        {name}
      </b>
    ) : (
      name
    );
  return (
    <div className="ap-badges">
      {apple ? (
        <ExtLink
          className={cls}
          href={apple}
          label={named(w.appStoreSmall, "App Store")}
          rel="noopener noreferrer"
          v2={ctx.v2}
        >
          <Ic name="apple" />
          <span>
            <small>{w.appStoreSmall}</small> {store("App Store")}
          </span>
        </ExtLink>
      ) : null}
      {play ? (
        <ExtLink
          className={cls}
          href={play}
          label={named(w.playSmall, "Google Play")}
          rel="noopener noreferrer"
          v2={ctx.v2}
        >
          <Ic name="googlePlay" />
          <span>
            <small>{w.playSmall}</small> {store("Google Play")}
          </span>
        </ExtLink>
      ) : null}
    </div>
  );
}

/** "On a computer?": the QR code of the app link, its words and the link as printed. */
export function AppQr({
  ctx,
  app,
  layout,
  lead,
  label,
}: {
  ctx: SiteCtx;
  app: PublicSiteApp;
  /** `v`: stacked (the own app's section and page); `sm`: the smaller row. */
  layout: "v" | "sm";
  lead: string;
  label?: string;
}) {
  const w = appWords(ctx);
  const href = appHref(ctx, app);
  return (
    <div className={layout === "v" ? "ap-qr ap-v" : "ap-qr ap-sm"}>
      <span
        aria-label={label ?? fill(w.qrFor, { app: app.name }, ctx.locale)}
        className="code"
        role="img"
      >
        <QrCode text={href} />
      </span>
      <span className="t">
        <b className="st-h4">{w.computer}</b>
        <span className="st-small st-muted">{lead}</span>
        <span className="ap-applink" dir="ltr">
          {printedLink(href)}
        </span>
      </span>
    </div>
  );
}

/** The seven things families do in the app, with the boards' glyphs. */
export const FEAT_ICONS = ["week", "reply", "pay", "codes", "sign", "message", "card"] as const;

export function AppFeats({ ctx, cols }: { ctx: SiteCtx; cols?: "c4" }) {
  const w = appWords(ctx);
  return (
    <ul className={cols ? "ap-feats ap-c4" : "ap-feats"}>
      {w.feats.map((f, i) => (
        <li key={f.title}>
          <span aria-hidden="true" className="ap-fi">
            <Ic name={FEAT_ICONS[i] ?? "check"} size={18} />
          </span>
          <span>
            <b>{f.title}</b>
            {f.body}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** "Got an invite? Open it on your phone. …" */
export function InviteLine({
  ctx,
  app,
  muted,
}: {
  ctx: SiteCtx;
  app: PublicSiteApp;
  muted?: boolean;
}) {
  const w = appWords(ctx);
  return (
    <p className={muted ? "row g8 top-a st-small st-muted" : "row g8 top-a st-small"}>
      <Ic name="invite" size={18} />
      <span>
        <b>{w.invitePrefix}</b> {app.which === "own" ? w.inviteOwn : w.inviteShared}
      </span>
    </p>
  );
}

/**
 * The academy's own app on a phone (canvas SiteGetApp, the own app's section): the iPhone frame
 * with "This week" for two children of the fictional cast, a reply, fees to pay, a form to sign and
 * a message, under the academy's crest and app name. A picture: one accessible name, the screen
 * itself hidden from assistive technology.
 */
export function AppPhone({ ctx, app }: { ctx: SiteCtx; app: PublicSiteApp }) {
  const p = appWords(ctx).phone;
  const tabs = ["home", "calendar", "pay", "message", "person"] as const;
  return (
    <div aria-label={fill(p.label, { app: app.name }, ctx.locale)} className="fr-iphone" role="img">
      <span aria-hidden="true" className="fr-btns">
        <i />
        <i />
        <i />
        <i />
      </span>
      <div aria-hidden="true" className="fr-screen">
        <span className="fr-island" />
        <div className="fr-sbar" dir="ltr">
          <span>9:41</span>
          <PhoneStatus />
        </div>
        <header className="fr-glass-nav">
          <div className="fr-nav-bar">
            <span className="fr-nav-btn gp-acad">
              <Crest logo={ctx.academy.logo} name={ctx.academy.name} size="sm" />
              {app.name}
            </span>
            <span className="fr-nav-title">{p.week}</span>
            <span className="fr-nav-btn icon">
              <Ic name="more" />
            </span>
          </div>
          <b className="fr-nav-large">{p.week}</b>
        </header>
        <div className="gp-ios">
          <div className="gp-card">
            <span className="gp-sub">{p.c1Sub}</span>
            <b>{p.c1Day}</b>
            <span className="gp-sub">{ctx.academy.name}</span>
            <span className="row g8 gp-acts">
              <span className="gp-btn">{p.coming}</span>
              <span className="gp-btn gp-ghost">{p.cantCome}</span>
            </span>
          </div>
          <div className="gp-card">
            <span className="gp-sub">{p.c2Sub}</span>
            <b>{p.c2Title}</b>
            <span className="row gp-acts">
              <span className="gp-btn">{p.pay}</span>
            </span>
          </div>
          <div className="gp-card">
            <span className="gp-sub">{p.c3Sub}</span>
            <b>{p.c3Title}</b>
            <span className="gp-sub">{p.c3Due}</span>
          </div>
          <div className="gp-card">
            <span className="gp-sub">{p.c4Sub}</span>
            <b>{p.c4Title}</b>
          </div>
        </div>
        <div className="fr-glass-tabbar">
          {p.tabs.map((tab, i) => (
            <span className={i === 0 ? "fr-tab on" : "fr-tab"} key={tab}>
              <Ic name={tabs[i] ?? "home"} />
              {tab}
            </span>
          ))}
        </div>
        <span className="fr-homeind" />
      </div>
    </div>
  );
}
