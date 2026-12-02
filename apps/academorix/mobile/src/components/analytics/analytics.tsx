import {
  ACADEMORIX_EVENTS,
  createAnalytics,
  createConsentStore,
  debugAdapter,
  normalizePath,
} from "@academorix/analytics";
import {
  AnalyticsProvider,
  posthogNativeAdapter,
  useConsent,
  useTrackScreen,
} from "@academorix/analytics/native";
import { router, usePathname } from "expo-router";
import * as SecureStore from "expo-secure-store";
import PostHog from "posthog-react-native";
import { useEffect, useRef, type ReactNode } from "react";

import {
  clearFirstRunFlag,
  getFirstRunFlag,
  setFirstRunFlag,
} from "../../functions/first-run-store.function";
import { useSession } from "../session/session";

/*
 * App analytics. PostHog RN is created only when `EXPO_PUBLIC_POSTHOG_KEY` is set (env NAME only;
 * a human sets the value), starts opted OUT (`defaultOptIn: false`) and is driven by the consent
 * store — the adapter opts it in only after the person says yes on the native consent sheet
 * (`src/app/consent.tsx`). Autocapture and lifecycle events are off; our catalog + `sanitizeProps`
 * decide what leaves the phone. The choice is remembered in SecureStore and, signed in, as the
 * member's `privacy.analytics` setting (`PreferencesSync`), so it follows them to every device.
 */
const POSTHOG_KEY = process.env.EXPO_PUBLIC_POSTHOG_KEY ?? "";
const POSTHOG_HOST = process.env.EXPO_PUBLIC_POSTHOG_HOST || "https://eu.i.posthog.com";

const posthog = POSTHOG_KEY
  ? new PostHog(POSTHOG_KEY, {
      host: POSTHOG_HOST,
      defaultOptIn: false,
      captureAppLifecycleEvents: false,
      enableSessionReplay: false,
      // Opt-out only gates events: without these the SDK still calls /flags (anonymous id + device
      // info) before consent. We use no flags or surveys (Families policy, src/content/store/play-console.md 5a).
      preloadFeatureFlags: false,
      disableRemoteFeatureFlags: true,
      disableSurveys: true,
    })
  : null;

/** Whether a PostHog project is configured in this build (the consent sheet says so). */
export const analyticsProviderConfigured = posthog !== null;

const CONSENT_KEY = "academorix.consent";

export const analytics = createAnalytics({
  catalog: ACADEMORIX_EVENTS,
  adapters: [posthogNativeAdapter({ client: posthog }), debugAdapter({ silent: !__DEV__ })],
  consent: createConsentStore({
    storage: {
      get: () => SecureStore.getItem(CONSENT_KEY),
      set: (v) => {
        if (v === null) void SecureStore.deleteItemAsync(CONSENT_KEY).catch(() => undefined);
        else SecureStore.setItem(CONSENT_KEY, v);
      },
    },
  }),
  context: { surface: "mobile" },
});

/** One screen view per route change (tabs included); ids in the path become `:id`. */
function ScreenViews() {
  const pathname = usePathname();
  const path = normalizePath(pathname || "/");
  useTrackScreen(path, path);
  return null;
}

/** Asks once, after sign-in, when a PostHog project is configured and nothing was chosen yet. */
function ConsentPrompt() {
  const pathname = usePathname();
  const { state } = useConsent();
  const asked = useRef(false);
  const signedInArea = pathname !== "/" && pathname !== "/sign-in";
  useEffect(() => {
    if (!analyticsProviderConfigured || asked.current || state.status !== "unset" || !signedInArea)
      return;
    asked.current = true;
    const t = setTimeout(() => router.push("/consent"), 800);
    return () => clearTimeout(t);
  }, [state.status, signedInArea]);
  return null;
}

/**
 * The PostHog sign-up funnel from the app (row 20.16, `funnel_step` with `surface: "mobile"`).
 * The app has no account or academy sign-up of its own (both run on the console, which sends
 * `sign_up` / `academy_created`); its funnel point is the email check: the soft verify sheet
 * sends the link, the member opens it, and the session comes back verified. Once this device
 * has seen the address unverified (a per-person first-run flag, so a cold start in between still
 * counts), the first verified session sends `email_verified` once. Like every event it reaches
 * PostHog only after the analytics yes.
 */
function FunnelSteps() {
  const { me } = useSession();
  const userId = me?.user.id;
  const verified = me?.user.emailVerified;
  useEffect(() => {
    if (!userId || verified === undefined) return;
    if (!verified) {
      void setFirstRunFlag("verifyPending", userId);
      return;
    }
    let live = true;
    void getFirstRunFlag("verifyPending", userId).then((pending) => {
      if (!live || pending === null) return;
      void clearFirstRunFlag("verifyPending", userId);
      analytics.track("funnel_step", { step: "email_verified", surface: "mobile" });
    });
    return () => {
      live = false;
    };
  }, [userId, verified]);
  return null;
}

export function AppAnalytics({ children }: { children: ReactNode }) {
  return (
    <AnalyticsProvider analytics={analytics}>
      <ScreenViews />
      <ConsentPrompt />
      <FunnelSteps />
      {children}
    </AnalyticsProvider>
  );
}
