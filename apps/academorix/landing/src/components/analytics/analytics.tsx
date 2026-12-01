"use client";

import {
  ACADEMORIX_EVENTS,
  createAnalytics,
  createConsentStore,
  debugAdapter,
  type AnalyticsAdapter,
  type ConsentState,
  type TrackedEvent,
} from "@academorix/analytics";
import {
  adCookies,
  AnalyticsProvider,
  ga4Adapter,
  gclidFromSearch,
  googleAdsAdapter,
  linkedInInsightAdapter,
  loadPostHogModule,
  localStorageConsent,
  metaPixelAdapter,
  posthogWebAdapter,
  snapPixelAdapter,
  tiktokPixelAdapter,
  useAnalytics,
  useTrackPage,
} from "@academorix/analytics/web";
import Link from "@/src/components/land/kit/page-link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { LandConsent } from "@/src/components/land/states/consent";
import { useSiteCopy } from "@/src/components/site/site-copy";
import { localePath } from "@/src/functions/i18n/locale.function";
import {
  adsOptOut,
  enforcePrivatePath,
  fbqOptOut,
  gtagOptOut,
  guardDestination,
  ttqOptOut,
  watchHistoryNavigation,
  type GuardedDestination,
} from "@/src/functions/analytics-private-guard.function";
import {
  drainPrivateCta,
  PRIVATE_CTA_AREA,
  tallyPrivateCta,
  type TallyStorage,
} from "@/src/functions/analytics-private-cta.function";
import { adPixelConfig } from "@/src/functions/ad-pixels.function";
import {
  isPrivatePath,
  maskClickHref,
  maskPrivatePath,
} from "@/src/functions/recognition/private-path.function";
import { isTokenPage } from "@/src/functions/recognition/token-pages.function";

/*
 * Landing analytics: GA4 (+ Search Console) is the landing's provider; PostHog only if its
 * key is set. Ad pixels (Meta Pixel, Google Ads, Snap, TikTok, LinkedIn Insight) need their own "Advertising" yes. Ids come
 * from env NAMES — `NEXT_PUBLIC_GA_ID`, `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_META_PIXEL_ID`,
 * `NEXT_PUBLIC_GOOGLE_ADS_ID` + `NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL`, `NEXT_PUBLIC_SNAP_PIXEL_ID`,
 * `NEXT_PUBLIC_TIKTOK_PIXEL_ID`, `NEXT_PUBLIC_LINKEDIN_PARTNER_ID` (+ `NEXT_PUBLIC_LINKEDIN_SIGNUP_CONVERSION_ID`)
 * — set per environment by a human. There is no Google Tag Manager: a container lets anyone add a
 * tag past the consent and PII rules. With none, events go to the local debug adapter. Nothing is loaded or sent before
 * the consent banner is answered; no replay on the landing. The Advertising answer is shared
 * with the console's sign-up through the `amx_ad` / `amx_gclid` cookies on
 * `NEXT_PUBLIC_COOKIE_DOMAIN` (`AdAttributionCookies` below).
 *
 * Private paths (`isPrivatePath`: pay, join, share, signing, certificate, check, magic link) load
 * and fire NO destination: gtag.js, the Meta Pixel and posthog-js read the real address themselves,
 * so a token in the path would reach them. Every destination adapter is wrapped by
 * `guardDestination` (`src/functions/analytics-private-guard.function.ts`); `PrivatePathGuard` below re-evaluates on
 * each navigation and forces a full page load when a loaded destination meets a private path.
 * Back and Forward (and a back-forward cache restore) are not link clicks and not router pushes:
 * `watchHistoryNavigation` (installed in `buildAnalytics`, before any destination can load) listens
 * to `popstate` and `pageshow` in the capture phase and applies the opt-out flags and the reload
 * synchronously, before a destination's own history listener runs. The adapters already ask for no
 * automatic page view (GA4 `send_page_view: false`, Meta `autoConfig` off and `disablePushState`, so
 * the pixel does not hook `history.pushState` for a page view of its own). A form that goes to a
 * private address (the certificate check) does a full page load, never a router push. A destination
 * that was loaded and then withdrawn stays `loaded`: its opt-out flag is set at the withdrawal and a
 * private path still forces the full load. The switches are `ga-disable-<id>` for GA4 only, gtag
 * consent denied for Google Ads (`ga-disable` is documented for analytics ids, not the `AW-` id),
 * and `fbq` revoke for Meta. PostHog has no switch from outside the package: for posthog-js the
 * full page load is the only control on a private path (the guard drops our own events there).
 *
 * Residual risk (owed to the analytics package lane, owner checklist item 18): a destination that
 * is already loaded can still read the private address in the instant between the history change
 * and its own handler, and GA4's enhanced measurement "page changes based on browser history
 * events" is a property setting this app cannot switch off. The proper fix is an explicit masked
 * `page_location` on every destination event, in the package.
 */
const onPrivatePath = () =>
  typeof window !== "undefined" && isPrivatePath(window.location.pathname);
/** This tab's sessionStorage, or nothing when it is blocked (private window, blocked site data). */
const tabStorage = (): TallyStorage | undefined => {
  try {
    return typeof window === "undefined" ? undefined : window.sessionStorage;
  } catch {
    return undefined;
  }
};
const analyticsOn = (s: ConsentState) => s.status === "set" && s.choices.analytics;
// G13 / ACA-2109: no advertising pixel loads in production for the pilot (`src/functions/ad-pixels.function.ts`).
const {
  metaPixelId,
  googleAdsId,
  googleAdsSignupLabel,
  snapPixelId,
  tiktokPixelId,
  linkedInPartnerId,
  linkedInSignupConversionId,
  offerAdvertising: OFFER_ADVERTISING,
} = adPixelConfig({
  NODE_ENV: process.env.NODE_ENV,
  NEXT_PUBLIC_META_PIXEL_ID: process.env.NEXT_PUBLIC_META_PIXEL_ID,
  NEXT_PUBLIC_GOOGLE_ADS_ID: process.env.NEXT_PUBLIC_GOOGLE_ADS_ID,
  NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL: process.env.NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL,
  NEXT_PUBLIC_SNAP_PIXEL_ID: process.env.NEXT_PUBLIC_SNAP_PIXEL_ID,
  NEXT_PUBLIC_TIKTOK_PIXEL_ID: process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID,
  NEXT_PUBLIC_LINKEDIN_PARTNER_ID: process.env.NEXT_PUBLIC_LINKEDIN_PARTNER_ID,
  NEXT_PUBLIC_LINKEDIN_SIGNUP_CONVERSION_ID: process.env.NEXT_PUBLIC_LINKEDIN_SIGNUP_CONVERSION_ID,
});

/** The landing's one ad conversion: a sign-up CTA clicked (the sign-up itself is server-side). */
const isSignupStart = (e: TrackedEvent) =>
  e.name === "funnel_step" && e.props.step === "sign_up_started";

/** The listeners of the last `buildAnalytics` call (a second call, as in dev strict mode, replaces them). */
let detachHistoryWatch: (() => void) | undefined;

function buildAnalytics() {
  const gaId = process.env.NEXT_PUBLIC_GA_ID;
  const posthogKey = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  const adapters: AnalyticsAdapter[] = [];
  const guards: GuardedDestination[] = [];
  // Every destination goes through the guard: nothing loads or fires on a private path.
  const destination = (adapter: AnalyticsAdapter, setOptOut?: (off: boolean) => void) => {
    const guarded = guardDestination(adapter, { isPrivate: onPrivatePath, setOptOut });
    guards.push(guarded);
    adapters.push(guarded);
  };
  if (gaId) destination(ga4Adapter({ measurementId: gaId }), gtagOptOut([gaId]));
  if (posthogKey) destination(posthogWebAdapter({ apiKey: posthogKey, load: loadPostHogModule }));
  if (metaPixelId)
    destination(
      metaPixelAdapter({
        pixelId: metaPixelId,
        conversion: (e) => (isSignupStart(e) ? "Lead" : null),
      }),
      fbqOptOut(),
    );
  if (googleAdsId && googleAdsSignupLabel)
    destination(
      googleAdsAdapter({
        conversionId: googleAdsId,
        conversion: (e) => (isSignupStart(e) ? googleAdsSignupLabel : null),
      }),
      adsOptOut(),
    );
  // Snap and LinkedIn have no revoke call: their adapters stop sending at once and the private-path
  // guard's full page load ends the library, so they need no outside switch.
  if (snapPixelId)
    destination(
      snapPixelAdapter({
        pixelId: snapPixelId,
        conversion: (e) => (isSignupStart(e) ? "SIGN_UP" : null),
      }),
    );
  if (tiktokPixelId)
    destination(
      tiktokPixelAdapter({
        pixelId: tiktokPixelId,
        conversion: (e) => (isSignupStart(e) ? "ClickButton" : null),
      }),
      ttqOptOut(),
    );
  if (linkedInPartnerId)
    destination(
      linkedInInsightAdapter({
        partnerId: linkedInPartnerId,
        conversion: (e) =>
          isSignupStart(e) && linkedInSignupConversionId !== undefined
            ? linkedInSignupConversionId
            : null,
      }),
    );
  // Before the consent store can start any destination: Back or Forward onto a private page.
  if (typeof window !== "undefined") {
    detachHistoryWatch?.();
    detachHistoryWatch = watchHistoryNavigation(window, () =>
      enforcePrivatePath(guards, {
        isPrivate: onPrivatePath,
        reload: () => window.location.reload(),
      }),
    );
  }
  if (adapters.length === 0 || process.env.NODE_ENV !== "production")
    adapters.push(debugAdapter({ silent: process.env.NODE_ENV === "production" }));
  const analytics = createAnalytics({
    catalog: ACADEMORIX_EVENTS,
    adapters,
    consent: createConsentStore({ storage: localStorageConsent("academorix.landing.consent") }),
    context: { surface: "landing" },
    replayBlockedRoutes: [/.*/], // the landing never records replay
  });
  return { analytics, guards };
}

/**
 * Keeps the destinations off private paths. On every navigation each guard starts its library on a
 * public path and switches it off on a private one. A library already loaded cannot be stopped
 * from reading `location.href`, so (1) a plain click on an internal link to a private path is made
 * a full page load, and (2) a client navigation that still lands on a private path (a router push)
 * reloads the page. After the load nothing is started there. A private address reached directly
 * (an email link, a QR code) never starts a destination at all.
 */
function PrivatePathGuard({ guards }: { guards: readonly GuardedDestination[] }) {
  const path = usePathname();
  useEffect(() => {
    if (path === undefined) return; // `path` is the trigger: every navigation re-evaluates
    enforcePrivatePath(guards, {
      isPrivate: onPrivatePath,
      reload: () => window.location.reload(),
    });
  }, [guards, path]);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
        return;
      if (!guards.some((g) => g.loaded)) return;
      const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      let url: URL;
      try {
        url = new URL(a.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin || !isPrivatePath(url.pathname)) return;
      e.preventDefault();
      e.stopPropagation();
      window.location.assign(url.href);
    };
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, [guards]);
  return null;
}

/**
 * A loaded ad library cannot be unloaded, and Snap, LinkedIn and TikTok send their own page and
 * click traffic whatever our adapter does (seen in a headless run, 25 Nov). So a withdrawn
 * Advertising yes with a library loaded ends in a full page load: the one control that stops them.
 */
function WithdrawalReload({ guards }: { guards: readonly GuardedDestination[] }) {
  const analytics = useAnalytics();
  useEffect(() => {
    if (!analytics) return;
    let was =
      analytics.consent.get().status === "set" && analytics.consent.get().choices.advertising;
    return analytics.consent.subscribe((s) => {
      const now = s.status === "set" && s.choices.advertising;
      const withdrawn = was && !now;
      was = now;
      if (withdrawn && guards.some((g) => g.category === "advertising" && g.loaded))
        window.location.reload();
    });
  }, [analytics, guards]);
  return null;
}

function PageViews() {
  // A certificate number or a QR token in the address is a credential: only its route is counted.
  const path = usePathname();
  useTrackPage(path ? maskPrivatePath(path) : path);
  return null;
}

/**
 * CTA clicks, by delegation: any element with `data-cta="<id>"` (CtaLink sets it) sends a
 * `click` when activated — links fire `click` on Enter too, so keyboard use counts. One
 * listener instead of wrapping every CTA in a client component inside server-rendered pages.
 *
 * On a private page nothing is tracked (WEB-T10, lead ruling 19 Nov: privacy over measurement):
 * with analytics on, the click is only counted by its CTA id in this tab (`analytics-private-cta.ts`)
 * and `PrivateCtaTally` sends the count from the next public page, with no page, href or area.
 */
function CtaClicks() {
  const analytics = useAnalytics();
  useEffect(() => {
    if (!analytics) return;
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>("[data-cta]");
      if (!el) return;
      if (onPrivatePath()) {
        if (analyticsOn(analytics.consent.get())) tallyPrivateCta(tabStorage(), el.dataset.cta);
        return;
      }
      const href = el.getAttribute("href");
      // An internal address only, through the same masking as the page path: a pay link or a join
      // link is a credential in the path (and `?redirect_status=` a query we never send).
      const sentHref = maskClickHref(href);
      analytics.track("click", {
        target: el.dataset.cta || "cta",
        area: el.closest<HTMLElement>("[data-cta-area]")?.dataset.ctaArea ?? "page",
        ...(sentHref ? { href: sentHref } : {}),
      });
      if (href && isSignupHref(href))
        analytics.track("funnel_step", { step: "sign_up_started", surface: "landing" });
    };
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, [analytics]);
  return null;
}

/**
 * Sends the private-page CTA tally (see `CtaClicks`) once the visitor is on a public page with
 * analytics on: one `click` per counted click, `area` `private_page`, no href. Rendered after
 * `PrivatePathGuard`, so the destinations are synced for the new path before it sends. Nothing is
 * sent (and the tally is kept) while the path is private or analytics is off.
 */
function PrivateCtaTally() {
  const analytics = useAnalytics();
  const path = usePathname();
  useEffect(() => {
    if (!analytics || path === undefined) return;
    const flush = (s: ConsentState) => {
      if (onPrivatePath() || !analyticsOn(s)) return;
      for (const { target, count } of drainPrivateCta(tabStorage()))
        for (let i = 0; i < count; i += 1)
          analytics.track("click", { target, area: PRIVATE_CTA_AREA });
    };
    flush(analytics.consent.get());
    return analytics.consent.subscribe(flush);
  }, [analytics, path]);
  return null;
}

/**
 * The Google Ads click id of the URL the visitor arrived on, held in memory only (nothing is
 * stored before the Advertising yes). Client navigations drop `?gclid=` from the address bar,
 * so the first page's value is kept for a yes given a few pages later.
 */
let arrivalGclid: string | undefined;

/**
 * The visitor's Advertising answer, shared with the console's sign-up (row 20.16): yes writes
 * `amx_ad=1` (+ `amx_gclid` when the visit came from a Google Ads click) on the parent domain
 * (`NEXT_PUBLIC_COOKIE_DOMAIN`, `.academorix.com`); no or withdraw clears both. Unanswered
 * writes nothing. The console then forwards the attribution with `createAcademy` and fires its
 * sign-up pixel with the server's conversion id.
 */
function AdAttributionCookies() {
  const analytics = useAnalytics();
  useEffect(() => {
    if (!analytics) return;
    arrivalGclid ??= gclidFromSearch(window.location.search);
    const write = (advertising: boolean) => {
      try {
        for (const c of adCookies({
          advertising,
          gclid: arrivalGclid ?? gclidFromSearch(window.location.search),
          domain: process.env.NEXT_PUBLIC_COOKIE_DOMAIN,
          protocol: window.location.protocol,
        }))
          document.cookie = c;
      } catch {
        /* cookies blocked — the sign-up just carries no attribution */
      }
    };
    const apply = (s: ConsentState) => {
      if (s.status === "set") write(s.choices.advertising);
    };
    apply(analytics.consent.get());
    return analytics.consent.subscribe(apply);
  }, [analytics]);
  return null;
}

/** A CTA into the console's self-serve sign-up (`START_TRIAL_HREF`, resolved to any origin). */
export function isSignupHref(href: string): boolean {
  try {
    return new URL(href, "https://landing.invalid").pathname.replace(/\/$/, "") === "/sign-up";
  } catch {
    return false;
  }
}

/**
 * A token page (a family invite, a sign link, a sign-in link, a share link) is a plain page: the
 * provider is not mounted at all, so no adapter is built, no script loads even for a visitor who
 * consented earlier, nothing is tracked and no banner asks anything (`src/functions/recognition/token-pages.function.ts`).
 */
export function LandingAnalytics({ children }: { children: ReactNode }) {
  const path = usePathname();
  if (isTokenPage(path)) return children;
  return <TrackedLanding>{children}</TrackedLanding>;
}

function TrackedLanding({ children }: { children: ReactNode }) {
  const [{ analytics, guards }] = useState(buildAnalytics);
  const { locale, settings } = useSiteCopy();
  const { policyLabel, ...copy } = settings.consent;
  return (
    <AnalyticsProvider analytics={analytics}>
      <PrivatePathGuard guards={guards} />
      <WithdrawalReload guards={guards} />
      <PageViews />
      <CtaClicks />
      <PrivateCtaTally />
      <AdAttributionCookies />
      {children}
      <LandConsent
        legacy={{
          copy,
          offerAdvertising: OFFER_ADVERTISING,
          offerReplay: false,
          policyLink: (
            <Link
              className="rounded-(--radius) font-medium whitespace-nowrap text-foreground underline underline-offset-4 hover:text-link focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              href={localePath("/legal/privacy", locale)}
            >
              {policyLabel}
            </Link>
          ),
        }}
        offerAdvertising={OFFER_ADVERTISING}
      />
    </AnalyticsProvider>
  );
}
