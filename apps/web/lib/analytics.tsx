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
  bindAttributionConsent,
  CLICK_ID_KEYS,
  ConsentBanner,
  createAttributionStore,
  ga4Adapter,
  linkedinInsightAdapter,
  localStorageConsent,
  metaPixelAdapter,
  posthogWebAdapter,
  tiktokPixelAdapter,
  useAnalytics,
  useTrackPage,
  UTM_KEYS,
} from "@academorix/analytics/web";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { WhatsAppButton } from "@/components/marketing/whatsapp-button";
import { useSiteCopy } from "@/components/site/site-copy";
import { localePath } from "@/lib/i18n/locale";
import { CONSOLE_ORIGIN, SITE_URL } from "@/lib/marketing/site";

/*
 * Landing analytics: GA4 (+ Search Console) is the landing's provider; PostHog and the ad
 * tags (Meta, TikTok, LinkedIn) only if their ids are set. Keys come from env NAMES —
 * `NEXT_PUBLIC_GA_ID`, `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_META_PIXEL_ID`,
 * `NEXT_PUBLIC_TIKTOK_PIXEL_ID`, `NEXT_PUBLIC_LINKEDIN_PARTNER_ID` — set per environment by a
 * human. With none, events go to the local debug adapter. Nothing is loaded or sent before the
 * consent banner is answered; the ad tags need the marketing choice; no replay on the landing.
 */
function host(url: string | undefined) {
  try {
    return url ? new URL(url).host : undefined;
  } catch {
    return undefined;
  }
}

function buildAnalytics() {
  // Literal `process.env.NEXT_PUBLIC_*` reads: Next inlines only that exact form.
  const gaId = process.env.NEXT_PUBLIC_GA_ID;
  const posthogKey = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  const metaId = process.env.NEXT_PUBLIC_META_PIXEL_ID;
  const tiktokId = process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID;
  const linkedinId = process.env.NEXT_PUBLIC_LINKEDIN_PARTNER_ID;
  const adapters: AnalyticsAdapter[] = [];
  const linkerDomains = [host(SITE_URL), host(CONSOLE_ORIGIN)].filter((h) => h !== undefined);
  if (gaId) adapters.push(ga4Adapter({ measurementId: gaId, linkerDomains }));
  if (posthogKey) adapters.push(posthogWebAdapter({ apiKey: posthogKey }));
  if (metaId) adapters.push(metaPixelAdapter({ pixelId: metaId }));
  if (tiktokId) adapters.push(tiktokPixelAdapter({ pixelId: tiktokId }));
  if (linkedinId) adapters.push(linkedinInsightAdapter({ partnerId: linkedinId }));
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

/** First-touch campaign codes (functional storage; see `createAttributionStore`). */
const attribution = createAttributionStore({
  storage: localStorageConsent("academorix.landing.attribution"),
  keys: UTM_KEYS,
});
/** First-touch ad click ids: kept only while marketing is allowed (`bindAttributionConsent`). */
const clickIds = createAttributionStore({
  storage: localStorageConsent("academorix.landing.click-ids"),
  keys: CLICK_ID_KEYS,
});

/**
 * Launch-campaign attribution: capture `utm_*` on arrival (first touch, forgotten when analytics
 * is refused) and ad click ids only with marketing consent (forgotten when it is not), and carry
 * them onto every link into the console's sign-up — decorated at click time (one delegated
 * listener, like CtaClicks), so server-rendered links need no change. Middle-click / new-tab
 * opens are decorated too.
 */
function CampaignAttribution() {
  const analytics = useAnalytics();
  useEffect(() => {
    if (!analytics) return;
    const unbind = bindAttributionConsent(
      analytics.consent,
      { utm: attribution, clickIds },
      window.location.search,
    );
    if (!CONSOLE_ORIGIN) return unbind;
    const signUp = `${CONSOLE_ORIGIN}/sign-up`;
    const decorate = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
      if (a && a.href.startsWith(signUp)) a.href = clickIds.decorate(attribution.decorate(a.href));
    };
    const opts = { capture: true };
    document.addEventListener("click", decorate, opts);
    document.addEventListener("auxclick", decorate, opts);
    return () => {
      unbind();
      document.removeEventListener("click", decorate, opts);
      document.removeEventListener("auxclick", decorate, opts);
    };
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
      <CampaignAttribution />
      {children}
      <WhatsAppButton />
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
