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
  localStorageConsent,
  metaPixelAdapter,
  posthogWebAdapter,
  useAnalytics,
  useTrackPage,
} from "@academorix/analytics/web";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { LandConsent } from "@/components/land/states/consent";
import { useSiteCopy } from "@/components/site/site-copy";
import { localePath } from "@/lib/i18n/locale";
import { maskClickHref, maskPrivatePath } from "@/lib/recognition/private-path";

/*
 * Landing analytics: GA4 (+ Search Console) is the landing's provider; PostHog only if its
 * key is set. Ad pixels (Meta Pixel, Google Ads) need their own "Advertising" yes. Ids come
 * from env NAMES — `NEXT_PUBLIC_GA_ID`, `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_META_PIXEL_ID`,
 * `NEXT_PUBLIC_GOOGLE_ADS_ID` + `NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL` — set per environment by
 * a human. With none, events go to the local debug adapter. Nothing is loaded or sent before
 * the consent banner is answered; no replay on the landing. The Advertising answer is shared
 * with the console's sign-up through the `amx_ad` / `amx_gclid` cookies on
 * `NEXT_PUBLIC_COOKIE_DOMAIN` (`AdAttributionCookies` below).
 */
const metaPixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID;
const googleAdsId = process.env.NEXT_PUBLIC_GOOGLE_ADS_ID;
const googleAdsSignupLabel = process.env.NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL;
const OFFER_ADVERTISING = Boolean(metaPixelId || (googleAdsId && googleAdsSignupLabel));

/** The landing's one ad conversion: a sign-up CTA clicked (the sign-up itself is server-side). */
const isSignupStart = (e: TrackedEvent) =>
  e.name === "funnel_step" && e.props.step === "sign_up_started";

function buildAnalytics() {
  const gaId = process.env.NEXT_PUBLIC_GA_ID;
  const posthogKey = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  const adapters: AnalyticsAdapter[] = [];
  if (gaId) adapters.push(ga4Adapter({ measurementId: gaId }));
  if (posthogKey) adapters.push(posthogWebAdapter({ apiKey: posthogKey }));
  if (metaPixelId)
    adapters.push(
      metaPixelAdapter({
        pixelId: metaPixelId,
        conversion: (e) => (isSignupStart(e) ? "Lead" : null),
      }),
    );
  if (googleAdsId && googleAdsSignupLabel)
    adapters.push(
      googleAdsAdapter({
        conversionId: googleAdsId,
        conversion: (e) => (isSignupStart(e) ? googleAdsSignupLabel : null),
      }),
    );
  if (adapters.length === 0 || process.env.NODE_ENV !== "production")
    adapters.push(debugAdapter({ silent: process.env.NODE_ENV === "production" }));
  return createAnalytics({
    catalog: ACADEMORIX_EVENTS,
    adapters,
    consent: createConsentStore({ storage: localStorageConsent("academorix.landing.consent") }),
    context: { surface: "landing" },
    replayBlockedRoutes: [/.*/], // the landing never records replay
  });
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
 */
function CtaClicks() {
  const analytics = useAnalytics();
  useEffect(() => {
    if (!analytics) return;
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>("[data-cta]");
      if (!el) return;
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

export function LandingAnalytics({ children }: { children: ReactNode }) {
  const [analytics] = useState(buildAnalytics);
  const { locale, settings } = useSiteCopy();
  const { policyLabel, ...copy } = settings.consent;
  return (
    <AnalyticsProvider analytics={analytics}>
      <PageViews />
      <CtaClicks />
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
