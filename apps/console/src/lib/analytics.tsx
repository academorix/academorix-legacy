import type { SignupAttribution } from "@academorix/api";
import {
  ACADEMORIX_EVENTS,
  allows,
  createAnalytics,
  createConsentStore,
  debugAdapter,
  type AnalyticsAdapter,
} from "@academorix/analytics";
import {
  AnalyticsProvider,
  ConsentBanner,
  type ConsentBannerCopy,
  createAttributionStore,
  ga4Adapter,
  linkedinInsightAdapter,
  localStorageConsent,
  metaPixelAdapter,
  posthogWebAdapter,
  tiktokPixelAdapter,
  useTrackPage,
  UTM_KEYS,
} from "@academorix/analytics/web";
import { useMemo, type ReactNode } from "react";
import { useLocation } from "react-router";

import { useI18n } from "@/lib/i18n";
import { landingUrl } from "@/lib/landing";
import { SUPPORT_SESSION_AT_LOAD } from "@/lib/support-session";

/*
 * Console analytics. Provider ids are read from env NAMES (set per environment by a human;
 * never in a file): `VITE_POSTHOG_KEY` (+ `VITE_POSTHOG_HOST`), and for the launch campaign
 * `VITE_GA_ID` (the landing's GA4 property, so `trial_started` can be a key event),
 * `VITE_META_PIXEL_ID`, `VITE_TIKTOK_PIXEL_ID`, `VITE_LINKEDIN_PARTNER_ID` (+
 * `VITE_LINKEDIN_TRIAL_CONVERSION_ID`). Without any, events go to the local debug adapter
 * only. Nothing reaches a provider before the consent banner is answered; the ad tags (and GA4's
 * Google Ads signals) need the marketing choice.
 */
const env = import.meta.env as Record<string, string | undefined>;
const key = env.VITE_POSTHOG_KEY;
const host = env.VITE_POSTHOG_HOST;

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
};

const adapters: AnalyticsAdapter[] = [];
if (key) adapters.push(posthogWebAdapter({ apiKey: key, ...(host ? { apiHost: host } : {}) }));
if (env.VITE_GA_ID)
  adapters.push(
    ga4Adapter({
      measurementId: env.VITE_GA_ID,
      linkerDomains: [hostOf(landingUrl("/")), window.location.host].filter((h) => h !== null),
    }),
  );
if (env.VITE_META_PIXEL_ID) adapters.push(metaPixelAdapter({ pixelId: env.VITE_META_PIXEL_ID }));
if (env.VITE_TIKTOK_PIXEL_ID)
  adapters.push(tiktokPixelAdapter({ pixelId: env.VITE_TIKTOK_PIXEL_ID }));
if (env.VITE_LINKEDIN_PARTNER_ID)
  adapters.push(
    linkedinInsightAdapter({
      partnerId: env.VITE_LINKEDIN_PARTNER_ID,
      ...(env.VITE_LINKEDIN_TRIAL_CONVERSION_ID
        ? { conversionId: env.VITE_LINKEDIN_TRIAL_CONVERSION_ID }
        : {}),
    }),
  );
if (!key || import.meta.env.DEV) adapters.push(debugAdapter({ silent: !import.meta.env.DEV }));

export const analytics = createAnalytics({
  catalog: ACADEMORIX_EVENTS,
  adapters,
  consent: createConsentStore({ storage: localStorageConsent("academorix.console.consent") }),
  context: { surface: "console" },
  onUnknownEvent: (name) => {
    if (import.meta.env.DEV) console.warn(`[analytics] "${name}" is not in the catalog`);
  },
});

/**
 * First-touch campaign codes that arrived on /sign-up (decorated by the landing), plus the
 * pricing card's `plan`. Functional storage; forgotten when analytics is rejected or withdrawn.
 * Ad click ids are never stored here: each ad tag reads its own from the URL, and only loads
 * with marketing consent.
 */
export const attribution = createAttributionStore({
  storage: localStorageConsent("academorix.console.attribution"),
  keys: [...UTM_KEYS, "plan"],
});
analytics.consent.subscribe((s) => {
  if (s.status === "set" && !s.choices.analytics) attribution.clear();
});

/** The plans a pricing card can start a trial for; anything else is the plain trial. */
const TRIAL_PLANS = ["starter", "pro", "business"] as const;

/** `signup_started` / `trial_started` props: the plan asked for, locale and first-touch utm. */
export function signupProps(locale: string) {
  const { plan } = attribution.get();
  return {
    plan: TRIAL_PLANS.find((p) => p === plan) ?? ("none" as const),
    locale,
    ...attribution.utm(),
  };
}

/**
 * Sent with `POST /signup/academy` so the server can emit `trial_activated` (runbook
 * marketing-analytics.md): the analytics consent, and only with it the GA4 client id (`_ga`
 * cookie) and the first-touch plan + utm codes.
 */
export function signupAttribution(): SignupAttribution {
  if (!allows(analytics.consent.get(), "analytics")) return { analyticsConsent: false };
  const utm = attribution.utm();
  const ga = /(?:^|;\s*)_ga=GA\d+\.\d+\.(\d+\.\d+)/.exec(document.cookie)?.[1] ?? null;
  return {
    analyticsConsent: true,
    gaClientId: ga,
    plan: attribution.get().plan ?? null,
    utmSource: utm.utm_source ?? null,
    utmMedium: utm.utm_medium ?? null,
    utmCampaign: utm.utm_campaign ?? null,
    utmContent: utm.utm_content ?? null,
    utmTerm: utm.utm_term ?? null,
  };
}

// An Impersonation Session (spec 046, 8.3): replay off and every event tagged from the very
// first event of the tab; the Impersonation Banner keeps it in step with the server's marker.
if (SUPPORT_SESSION_AT_LOAD) analytics.setImpersonated(true);

function PageViews() {
  const { pathname } = useLocation();
  useTrackPage(pathname);
  return null;
}

/** The consent card's strings from the i18n catalog (`consent.*`), in the active locale. */
function useConsentCopy(): ConsentBannerCopy {
  const { t } = useI18n();
  return useMemo(
    () => ({
      regionLabel: t("consent.regionLabel"),
      title: t("consent.title"),
      body: t("consent.body"),
      preferencesTitle: t("consent.preferencesTitle"),
      preferencesBody: t("consent.preferencesBody"),
      necessary: t("consent.necessary"),
      necessaryDescription: t("consent.necessaryDescription"),
      alwaysOn: t("consent.alwaysOn"),
      analytics: t("consent.analytics"),
      analyticsDescription: t("consent.analyticsDescription"),
      replay: t("consent.replay"),
      replayDescription: t("consent.replayDescription"),
      marketing: t("consent.marketing"),
      marketingDescription: t("consent.marketingDescription"),
      save: t("consent.save"),
      acceptAll: t("consent.acceptAll"),
      rejectAll: t("consent.rejectAll"),
      choose: t("consent.choose"),
      back: t("consent.back"),
      close: t("consent.close"),
    }),
    [t],
  );
}

/** Inside the router: page views (+ the replay gate per route) and the consent card. */
export function ConsoleAnalytics({ children }: { children: ReactNode }) {
  const copy = useConsentCopy();
  return (
    <AnalyticsProvider analytics={analytics}>
      <PageViews />
      {children}
      <ConsentBanner copy={copy} />
    </AnalyticsProvider>
  );
}
