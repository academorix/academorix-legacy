import type { ConsentChoices } from "../core/consent";
import type { AnalyticsAdapter, TrackedEvent } from "../core/tracker";

type Ttq = unknown[] & Record<string, unknown>;
interface TtqWindow {
  ttq?: Ttq;
  TiktokAnalyticsObject?: string;
}
type TtqCall = (...args: unknown[]) => void;

export interface TikTokPixelOptions {
  /** The pixel code, read by the landing from `NEXT_PUBLIC_TIKTOK_PIXEL_ID`. */
  pixelId: string;
  /**
   * Which catalogued events are ad conversions, as TikTok standard event names (`ClickButton`,
   * `SubmitForm`). Return null for everything else — only these and the page view are sent, with
   * no properties (an event carrying a `dedupeId` adds it as the `event_id`).
   */
  conversion: (e: TrackedEvent) => string | null;
  win?: Window & TtqWindow;
  /** Inject events.js (default true). Off in tests. */
  loadScript?: boolean;
}

const METHODS = [
  "page",
  "track",
  "identify",
  "instances",
  "debug",
  "on",
  "off",
  "once",
  "ready",
  "alias",
  "group",
  "enableCookie",
  "disableCookie",
  "holdConsent",
  "revokeConsent",
  "grantConsent",
];

/**
 * TikTok Pixel for the landing only, gated on the `advertising` consent. Nothing loads before that
 * yes; the library is started with consent held, granted by the yes and revoked by a withdrawal
 * (`revokeConsent`). No `identify` (no email or phone), and the page view is the app's own call
 * with a masked route.
 */
export function tiktokPixelAdapter({
  pixelId,
  conversion,
  win,
  loadScript = true,
}: TikTokPixelOptions): AnalyticsAdapter {
  let booted = false;
  let allowed = false;
  const w = () =>
    win ?? (typeof window === "undefined" ? undefined : (window as Window & TtqWindow));
  const call = (method: string, ...args: unknown[]) =>
    void (w()?.ttq?.[method] as TtqCall | undefined)?.(...args);

  const boot = () => {
    const g = w();
    if (!g || booted) return;
    booted = true;
    if (!g.ttq) {
      // The vendor's own queue: a list that also answers the method names, replayed by events.js.
      const ttq = [] as unknown as Ttq;
      g.TiktokAnalyticsObject = "ttq";
      g.ttq = ttq;
      for (const m of METHODS) ttq[m] = (...args: unknown[]) => void ttq.push([m, ...args]);
      ttq.load = (id: string, options?: unknown) => {
        const src = "https://analytics.tiktok.com/i18n/pixel/events.js";
        // What events.js reads back: per pixel id its queue, script address, start time and options.
        const t = ttq as Record<string, Record<string, unknown> | undefined>;
        const into = (key: string, value: unknown) => {
          const table = (t[key] ??= {});
          table[id] = value;
          return table;
        };
        const queue = [] as unknown[] & { _u?: string };
        queue._u = src;
        into("_i", queue);
        into("_t", Date.now());
        into("_o", options || {});
        if (loadScript && typeof document !== "undefined") {
          const s = document.createElement("script");
          s.async = true;
          s.src = `${src}?sdkid=${encodeURIComponent(id)}&lib=ttq`;
          document.head.appendChild(s);
        }
      };
    }
    // Consent held before the library starts: it stores and sends nothing until `grantConsent`.
    call("holdConsent");
    call("load", pixelId);
  };

  return {
    id: "tiktok-pixel",
    category: "advertising",
    track(e) {
      if (!allowed || !w()?.ttq) return;
      if (e.name === "page_view") return call("page");
      const name = conversion(e);
      if (!name) return;
      if (e.dedupeId) call("track", name, {}, { event_id: e.dedupeId });
      else call("track", name);
    },
    setConsent(c: ConsentChoices) {
      allowed = c.advertising;
      if (allowed) boot();
      if (booted) call(allowed ? "grantConsent" : "revokeConsent");
    },
  };
}
