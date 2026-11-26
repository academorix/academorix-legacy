import type { ConsentChoices } from "../core/consent";
import type { AnalyticsAdapter, TrackedEvent } from "../core/tracker";

type Fbq = ((...args: unknown[]) => void) & {
  queue?: unknown[];
  loaded?: boolean;
  version?: string;
  /** Meta's switch for the page view the pixel fires on every `history.pushState`. */
  disablePushState?: boolean;
};
interface FbqWindow {
  fbq?: Fbq;
  _fbq?: Fbq;
}

export interface MetaPixelOptions {
  /** The numeric pixel id, read by the landing from `NEXT_PUBLIC_META_PIXEL_ID`. */
  pixelId: string;
  /**
   * Which catalogued events are ad conversions, as Meta standard event names
   * (`Lead`, `CompleteRegistration`). Return null for everything else — only these and
   * `PageView` are sent, with no properties (an event carrying a `dedupeId` adds it as the
   * `eventID`, matching the server-side Conversions API event).
   */
  conversion: (e: TrackedEvent) => string | null;
  win?: Window & FbqWindow;
  /** Inject fbevents.js (default true). Off in tests. */
  loadScript?: boolean;
}

/**
 * Meta Pixel for the landing and the console sign-up only, gated on the `advertising`
 * consent. Nothing loads before
 * that yes; no advanced matching (no email / phone hashing on the client — server-side
 * conversions carry hashed ids instead) and no automatic button / form scraping.
 */
export function metaPixelAdapter({
  pixelId,
  conversion,
  win,
  loadScript = true,
}: MetaPixelOptions): AnalyticsAdapter {
  let booted = false;
  let allowed = false;
  const w = () =>
    win ?? (typeof window === "undefined" ? undefined : (window as Window & FbqWindow));

  const boot = () => {
    const g = w();
    if (!g || booted) return;
    booted = true;
    if (!g.fbq) {
      const fbq: Fbq = (...args: unknown[]) => void fbq.queue!.push(args);
      fbq.queue = [];
      fbq.loaded = true;
      fbq.version = "2.0";
      g.fbq = fbq;
      g._fbq = fbq;
      if (loadScript && typeof document !== "undefined") {
        const s = document.createElement("script");
        s.async = true;
        s.src = "https://connect.facebook.net/en_US/fbevents.js";
        document.head.appendChild(s);
      }
    }
    // No automatic page view: neither the configuration's nor the one the pixel fires on every
    // `history.pushState` (`disablePushState`); the app sends `page_view` itself, with a masked route.
    g.fbq.disablePushState = true;
    g.fbq("set", "autoConfig", false, pixelId);
    g.fbq("init", pixelId);
  };

  return {
    id: "meta-pixel",
    category: "advertising",
    track(e) {
      const fbq = w()?.fbq;
      if (!allowed || !fbq) return;
      if (e.name === "page_view") return void fbq("track", "PageView");
      const name = conversion(e);
      if (!name) return;
      // The same `eventID` as the server's Conversions API event: Meta counts the pair once.
      if (e.dedupeId) fbq("track", name, {}, { eventID: e.dedupeId });
      else fbq("track", name);
    },
    setConsent(c: ConsentChoices) {
      allowed = c.advertising;
      if (allowed) boot();
      w()?.fbq?.("consent", allowed ? "grant" : "revoke");
    },
  };
}
