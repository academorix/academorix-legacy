"use client";

import {
  ACADEMORIX_EVENTS,
  allows,
  createAnalytics,
  createConsentStore,
  debugAdapter,
  type AnalyticsAdapter,
  type TrackedEvent,
} from "@academorix/analytics";
import {
  AnalyticsProvider,
  ConsentBanner,
  ga4Adapter,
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

import { useSiteCopy } from "@/components/site/site-copy";
import { initErrorReporting, stopErrorReporting } from "@/lib/error-reporting";
import { localePath } from "@/lib/i18n/locale";

/*
 * Landing analytics: GA4 (+ Search Console) is the landing's provider; PostHog only if its
 * key is set. Ad pixels (Meta Pixel, Google Ads) need their own "Advertising" yes. Ids come
 * from env NAMES — `NEXT_PUBLIC_GA_ID`, `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_META_PIXEL_ID`,
 * `NEXT_PUBLIC_GOOGLE_ADS_ID` + `NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL` — set per environment by
 * a human. With none, events go to the local debug adapter. Nothing is loaded or sent before
 * the consent banner is answered; no replay on the landing.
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

/**
 * Cloudflare Web Analytics (RUM) site token for this build (`NEXT_PUBLIC_CF_BEACON_TOKEN`,
 * production only). The zone's automatic injection is switched off for the landing hosts, so the
 * beacon only exists when this loads it — after an analytics yes.
 */
const cfBeaconToken = process.env.NEXT_PUBLIC_CF_BEACON_TOKEN;

function loadWebAnalyticsBeacon() {
  if (!cfBeaconToken || document.querySelector("script[data-cf-beacon]")) return;
  const s = document.createElement("script");
  s.defer = true;
  s.src = "https://static.cloudflareinsights.com/beacon.min.js";
  s.dataset.cfBeacon = JSON.stringify({ token: cfBeaconToken });
  document.head.append(s);
}

/**
 * Error monitoring (Sentry) and Cloudflare Web Analytics run only with the visitor's analytics
 * yes (WEB-024): nothing loads or sends before the banner is answered or after "Necessary only".
 */
function ConsentGatedMonitoring() {
  const analytics = useAnalytics();
  useEffect(() => {
    if (!analytics) return;
    const sync = () => {
      if (allows(analytics.consent.get(), "analytics")) {
        initErrorReporting();
        loadWebAnalyticsBeacon();
      } else {
        // shortcut: an already-loaded RUM beacon stays until the next page load.
        stopErrorReporting();
      }
    };
    sync();
    return analytics.consent.subscribe(sync);
  }, [analytics]);
  return null;
}

function PageViews() {
  useTrackPage(usePathname());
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
      analytics.track("click", {
        target: el.dataset.cta || "cta",
        area: el.closest<HTMLElement>("[data-cta-area]")?.dataset.ctaArea ?? "page",
        ...(href && href.startsWith("/") ? { href } : {}),
      });
      if (href && isSignupHref(href))
        analytics.track("funnel_step", { step: "sign_up_started", surface: "landing" });
    };
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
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
      <ConsentGatedMonitoring />
      {children}
      <ConsentBanner
        copy={copy}
        offerAdvertising={OFFER_ADVERTISING}
        offerReplay={false}
        policyLink={
          <Link
            className="rounded-(--radius) font-medium whitespace-nowrap text-foreground underline underline-offset-4 hover:text-link focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            href={localePath("/legal/privacy", locale)}
          >
            {policyLabel}
          </Link>
        }
      />
    </AnalyticsProvider>
  );
}
