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
  /** `captureEventName: false`: no `$opt_in` event, so only catalogued events are sent. */
  opt_in_capturing(options?: { captureEventName?: false }): unknown;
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

/**
 * A URL-shaped property posthog-js adds itself: `$current_url`, `$pathname`, `$referrer` and every
 * key ending in `_url`, `_referrer` or `_pathname` (`$session_entry_url`,
 * `$session_entry_referrer`, `$prev_pageview_pathname`, `$initial_pathname`, …). List search text
 * (`?q=`), filters and id segments in them would carry names and person ids.
 */
function isUrlProp(key: string): boolean {
  return key === "$pathname" || key === "$referrer" || /_(url|referrer|pathname)$/.test(key);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function scrubUrls(props: unknown): void {
  if (!isRecord(props)) return;
  for (const [key, value] of Object.entries(props))
    if (typeof value === "string" && value !== "$direct" && isUrlProp(key))
      props[key] = normalizePath(value);
}

/**
 * Drops query strings, fragments and id-like path segments from every URL-shaped property (event
 * properties and the person properties in `$set` / `$set_once`) before an event leaves the browser.
 */
export function scrubPostHogUrls(event: CaptureResult | null): CaptureResult | null {
  if (!event) return event;
  scrubUrls(event.properties);
  scrubUrls(event.$set);
  scrubUrls(event.$set_once);
  if (isRecord(event.properties)) {
    scrubUrls(event.properties.$set);
    scrubUrls(event.properties.$set_once);
  }
  return event;
}

/** posthog-js's per-tab keys in sessionStorage, which neither `reset()` nor the opt-out removes. */
const TAB_STORAGE_KEYS: readonly string[] = ["window_id", "primary_window_exists"];

function clearTabStorage(apiKey: string): void {
  try {
    if (typeof sessionStorage === "undefined") return;
    for (const key of TAB_STORAGE_KEYS) sessionStorage.removeItem(`ph_${apiKey}_${key}`);
  } catch {
    /* storage blocked: nothing was written there either */
  }
}

/**
 * PostHog for the web (console, landing). The SDK is not even downloaded until the person
 * allows analytics: no script, no cookie, no request before consent. Autocapture and automatic
 * pageviews are off: only catalogued, scrubbed events are sent. Replay is masked and started
 * only when consent AND the route allow it. Withdrawing consent stops recording and sending,
 * and deletes PostHog's own cookie and storage (its anonymous id, session and per-tab keys); only
 * posthog-js's opt-out marker stays, which keeps it from sending. No feature flags or remote
 * config are requested, so nothing at all goes to PostHog after a withdrawal.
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
    // No feature flags and no remote config: neither app reads a flag, and `reset()` on withdrawal
    // would otherwise reload flags, one more request after the member said no. The flags request
    // also carried the first page's full address as a person property.
    advanced_disable_flags: true,
    // Nothing the project's settings could switch on from PostHog's side: heatmaps (keyed by the
    // full page address), dead clicks, exception capture, web vitals, surveys.
    capture_heatmaps: false,
    capture_dead_clicks: false,
    capture_exceptions: false,
    capture_performance: false,
    disable_surveys: true,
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
        withClient((ph) => ph.opt_in_capturing({ captureEventName: false }));
        return;
      }
      pending.length = 0;
      if (!client) return;
      client.stopSessionRecording();
      client.reset();
      client.opt_out_capturing();
      clearTabStorage(apiKey);
    },
    setReplay: (on) =>
      withClient((ph) => (on ? ph.startSessionRecording() : ph.stopSessionRecording())),
  };
}
