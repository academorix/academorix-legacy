import type { ConsentChoices } from "../core/consent";
import type { AnalyticsAdapter } from "../core/tracker";

/**
 * The slice of posthog-react-native this adapter drives. The package does not depend on it:
 * posthog-react-native needs native modules (expo-application, expo-device,
 * expo-file-system, expo-localization) the app doesn't ship yet, so the app passes a client
 * once it does — until then `posthogNativeAdapter` without a client is a no-op.
 */
export interface PostHogNativeLike {
  capture(event: string, properties?: Record<string, string | number | boolean>): void;
  screen(name: string, properties?: Record<string, string | number | boolean>): void;
  identify(distinctId: string): void;
  reset(): void;
  optIn(): void;
  optOut(): void;
}

export function posthogNativeAdapter({
  client,
}: { client?: PostHogNativeLike | null } = {}): AnalyticsAdapter {
  let allowed = false;
  const run = (fn: (c: PostHogNativeLike) => void) => {
    if (client && allowed) fn(client);
  };
  return {
    id: "posthog-native",
    category: "analytics",
    track: (e) =>
      run((c) =>
        e.name === "screen_view"
          ? c.screen(String(e.props.screen), { ...e.context, ...e.props })
          : c.capture(e.name, { ...e.context, ...e.props }),
      ),
    identify: (id) => run((c) => c.identify(id)),
    reset: () => client?.reset(),
    setConsent(ch: ConsentChoices) {
      allowed = ch.analytics;
      if (!client) return;
      if (ch.analytics) client.optIn();
      else client.optOut();
    },
    // Native replay isn't wired (it needs the native SDK); nothing to start.
    setReplay: () => undefined,
  };
}
