import type { CaptureResult, PostHogConfig } from "posthog-js";

import type { ConsentChoices } from "../core/consent";
import { ABSOLUTE_URL, normalizeUrl } from "../core/redact";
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
 * A property named like an address posthog-js adds itself: `$current_url`, `$pathname`,
 * `$referrer` and every key ending in `_url`, `_referrer` or `_pathname` (`$session_entry_url`,
 * `$session_entry_referrer`, `$prev_pageview_url`, `$prev_pageview_pathname`,
 * `$initial_current_url`, …). Any other string that is an absolute address is scrubbed too, under
 * whatever key it sits (`$initial_person_info.u`).
 */
function isUrlProp(key: string): boolean {
  return key === "$pathname" || key === "$referrer" || /_(url|referrer|pathname)$/.test(key);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** How deep the scrub walks into nested properties (`$set_once.$initial_person_info.u`). */
const MAX_DEPTH = 6;

function scrubValue(key: string, value: unknown, depth: number): unknown {
  if (typeof value === "string") {
    if (value === "$direct") return value;
    return isUrlProp(key) || ABSOLUTE_URL.test(value) ? normalizeUrl(value) : value;
  }
  if (depth < MAX_DEPTH) scrubUrls(value, depth + 1);
  return value;
}

function scrubUrls(target: unknown, depth = 0): void {
  if (Array.isArray(target)) {
    for (let i = 0; i < target.length; i += 1) target[i] = scrubValue("", target[i], depth);
    return;
  }
  if (!isRecord(target)) return;
  for (const [key, value] of Object.entries(target)) target[key] = scrubValue(key, value, depth);
}

/**
 * Every address in an event, before it leaves the browser: in the event properties, the person
 * properties (`$set` / `$set_once`, top level or inside the properties) and anything nested in
 * them. A full address keeps its scheme and host and loses user info, query string, fragment and
 * id-like path segments (`https://host/i/<code>?q=Reem` → `https://host/i/:id`); a bare path gets
 * the same path rule.
 */
export function scrubPostHogUrls(event: CaptureResult | null): CaptureResult | null {
  if (!event) return event;
  scrubUrls(event.properties);
  scrubUrls(event.$set);
  scrubUrls(event.$set_once);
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

/*
 * posthog-js keeps requests of its own after an opt-out: failed sends waiting to be retried (its
 * retry queue, flushed by a poll timer and by the browser's `online` event), a batch waiting for
 * its flush timer (`_requestQueue`, empty here since batching is off) and sends made before the
 * page was ready (`__request_queue`). Its opt-out only stops new captures, so each of those would
 * still go out after a withdrawal, with the anonymous id the withdrawal deleted. The adapter
 * reaches them through the instance, with no patched SDK. The retry queue is found by its
 * `retriableRequest` method, because the npm module build (the landing) minifies the member's
 * name while PostHog's script build (the console) keeps it as `_retryQueue`; `_send_request` and
 * `retriableRequest` keep their names in both. The real-SDK tests (posthog-real-sdk.test.ts) run
 * both builds and fail if a version moves any of this.
 */

function member(target: object, key: string): object | undefined {
  const value: unknown = Reflect.get(target, key);
  return typeof value === "object" && value !== null ? value : undefined;
}

/** posthog-js's retry queue: the instance member with a `retriableRequest` method. */
function retryQueueOf(ph: PostHogWebClient): object | undefined {
  for (const key of Object.keys(ph)) {
    const value = member(ph, key);
    if (value && typeof Reflect.get(value, "retriableRequest") === "function") return value;
  }
  return undefined;
}

/** Wraps `target[method]`, when there is one, so it does nothing while `open()` is false. */
function gate(target: object | undefined, method: string, open: () => boolean): void {
  if (!target) return;
  const original: unknown = Reflect.get(target, method);
  if (typeof original !== "function") return;
  Reflect.set(target, method, (...args: unknown[]): unknown =>
    open() ? Reflect.apply(original, target, args) : undefined,
  );
}

/**
 * Closes every way a request leaves posthog-js while `open()` is false: a live send or a retry
 * (`retriableRequest`, which both go through), a direct send or an unload beacon
 * (`_send_request`), and, where the build keeps their names, the re-queueing of a failed send
 * (`_enqueue`) and the instance's retriable send (`_send_retriable_request`). So a send in flight
 * at the withdrawal that fails afterwards is never retried.
 */
function holdRequests(ph: PostHogWebClient, open: () => boolean): void {
  const retry = retryQueueOf(ph);
  gate(retry, "retriableRequest", open);
  gate(retry, "_enqueue", open);
  gate(ph, "_send_request", open);
  gate(ph, "_send_retriable_request", open);
}

/** Drops what the SDK still holds to send: the retries, the pending batch, the pre-ready queue. */
function dropQueuedRequests(ph: PostHogWebClient): void {
  const retry = retryQueueOf(ph);
  if (retry)
    for (const key of Object.keys(retry))
      if (Array.isArray(Reflect.get(retry, key))) Reflect.set(retry, key, []);
  const batch = member(ph, "_requestQueue");
  if (batch && Array.isArray(Reflect.get(batch, "_queue"))) Reflect.set(batch, "_queue", []);
  if (Array.isArray(Reflect.get(ph, "__request_queue"))) Reflect.set(ph, "__request_queue", []);
}

/**
 * PostHog for the web (console, landing). The SDK is not even downloaded until the person
 * allows analytics: no script, no cookie, no request before consent. Autocapture and automatic
 * pageviews are off: only catalogued, scrubbed events are sent, each on its own request, at the
 * moment it is captured (no batching, no asynchronous compression). No feature flags or remote config are requested; without remote config posthog-js
 * does not start session recording, so replay stays off. Withdrawing consent drops whatever the
 * SDK still held to send (its pending batch and its retries) and closes every send path, so no
 * further request goes to PostHog, retries included; then it deletes PostHog's own cookie and
 * storage (its anonymous id, session and per-tab keys). Only posthog-js's opt-out marker stays,
 * which keeps it from sending.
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
    // Each event goes out when it is captured, so no batch is left waiting on a timer when the
    // member withdraws. What a failed send leaves for a retry is dropped by `dropQueuedRequests`.
    request_batching: false,
    // No gzip step: with the browser's CompressionStream, posthog-js compresses asynchronously and
    // calls fetch a moment later, so an event captured just before a withdrawal would leave after
    // it. Uncompressed, the request leaves while the event is captured.
    disable_compression: true,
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
      holdRequests(sdk, () => allowed);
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
      // `allowed` is already false, so every send path is closed; drop what was waiting to go.
      dropQueuedRequests(client);
      client.stopSessionRecording();
      client.reset();
      client.opt_out_capturing();
      clearTabStorage(apiKey);
    },
    setReplay: (on) =>
      withClient((ph) => (on ? ph.startSessionRecording() : ph.stopSessionRecording())),
  };
}
