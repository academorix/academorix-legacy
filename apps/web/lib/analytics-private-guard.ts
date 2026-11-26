import type { AnalyticsAdapter, ConsentChoices } from "@academorix/analytics";

/**
 * Destination libraries (gtag.js for GA4 and Google Ads, the Meta Pixel, posthog-js) read the real
 * page address themselves, so a pay, join, share, certificate or magic-link token in the path
 * would reach them even though our own events carry the masked route. Until the analytics package
 * sends an explicit masked address, the landing keeps every destination off a private path:
 *
 * - nothing is booted (no script is fetched) while the path is private, and the consent answer is
 *   kept and applied when the visitor reaches a public page;
 * - no `page_view`, event or identify reaches a destination while the path is private;
 * - a destination that is already loaded is switched off at runtime where it has a switch:
 *   `ga-disable-<id>` for a GA4 measurement id (the only id gtag documents it for), `fbq("consent",
 *   "revoke")` for Meta, `ttq.revokeConsent()` for TikTok, and gtag consent denied (`ad_storage`, `ad_user_data`, `ad_personalization`)
 *   for Google Ads; the opt-out is lifted when the visitor reaches a public page again;
 * - Snap and LinkedIn have no revoke call: their adapters stop sending at once, and the full page
 *   load below is what ends the library;
 * - `enforcePrivatePath` forces a full page load when a loaded destination meets a private path:
 *   that is the only way to stop a loaded script from reading `location.href`, and for a destination
 *   without a switch it is the only control.
 *
 * History navigation that is not a link click (Back or Forward onto a private page, a restore from
 * the back-forward cache) is handled by `watchHistoryNavigation`: it listens on the window in the
 * capture phase, before any destination's own listener, and applies the opt-out flags and the full
 * reload synchronously in the handler (`enforcePrivatePath`).
 *
 * A destination that was loaded and then withdrawn is still loaded: `loaded` stays true, its opt-out
 * flag is set at the withdrawal, and a private path still forces the full page load.
 *
 * PostHog has no opt-out switch this guard can set from outside the package (posthog-js is imported
 * as a module, there is no global to call): the full page load is the ONLY control on a private path.
 * Its own `opt_out_capturing` is called by the adapter at a withdrawal, which stops capture but not
 * the read of the address, and its `before_send` masks id-like segments only, not an arbitrary token.
 * Our own `track` and `identify` never reach it on a private path (the guard drops them), so what
 * is left is what the library sends by itself (queued or remote-config captures) until the reload.
 *
 * Residual risk, owed to the analytics package lane (owner checklist item 18): the landing cannot
 * stop a destination that is already loaded from reading `location.href` in the instant between the
 * history change and its own handler. The package adapters already ask for no automatic page view
 * (GA4 `send_page_view: false`, Meta `autoConfig` off), but GA4's enhanced measurement "page changes
 * based on browser history events" is a property setting, and nothing here sends an explicit masked
 * `page_location`. The proper fix is in the package: an explicit masked address on every event.
 *
 * Pure (no React, no imports beyond types), so the node test can run it with a fake window.
 */
export interface GuardedDestination extends AnalyticsAdapter {
  /** Has the library been started (consent given and not held back by a private path)? */
  readonly started: boolean;
  /**
   * Has the library EVER been started in this page life? Stays true after a withdrawal: a script that
   * was loaded keeps reading `location.href` whatever the visitor answered later, so only a full page
   * load ends it (`enforcePrivatePath` asks for one on a private path).
   */
  readonly loaded: boolean;
  /** The path changed: start the destination on a public path, switch it off on a private one. */
  sync(): void;
}

export interface GuardOptions {
  /** Is the address bar on a private path right now? Read live, never cached. */
  isPrivate: () => boolean;
  /** Switch an already started library off (true) or back on (false). Best effort, never throws. */
  setOptOut?: (off: boolean) => void;
}

export function guardDestination(
  inner: AnalyticsAdapter,
  { isPrivate, setOptOut }: GuardOptions,
): GuardedDestination {
  let last: ConsentChoices | null = null;
  let started = false;
  let loaded = false;
  const wants = (c: ConsentChoices) =>
    inner.category === "advertising" ? c.advertising : c.analytics;
  let flagged = false; // the opt-out flag is set (a private path, or a withdrawal)
  const optOut = (off: boolean) => {
    flagged = off;
    try {
      setOptOut?.(off);
    } catch {
      /* an opt-out failure never breaks the page */
    }
  };

  let heldOff = false;
  const apply = (changed: boolean) => {
    if (!last) return;
    if (isPrivate()) {
      // Never boot here. A library that is already loaded is switched off until a public page.
      if (started && !heldOff) {
        heldOff = true;
        optOut(true);
      }
      return;
    }
    if (heldOff) heldOff = false;
    if (flagged && wants(last)) {
      optOut(false);
      changed = true; // the adapter re-grants what the opt-out revoked
    }
    if (changed || (!started && wants(last))) inner.setConsent?.(last);
    if (wants(last)) {
      started = true;
      loaded = true;
    }
  };

  return {
    id: inner.id,
    category: inner.category,
    get started() {
      return started;
    },
    get loaded() {
      return loaded;
    },
    track(e) {
      if (isPrivate()) return;
      inner.track(e);
    },
    identify: inner.identify
      ? (id) => {
          if (!isPrivate()) inner.identify?.(id);
        }
      : undefined,
    reset: inner.reset ? () => inner.reset?.() : undefined,
    setReplay: inner.setReplay ? (on) => inner.setReplay?.(on) : undefined,
    setConsent(c) {
      last = c;
      if (!wants(c) && started) {
        // A withdrawal is passed on at once, on any path: opting out is never held back. The library
        // stays loaded (only a page load removes it), so its opt-out flag is set as well: nothing more
        // is sent whatever it still reads.
        inner.setConsent?.(c);
        started = false;
        if (!flagged) optOut(true);
        return;
      }
      apply(true);
    },
    sync: () => apply(false),
  };
}

/**
 * `ga-disable-<id>` is the documented gtag.js switch for a GA4 measurement id: with it true nothing
 * is sent for that id. Give it GA ids only (never the Google Ads `AW-` id, `adsOptOut` is for that).
 */
export function gtagOptOut(ids: readonly (string | undefined)[]) {
  return (off: boolean) => {
    if (typeof window === "undefined") return;
    for (const id of ids)
      if (id) (window as unknown as Record<string, unknown>)[`ga-disable-${id}`] = off;
  };
}

/**
 * Google Ads switch: gtag consent mode denied for storage, user data and personalisation. The
 * adapter grants again (`setConsent`) when the visitor reaches a public page and still wants ads.
 */
export function adsOptOut() {
  return (off: boolean) => {
    if (typeof window === "undefined") return;
    const gtag = (window as unknown as { gtag?: (...a: unknown[]) => void }).gtag;
    if (off)
      gtag?.("consent", "update", {
        ad_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
      });
  };
}

/** Meta Pixel consent switch: revoke stops sending, grant (the adapter's own call) resumes. */
export function fbqOptOut() {
  return (off: boolean) => {
    if (typeof window === "undefined") return;
    const fbq = (window as unknown as { fbq?: (...a: unknown[]) => void }).fbq;
    if (off) fbq?.("consent", "revoke");
  };
}

/** TikTok Pixel consent switch: revoke stops sending, grant (the adapter's own call) resumes. */
export function ttqOptOut() {
  return (off: boolean) => {
    if (typeof window === "undefined") return;
    const ttq = (window as unknown as { ttq?: { revokeConsent?: () => void } }).ttq;
    if (off) ttq?.revokeConsent?.();
  };
}

/**
 * Re-evaluate every guard for the address bar as it is now: start a destination on a public path,
 * switch it off (opt-out flags) on a private one, and when a loaded destination meets a private path
 * ask for a full page load, which is the only way to stop a loaded script reading `location.href`.
 * Synchronous and idempotent. Returns true when a reload was asked for.
 */
export function enforcePrivatePath(
  guards: readonly GuardedDestination[],
  { isPrivate, reload }: { isPrivate: () => boolean; reload: () => void },
): boolean {
  for (const g of guards) g.sync();
  if (!isPrivate() || !guards.some((g) => g.loaded)) return false;
  reload();
  return true;
}

interface HistoryTarget {
  addEventListener(type: string, listener: (e: Event) => void, options?: boolean | object): void;
  removeEventListener(type: string, listener: (e: Event) => void, options?: boolean | object): void;
}

/**
 * Back, Forward and a restore from the back-forward cache change the address without a click and
 * without a router call. Listens for `popstate` and `pageshow` (only when `persisted`) on the window
 * in the capture phase, so it runs before a destination's own history listener, and enforces the
 * private-path rule synchronously. Returns the function that removes the listeners.
 */
export function watchHistoryNavigation(target: HistoryTarget, enforce: () => void): () => void {
  const onPop = () => enforce();
  const onShow = (e: Event) => {
    if ((e as Event & { persisted?: boolean }).persisted) enforce();
  };
  target.addEventListener("popstate", onPop, { capture: true });
  target.addEventListener("pageshow", onShow, { capture: true });
  return () => {
    target.removeEventListener("popstate", onPop, { capture: true });
    target.removeEventListener("pageshow", onShow, { capture: true });
  };
}
