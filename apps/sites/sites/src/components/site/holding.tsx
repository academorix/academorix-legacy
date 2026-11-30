import {
  REGISTRY_SPORTS,
  shareSportName,
  type PublicSiteDocument,
  type PublicSitePage,
  type SiteLocale,
} from "@academorix/domain";

import { siteDate, siteList } from "@/src/functions/intl.function";
import { LOCALES, shareLocale } from "@/src/functions/locales.function";
import { SITE_ACCESS_PATH, isAccessNotice } from "@/src/functions/site-access.function";
import type { HoldingSite } from "@/src/functions/site.function";
import { httpsUrl, localizeHref } from "@/src/functions/site-url.function";
import { fill, hasOwnWords } from "@/src/functions/words.function";

import { formsConfig } from "./booking-forms/api";
import { telHref } from "./booking/model";
import { ctxWords, type SiteCtx, type SiteQuery } from "./ctx";
import { SiteFooter, SiteHeader, SkipLink } from "./frame";
import { Ic } from "./icons";
import { SiteNavLink } from "./nav-link";
import { SiteButton } from "./site-button";
import { EnquiryWidgetBody } from "./widgets/forms-enquiry";

/*
 * The holding page of an academy site that is not live (Website → Visibility; marketing
 * site-visibility.ts, ui.md "Public academy sites: the holding page"). The academy's own frame
 * (header with its logo and name, the language menu, the footer) around one state block:
 *
 *   coming_soon  "Coming soon", the academy's sports, "Notify me when we open" (the site's own
 *                question form: its code, its checks, its lead in the academy's enquiries; nothing
 *                new is kept) and the contact details the academy typed for this page
 *   password     the password form: a plain POST to the Worker's `/~site-access` (no script), the
 *                refused try's notice from `?access=`; the API decides, never this page
 *   maintenance  "We'll be back soon" and the end time, when the academy set one
 *
 * Drawn on every path of the host (the site's pages are not served). Never indexed: the page says
 * noindex, and robots.txt, the sitemap and llms.txt close for the host (src/app/robots.ts …). Plain
 * server-rendered markup in the theming kit's classes; every word from the catalogue.
 */

/** Where the notify form lives in place (its code and "done" come back there): the contact page. */
const NOTIFY_HOME = "/contact";

/** The languages the holding page offers: the site's own first, then the catalogue's written ones. */
function holdingLanguages(held: HoldingSite): SiteLocale[] {
  const own = held.academy.defaultLocale;
  return LOCALES.filter((l) => l === own || hasOwnWords(held.words, l));
}

/** The empty document the frame is drawn with: no page, no link, the academy's languages. */
function holdingDocument(held: HoldingSite): PublicSiteDocument {
  return {
    schema: 2,
    defaultLocale: held.academy.defaultLocale,
    locales: holdingLanguages(held),
    design: { preset: "bold", mode: "system" },
    announcement: null,
    header: { links: [], button: null },
    footer: { links: [] },
    pages: [],
    seo: { noIndex: true },
  };
}

/** A sport's name in the visited language from the registry; null for a key it doesn't know. */
function sportOf(key: string, locale: SiteLocale): string | null {
  const known = REGISTRY_SPORTS.find((k) => k === key);
  return known ? shareSportName(known, shareLocale(locale)) : null;
}

/** The context the frame and the notify form read, built from the holding answer. */
export function holdingCtx(
  held: HoldingSite,
  locale: SiteLocale,
  path: string,
  now: Date,
  query: SiteQuery,
): SiteCtx {
  const doc = holdingDocument(held);
  const page: PublicSitePage = { id: "holding", path, title: {}, sections: [] };
  return {
    doc,
    page,
    locale,
    fallback: doc.defaultLocale,
    languages: doc.locales,
    ...ctxWords(
      { words: held.words, terms: { trial: null, vat: null }, academyMark: null },
      locale,
    ),
    live: null,
    now,
    academy: {
      name: held.academy.name,
      logo: httpsUrl(held.academy.logoUrl),
      brand: held.academy.brandColor,
    },
    path,
    missing: true,
    query,
  };
}

export async function HoldingPage({
  held,
  locale,
  path,
  query,
  now,
}: {
  held: HoldingSite;
  locale: SiteLocale;
  /** The visited path without its language (`/`, `/contact`). */
  path: string;
  query: SiteQuery;
  /** The moment this page is rendered on the server: the caller reads it once. */
  now: Date;
}) {
  const ctx = holdingCtx(held, locale, path, now, query);
  const w = ctx.frame.holding;
  const name = held.academy.name;
  const title =
    held.mode === "password"
      ? w.passwordTitle
      : held.mode === "maintenance"
        ? w.maintenanceTitle
        : w.comingTitle;
  const body =
    held.mode === "password"
      ? w.passwordBody
      : held.mode === "maintenance"
        ? w.maintenanceBody
        : w.comingBody;
  const sports = held.sports.flatMap((k) => sportOf(k, locale) ?? []);
  return (
    <>
      <SkipLink ctx={ctx} />
      <SiteHeader ctx={ctx} />
      <main className="st-main" id="content" tabIndex={-1}>
        <div className="st-wrap">
          <div className="st-state" data-holding={held.mode}>
            <span aria-hidden="true" className="st-state-mark">
              <i />
              <i />
              <i />
            </span>
            {sports.length ? (
              <p className="st-eyebrow">{siteList(locale, [...new Set(sports)])}</p>
            ) : null}
            <h1 className="st-h1">{title}</h1>
            <p className="st-body st-muted">{fill(body, { name }, locale)}</p>
            {held.mode === "maintenance" && held.maintenanceUntil ? (
              <p className="st-small">
                <Ic name="clock" size={16} />{" "}
                {fill(
                  w.maintenanceUntil,
                  {
                    time: siteDate(locale, new Date(held.maintenanceUntil), {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: held.timeZone,
                    }),
                  },
                  locale,
                )}
              </p>
            ) : null}
            {held.mode === "password" ? <PasswordForm ctx={ctx} /> : null}
            {held.mode === "coming_soon" && held.notify ? <Notify ctx={ctx} name={name} /> : null}
            <Contact ctx={ctx} held={held} />
          </div>
        </div>
      </main>
      <SiteFooter ctx={ctx} />
    </>
  );
}

/**
 * "Notify me when we open": the site's question form in place (its section look), on the contact
 * page and on any page that may load the security check. Elsewhere, when the academy uses
 * Cloudflare's check (which only the form pages may load), a button to the contact page.
 */
async function Notify({ ctx, name }: { ctx: SiteCtx; name: string }) {
  const w = ctx.frame.holding;
  const cfg = await formsConfig("enquiry");
  if (!cfg?.on) return null;
  const here = ctx.path === NOTIFY_HOME;
  return (
    <section aria-labelledby="holding-notify" className="sx-formbox">
      <div className="st-sec-h">
        <h2 className="st-h3" id="holding-notify">
          {w.notifyTitle}
        </h2>
        <p className="st-small st-muted">{fill(w.notifyBody, { name }, ctx.locale)}</p>
      </div>
      {here || !cfg.challengeKey ? (
        <EnquiryWidgetBody
          base={NOTIFY_HOME}
          ctx={{ ...ctx, w: ctx.words.widgets, embed: null }}
          query={ctx.query ?? {}}
          section={{ id: "holding-notify", doneText: fill(w.notifyDone, { name }, ctx.locale) }}
        />
      ) : (
        <div className="st-actions" data-st-primary="">
          <SiteNavLink
            className="st-btn"
            href={localizeHref(NOTIFY_HOME, ctx.locale, ctx.fallback)}
          >
            {w.notifyStart}
            <Ic className="dir" name="chevronEnd" size={16} />
          </SiteNavLink>
        </div>
      )}
    </section>
  );
}

/**
 * The password form: a plain POST to the Worker (no script needed), the page to come back to in
 * `next`, the refused try's notice from `?access=`. The password field is the one field look.
 */
function PasswordForm({ ctx }: { ctx: SiteCtx }) {
  const w = ctx.frame.holding;
  const asked = ctx.query?.access;
  const notice = isAccessNotice(asked) ? asked : null;
  const message =
    notice === "wrong"
      ? w.passwordWrong
      : notice === "wait"
        ? w.passwordWait
        : notice === "off"
          ? w.passwordOff
          : null;
  return (
    <form action={SITE_ACCESS_PATH} className="st-form" method="post">
      <input name="next" type="hidden" value={localizeHref(ctx.path, ctx.locale, ctx.fallback)} />
      {message ? (
        <div className="notice warn" role="alert">
          <Ic name="warning" size={18} />
          <span>{message}</span>
        </div>
      ) : null}
      <label className="field">
        <span>{w.passwordLabel}</span>
        <input
          aria-invalid={notice === "wrong" || undefined}
          autoComplete="current-password"
          className="input"
          dir="ltr"
          maxLength={128}
          name="password"
          required
          type="password"
        />
      </label>
      <SiteButton className="st-btn" type="submit">
        <Ic name="lock" size={16} />
        {w.passwordOpen}
      </SiteButton>
    </form>
  );
}

/** The contact details the academy typed for this page: plain links, numbers kept left to right. */
function Contact({ ctx, held }: { ctx: SiteCtx; held: HoldingSite }) {
  const { phone, email } = held.contact;
  if (!phone && !email) return null;
  const s = ctx.words.sections;
  return (
    <section aria-labelledby="holding-contact">
      <h2 className="st-h4" id="holding-contact">
        {ctx.frame.holding.contactTitle}
      </h2>
      <ul className="st-contact-links">
        {phone ? (
          <li>
            <Ic name="phone" size={16} /> <span className="st-small st-muted">{s.call}</span>{" "}
            <SiteNavLink plain className="st-link" dir="ltr" href={telHref(phone)}>
              {phone}
            </SiteNavLink>
          </li>
        ) : null}
        {email ? (
          <li>
            <Ic name="mail" size={16} /> <span className="st-small st-muted">{s.email}</span>{" "}
            <SiteNavLink
              plain
              className="st-link st-break"
              dir="ltr"
              href={`mailto:${email}`}
              lang="en"
            >
              {email}
            </SiteNavLink>
          </li>
        ) : null}
      </ul>
    </section>
  );
}
