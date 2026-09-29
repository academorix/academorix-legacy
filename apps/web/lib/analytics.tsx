"use client";

import {
  ACADEMORIX_EVENTS,
  createAnalytics,
  createConsentStore,
  debugAdapter,
  type AnalyticsAdapter,
} from "@academorix/analytics";
import {
  AnalyticsProvider,
  ConsentBanner,
  ga4Adapter,
  localStorageConsent,
  posthogWebAdapter,
  useAnalytics,
  useTrackPage,
} from "@academorix/analytics/web";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { useSiteCopy } from "@/components/site/site-copy";
import { localePath } from "@/lib/i18n/locale";

/*
 * Landing analytics: GA4 (+ Search Console) is the landing's provider; PostHog only if its
 * key is set. Keys come from env NAMES — `NEXT_PUBLIC_GA_ID`, `NEXT_PUBLIC_POSTHOG_KEY` —
 * set per environment by a human. With neither, events go to the local debug adapter.
 * Nothing is loaded or sent before the consent banner is answered; no replay on the landing.
 */
function buildAnalytics() {
  const gaId = process.env.NEXT_PUBLIC_GA_ID;
  const posthogKey = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  const adapters: AnalyticsAdapter[] = [];
  if (gaId) adapters.push(ga4Adapter({ measurementId: gaId }));
  if (posthogKey) adapters.push(posthogWebAdapter({ apiKey: posthogKey }));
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
    };
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, [analytics]);
  return null;
}

export function LandingAnalytics({ children }: { children: ReactNode }) {
  const [analytics] = useState(buildAnalytics);
  const { locale, settings } = useSiteCopy();
  const { policyLabel, ...copy } = settings.consent;
  return (
    <AnalyticsProvider analytics={analytics}>
      <PageViews />
      <CtaClicks />
      {children}
      <ConsentBanner
        copy={copy}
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
