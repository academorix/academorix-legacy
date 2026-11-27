import type { ConsentChoices } from "../core/consent";
import type { AnalyticsAdapter, TrackedEvent } from "../core/tracker";

type Snaptr = ((...args: unknown[]) => void) & { queue?: unknown[]; handleRequest?: unknown };
interface SnaptrWindow {
  snaptr?: Snaptr;
}

export interface SnapPixelOptions {
  /** The pixel id (a UUID), read by the landing from `NEXT_PUBLIC_SNAP_PIXEL_ID`. */
  pixelId: string;
  /**
   * Which catalogued events are ad conversions, as Snap standard event names (`SIGN_UP`).
   * Return null for everything else — only these and `PAGE_VIEW` are sent, with no properties
   * (an event carrying a `dedupeId` adds it as `client_dedup_id`).
   */
  conversion: (e: TrackedEvent) => string | null;
  win?: Window & SnaptrWindow;
  /** Inject scevent.min.js (default true). Off in tests. */
  loadScript?: boolean;
}

/**
 * Snap Pixel for the landing only, gated on the `advertising` consent. Nothing loads before that
 * yes; `init` carries no user data (no email or phone, so no advanced matching) and the page view
 * is the app's own, with a masked route. Snap has no revoke call: a withdrawal stops every event
 * from this adapter at once, and the library, once loaded, stays until the next page load (the
 * private-path guard asks for that load).
 */
export function snapPixelAdapter({
  pixelId,
  conversion,
  win,
  loadScript = true,
}: SnapPixelOptions): AnalyticsAdapter {
  let booted = false;
  let allowed = false;
  const w = () =>
    win ?? (typeof window === "undefined" ? undefined : (window as Window & SnaptrWindow));

  const boot = () => {
    const g = w();
    if (!g || booted) return;
    booted = true;
    if (!g.snaptr) {
      const snaptr: Snaptr = (...args: unknown[]) =>
        snaptr.handleRequest
          ? (snaptr.handleRequest as (...a: unknown[]) => void)(...args)
          : void snaptr.queue!.push(args);
      snaptr.queue = [];
      g.snaptr = snaptr;
      if (loadScript && typeof document !== "undefined") {
        const s = document.createElement("script");
        s.async = true;
        s.src = "https://sc-static.net/scevent.min.js";
        document.head.appendChild(s);
      }
    }
    g.snaptr("init", pixelId, {});
  };

  return {
    id: "snap-pixel",
    category: "advertising",
    track(e) {
      const snaptr = w()?.snaptr;
      if (!allowed || !snaptr) return;
      if (e.name === "page_view") return void snaptr("track", "PAGE_VIEW");
      const name = conversion(e);
      if (!name) return;
      if (e.dedupeId) snaptr("track", name, { client_dedup_id: e.dedupeId });
      else snaptr("track", name);
    },
    setConsent(c: ConsentChoices) {
      allowed = c.advertising;
      if (allowed) boot();
    },
  };
}
