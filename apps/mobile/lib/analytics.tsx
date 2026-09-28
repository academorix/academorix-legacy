import {
  ACADEMORIX_EVENTS,
  createAnalytics,
  createConsentStore,
  debugAdapter,
  normalizePath,
} from "@academorix/analytics";
import { AnalyticsProvider, posthogNativeAdapter, useTrackScreen } from "@academorix/analytics/native";
import { usePathname } from "expo-router";
import type { ReactNode } from "react";

/*
 * App analytics. PostHog RN needs native modules this build doesn't ship yet, so its adapter
 * has no client (a no-op) and events go to the local debug adapter. When the SDK lands, pass
 * `new PostHog(process.env.EXPO_PUBLIC_POSTHOG_KEY)` as `client` (env NAME only; a human sets
 * the value) and add a native consent sheet — until then consent stays unset, so nothing
 * could leave the device anyway.
 */
export const analytics = createAnalytics({
  catalog: ACADEMORIX_EVENTS,
  adapters: [posthogNativeAdapter(), debugAdapter({ silent: !__DEV__ })],
  consent: createConsentStore(),
  context: { surface: "mobile" },
});

/** One screen view per route change (tabs included); ids in the path become `:id`. */
function ScreenViews() {
  const pathname = usePathname();
  const path = normalizePath(pathname || "/");
  useTrackScreen(path, path);
  return null;
}

export function AppAnalytics({ children }: { children: ReactNode }) {
  return (
    <AnalyticsProvider analytics={analytics}>
      <ScreenViews />
      {children}
    </AnalyticsProvider>
  );
}
