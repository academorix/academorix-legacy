import type { Catalog, EventProps } from "./catalog";
import { allows, type ConsentChoices, type ConsentState, type ConsentStore } from "./consent";
import { sanitizeProps } from "./redact";
import { replayAllowedOn, REPLAY_BLOCKED_ROUTES } from "./replay";

/** What an adapter receives: already allow-listed and scrubbed. */
export interface TrackedEvent {
  name: string;
  props: Readonly<Record<string, string | number | boolean>>;
  /** Super-properties (surface, app version) — set once per app. */
  context: Readonly<Record<string, string>>;
  at: string;
  /** Undeclared or ill-typed keys that were dropped (for the debug adapter only). */
  dropped: readonly string[];
  /**
   * Advertising adapters only: the id the server sent the same conversion under (Meta `eventID`,
   * Google Ads `transaction_id`), so the ad platform counts the browser and the server event once.
   * Never given to an `analytics` or `local` adapter.
   */
  dedupeId?: string;
}

/** Per-call options for `track`. */
export interface TrackOptions {
  /** The server-side conversion's id, for advertising adapters only (`TrackedEvent.dedupeId`). */
  dedupeId?: string;
}

export interface AnalyticsAdapter {
  id: string;
  /**
   * `local` never leaves the device (the console debug adapter) and needs no consent;
   * `analytics` sends to a provider and only receives events once analytics is allowed;
   * `advertising` (ad conversion pixels) only once advertising is allowed.
   */
  category: "local" | "analytics" | "advertising";
  track(e: TrackedEvent): void;
  identify?(distinctId: string): void;
  reset?(): void;
  /** Consent changed: opt the provider in or out. */
  setConsent?(c: ConsentChoices): void;
  /** Start / stop masked session replay (consent AND route both allow it). */
  setReplay?(on: boolean): void;
}

export interface AnalyticsOptions<C extends Catalog> {
  catalog: C;
  adapters: readonly AnalyticsAdapter[];
  consent: ConsentStore;
  /** Super-properties: `{ surface: "console", app_version: "1.4.0" }`. Keep them non-personal. */
  context?: Readonly<Record<string, string>>;
  replayBlockedRoutes?: readonly RegExp[];
  now?: () => Date;
  /** Called for a name that isn't in the catalog (dev: warn). */
  onUnknownEvent?: (name: string) => void;
}

export interface Analytics<C extends Catalog> {
  readonly catalog: C;
  track<K extends keyof C & string>(name: K, props: EventProps<C[K]>, options?: TrackOptions): void;
  /** A route change: a `page_view` (web) plus the replay gate for that route. */
  page(path: string, referrerPath?: string): void;
  /** A native screen: a `screen_view` plus the replay gate. */
  screen(screen: string, path?: string): void;
  /**
   * An opaque distinct id for a signed-in ADULT (staff, coach, guardian). Athlete personas —
   * children — are never identified; pass `persona` and the call is ignored for them.
   */
  identify(distinctId: string, persona: "staff" | "coach" | "family" | "athlete"): void;
  reset(): void;
  consent: ConsentStore;
  /**
   * Support access (spec 046, criterion 8.3): while an Impersonation Session is active, session
   * replay is off whatever the consent and route, and every event carries `impersonated: true`
   * in its context. Pass false when the session ends.
   */
  setImpersonated(on: boolean): void;
  /** Is replay recording right now (consent + current route)? */
  readonly replaying: boolean;
}

/**
 * The one tracker per app. Events are allow-listed and scrubbed before any adapter sees
 * them; provider adapters are gated on consent, and replay on consent AND the route.
 */
export function createAnalytics<const C extends Catalog>(opts: AnalyticsOptions<C>): Analytics<C> {
  const { catalog, adapters, consent } = opts;
  const now = opts.now ?? (() => new Date());
  const context = { ...opts.context };
  const blocked = opts.replayBlockedRoutes ?? REPLAY_BLOCKED_ROUTES;
  let currentPath = "/";
  let replaying = false;
  let impersonated = false;

  const deliverTo = (s: ConsentState) =>
    adapters.filter((a) => a.category === "local" || allows(s, a.category));

  const syncReplay = () => {
    const on =
      !impersonated && allows(consent.get(), "replay") && replayAllowedOn(currentPath, blocked);
    if (on === replaying) return;
    replaying = on;
    for (const a of adapters) if (a.category === "analytics") a.setReplay?.(on);
  };

  const applyConsent = (s: ConsentState) => {
    for (const a of adapters) a.setConsent?.(s.choices);
    syncReplay();
  };
  applyConsent(consent.get());
  consent.subscribe(applyConsent);

  const send = (name: string, props: Readonly<Record<string, unknown>>, options?: TrackOptions) => {
    const spec = catalog[name];
    if (!spec) {
      opts.onUnknownEvent?.(name);
      return;
    }
    const clean = sanitizeProps(spec, props);
    const event: TrackedEvent = {
      name,
      props: clean.props,
      context: impersonated ? { ...context, impersonated: "true" } : context,
      at: now().toISOString(),
      dropped: clean.dropped,
    };
    const dedupeId = options?.dedupeId?.trim();
    const adEvent: TrackedEvent = dedupeId ? { ...event, dedupeId } : event;
    for (const a of deliverTo(consent.get())) {
      try {
        a.track(a.category === "advertising" ? adEvent : event);
      } catch {
        /* an adapter failure never breaks the app */
      }
    }
  };

  return {
    catalog,
    consent,
    get replaying() {
      return replaying;
    },
    setImpersonated(on) {
      impersonated = on;
      syncReplay();
    },
    track: (name, props, options) =>
      send(name, props as Readonly<Record<string, unknown>>, options),
    page(path, referrerPath) {
      currentPath = path;
      syncReplay();
      if ("page_view" in catalog)
        send("page_view", { path, ...(referrerPath ? { referrer_path: referrerPath } : {}) });
    },
    screen(screen, path) {
      if (path) currentPath = path;
      syncReplay();
      if ("screen_view" in catalog) send("screen_view", { screen, ...(path ? { path } : {}) });
    },
    identify(distinctId, persona) {
      if (persona === "athlete") return;
      for (const a of deliverTo(consent.get())) a.identify?.(distinctId);
    },
    reset() {
      for (const a of adapters) a.reset?.();
    },
  };
}
