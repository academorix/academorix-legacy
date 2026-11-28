import type { CaptureResult, PostHogConfig } from "posthog-js";

import type { ConsentChoices } from "../core/consent";
import { normalizePath } from "../core/redact";
import { MASKED_REPLAY_CONFIG } from "../core/replay";
import type { AnalyticsAdapter } from "../core/tracker";

/** PostHog's EU cloud, the default ingestion host. */
export const POSTHOG_EU_HOST = "https://eu.i.posthog.com";

/** What the adapter calls on posthog-js. The SDK's `PostHog` instance satisfies it. */
export interface PostHogWebClient {
  init(token: string, config: Partial<PostHogConfig>): unknown;
  capture(event: string, properties: Record<string, unknown>): unknown;
  identify(distinctId: string): unknown;
  reset(): unknown;
  opt_in_capturing(): unknown;
  opt_out_capturing(): unknown;
  startSessionRecording(): unknown;
  stopSessionRecording(): unknown;
}

export interface PostHogWebOptions {
  /** The project key, read by the app from its env NAME (`VITE_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_KEY`). */
  apiKey: string;
  apiHost?: string;
  /**
   * Fetches the SDK. It is called only after the person allows analytics, never before. The
   * console passes `posthogScriptLoader` (PostHog's pinned build, checked by its integrity hash);
   * the landing passes `loadPostHogModule` (the bundled npm module). Tests pass a fake.
   */
  load: () => Promise<PostHogWebClient>;
  /**
   * Whether posthog-js may fetch more scripts on its own (the recorder, surveys, the remote config
   * as a script). False for a self-contained build such as `array.full.no-external.js`, so the
   * only PostHog script that ever runs is the one `load` pinned and checked.
   */
  externalScripts?: boolean;
}

/** URL properties posthog-js adds itself; list search text (`?q=`) and filters would carry names. */
const URL_PROPS = [
  "$current_url",
  "$pathname",
  "$referrer",
  "$initial_current_url",
  "$initial_referrer",
] as const;

function scrubUrls(props: Record<string, unknown> | undefined): void {
  if (!props) return;
  for (const key of URL_PROPS) {
    const value = props[key];
    if (typeof value === "string" && value !== "$direct") props[key] = normalizePath(value);
  }
}

/** Drops query strings and id-like path segments from every URL property before an event leaves the browser. */
export function scrubPostHogUrls(event: CaptureResult | null): CaptureResult | null {
  if (!event) return event;
  scrubUrls(event.properties);
  scrubUrls(event.$set as Record<string, unknown> | undefined);
  scrubUrls(event.$set_once as Record<string, unknown> | undefined);
  scrubUrls(event.properties?.$set as Record<string, unknown> | undefined);
  scrubUrls(event.properties?.$set_once as Record<string, unknown> | undefined);
  return event;
}

/**
 * PostHog for the web (console, landing). The SDK is not even downloaded until the person
 * allows analytics: no script, no cookie, no request before consent. Autocapture and automatic
 * pageviews are off: only catalogued, scrubbed events are sent. Replay is masked and started
 * only when consent AND the route allow it. Withdrawing consent stops recording and sending,
 * and deletes PostHog's own cookie and storage (its anonymous id and session).
 */
export function posthogWebAdapter({
  apiKey,
  apiHost = POSTHOG_EU_HOST,
  load,
  externalScripts = true,
}: PostHogWebOptions): AnalyticsAdapter {
  /** The initialised client: set only while (or after) consent allowed it. */
  let client: PostHogWebClient | null = null;
  /** The downloaded SDK, not yet initialised (consent was withdrawn while it downloaded). */
  let sdk: PostHogWebClient | null = null;
  let loading = false;
  /** The SDK did not load (offline, blocked, integrity check): PostHog stays off for this page. */
  let failed = false;
  let allowed = false;
  const pending: ((ph: PostHogWebClient) => void)[] = [];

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
    // An opt-out (consent withdrawn) removes PostHog's cookie and storage, not only the sending.
    opt_out_persistence_by_default: true,
    disable_external_dependency_loading: !externalScripts,
    before_send: scrubPostHogUrls,
  };

  /** Initialises the downloaded SDK once consent allows it, then runs what waited for it. */
  const flush = () => {
    if (!sdk || !allowed) return;
    if (!client) {
      sdk.init(apiKey, config);
      client = sdk;
    }
    for (const f of pending.splice(0)) f(client);
  };

  const withClient = (fn: (ph: PostHogWebClient) => void) => {
    if (!allowed || failed) return;
    if (client) {
      fn(client);
      return;
    }
    pending.push(fn);
    if (sdk) {
      flush();
      return;
    }
    if (loading) return;
    loading = true;
    load().then(
      (ph) => {
        loading = false;
        sdk = ph;
        flush();
      },
      () => {
        loading = false;
        failed = true;
        pending.length = 0;
      },
    );
  };

  return {
    id: "posthog-web",
    category: "analytics",
    track: (e) => withClient((ph) => ph.capture(e.name, { ...e.context, ...e.props })),
    identify: (id) => withClient((ph) => ph.identify(id)),
    reset: () => client?.reset(),
    setConsent(c: ConsentChoices) {
      allowed = c.analytics;
      if (allowed) {
        withClient((ph) => ph.opt_in_capturing());
        return;
      }
      pending.length = 0;
      if (!client) return;
      client.stopSessionRecording();
      client.reset();
      client.opt_out_capturing();
    },
    setReplay: (on) =>
      withClient((ph) => (on ? ph.startSessionRecording() : ph.stopSessionRecording())),
  };
}
