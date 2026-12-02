import {
  ACADEMORIX_EVENTS,
  createAnalytics,
  createConsentStore,
  debugAdapter,
  REPLAY_BLOCKED_ROUTES,
  type AnalyticsAdapter,
} from "@academorix/analytics";
import {
  AnalyticsProvider,
  ConsentBanner,
  type ConsentBannerCopy,
  type ConsentCopyMark,
  localStorageConsent,
  posthogScriptLoader,
  posthogWebAdapter,
  useTrackPage,
} from "@academorix/analytics/web";
import { useMarkFallback } from "@academorix/i18n/react";
import { useCallback, useMemo, type ReactNode } from "react";
import { useLocation } from "react-router";

import { isDesktop, isKioskPath, KIOSK_ROUTE } from "@/functions/desktop-env.function";
import { useWelcomePending } from "@/functions/desktop-welcome.function";
import { useI18n } from "@/components/i18n/i18n";
import { POSTHOG_DEFAULT_HOST, POSTHOG_SDK, posthogEndpoints } from "@/functions/posthog-sdk";
import { SUPPORT_SESSION_AT_LOAD } from "@/functions/support-session.function";

/*
 * Console analytics. The PostHog key is read from the env NAME `VITE_POSTHOG_KEY` (set per
 * environment by a human; never in a file). Without it, events go to the local debug adapter
 * only. Nothing reaches PostHog before the consent banner is answered: the console bundles no
 * PostHog code, and only after a yes does the adapter add PostHog's pinned SDK build from
 * PostHog's asset host, checked by its integrity hash (`lib/posthog-sdk.ts`, ACA-2643). A
 * host that is not a plain https address leaves PostHog off.
 */
const key = import.meta.env.VITE_POSTHOG_KEY as string | undefined;
const host = import.meta.env.VITE_POSTHOG_HOST as string | undefined;
const posthog = key ? posthogEndpoints(host || POSTHOG_DEFAULT_HOST) : null;

const adapters: AnalyticsAdapter[] = [];
if (key && posthog)
  adapters.push(
    posthogWebAdapter({
      apiKey: key,
      apiHost: posthog.api,
      load: posthogScriptLoader({ src: posthog.script, integrity: POSTHOG_SDK.integrity }),
      externalScripts: false,
    }),
  );
if (!key || import.meta.env.DEV) adapters.push(debugAdapter({ silent: !import.meta.env.DEV }));

export const analytics = createAnalytics({
  catalog: ACADEMORIX_EVENTS,
  adapters,
  consent: createConsentStore({ storage: localStorageConsent("academorix.console.consent") }),
  // `platform` splits the Tauri desktop shell (3D.10) from the browser; same consent gate for both.
  context: { surface: "console", platform: isDesktop() ? "desktop" : "web" },
  // The front-desk check-in station (3D.7) is a screen families stand in front of: no replay.
  replayBlockedRoutes: [...REPLAY_BLOCKED_ROUTES, KIOSK_ROUTE],
  onUnknownEvent: (name) => {
    if (import.meta.env.DEV) console.warn(`[analytics] "${name}" is not in the catalog`);
  },
});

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

/**
 * The consent card, except on the check-in station (shared, fullscreen, nothing over the scan
 * area). The desktop app's first-run welcome asks the same question on its privacy page (same
 * consent store), so the floating card stays away until the welcome is done. Skipping the
 * welcome leaves the choice unset, and the card then asks as it does on the web.
 */
function ConsentCard() {
  const copy = useConsentCopy();
  // ACA-3020: each visible `consent.*` text the active language shows in the approved English is
  // drawn `<bdi lang="en" dir="ltr">`; the strings (and the names built from them) stay plain.
  const mark = useMarkFallback();
  const markText = useCallback<ConsentCopyMark>(
    (field, text) => mark(`consent.${field}`, text),
    [mark],
  );
  const { pathname } = useLocation();
  const welcome = useWelcomePending();
  return isKioskPath(pathname) || welcome ? null : (
    <ConsentBanner copy={copy} markText={markText} />
  );
}

/** Inside the router: page views (+ the replay gate per route) and the consent card. */
export function ConsoleAnalytics({ children }: { children: ReactNode }) {
  return (
    <AnalyticsProvider analytics={analytics}>
      <PageViews />
      {children}
      <ConsentCard />
    </AnalyticsProvider>
  );
}
