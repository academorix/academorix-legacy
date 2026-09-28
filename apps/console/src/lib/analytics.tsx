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
  localStorageConsent,
  posthogWebAdapter,
  useTrackPage,
} from "@academorix/analytics/web";
import type { ReactNode } from "react";
import { useLocation } from "react-router";

/*
 * Console analytics. The PostHog key is read from the env NAME `VITE_POSTHOG_KEY` (set per
 * environment by a human; never in a file). Without it, events go to the local debug adapter
 * only. Nothing reaches PostHog before the consent banner is answered.
 */
const key = import.meta.env.VITE_POSTHOG_KEY as string | undefined;
const host = import.meta.env.VITE_POSTHOG_HOST as string | undefined;

const adapters: AnalyticsAdapter[] = [];
if (key) adapters.push(posthogWebAdapter({ apiKey: key, ...(host ? { apiHost: host } : {}) }));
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

function PageViews() {
  const { pathname } = useLocation();
  useTrackPage(pathname);
  return null;
}

/** Inside the router: page views (+ the replay gate per route) and the consent banner. */
export function ConsoleAnalytics({ children }: { children: ReactNode }) {
  return (
    <AnalyticsProvider analytics={analytics}>
      <PageViews />
      {children}
      <ConsentBanner />
    </AnalyticsProvider>
  );
}
