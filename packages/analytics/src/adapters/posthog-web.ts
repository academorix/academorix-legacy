import type { PostHog, PostHogConfig } from "posthog-js";

import type { ConsentChoices } from "../core/consent";
import { MASKED_REPLAY_CONFIG } from "../core/replay";
import type { AnalyticsAdapter } from "../core/tracker";

export interface PostHogWebOptions {
  /** The project key, read by the app from its env NAME (`VITE_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_KEY`). */
  apiKey: string;
  apiHost?: string;
  /** Loads posthog-js; injectable for tests. */
  load?: () => Promise<PostHog>;
}

/**
 * PostHog for the web (console, landing). posthog-js is not even downloaded until the person
 * allows analytics — no cookie, no request before consent. Autocapture and automatic
 * pageviews are off: only catalogued, scrubbed events are sent. Replay is masked and started
 * only when consent AND the route allow it.
 */
export function posthogWebAdapter({
  apiKey,
  apiHost = "https://eu.i.posthog.com",
  load = async () => (await import("posthog-js")).default,
}: PostHogWebOptions): AnalyticsAdapter {
  let client: PostHog | null = null;
  let loading: Promise<PostHog> | null = null;
  let allowed = false;
  const pending: ((ph: PostHog) => void)[] = [];

  const config: Partial<PostHogConfig> = {
    api_host: apiHost,
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    disable_session_recording: true,
    session_recording: MASKED_REPLAY_CONFIG,
    mask_all_text: true,
    mask_all_element_attributes: true,
    person_profiles: "identified_only",
    persistence: "localStorage+cookie",
  };

  const withClient = (fn: (ph: PostHog) => void) => {
    if (!allowed) return;
    if (client) return fn(client);
    pending.push(fn);
    loading ??= load().then((ph) => {
      ph.init(apiKey, config);
      client = ph;
      for (const f of pending.splice(0)) f(ph);
      return ph;
    });
  };

  return {
    id: "posthog-web",
    category: "analytics",
    track: (e) => withClient((ph) => ph.capture(e.name, { ...e.context, ...e.props })),
    identify: (id) => withClient((ph) => ph.identify(id)),
    reset: () => client?.reset(),
    setConsent(c: ConsentChoices) {
      allowed = c.analytics;
      if (c.analytics) withClient((ph) => ph.opt_in_capturing());
      else if (client) {
        client.stopSessionRecording();
        client.opt_out_capturing();
      }
    },
    setReplay: (on) =>
      withClient((ph) => (on ? ph.startSessionRecording() : ph.stopSessionRecording())),
  };
}
