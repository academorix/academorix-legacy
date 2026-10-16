import type { ConsentChoices } from "../core/consent";
import type { AnalyticsAdapter, TrackedEvent } from "../core/tracker";

/*
 * Ad-platform tags (launch campaign): the Meta pixel, the TikTok pixel and the LinkedIn Insight
 * Tag. Category `marketing`: the platform's script is not fetched and nothing is queued until the
 * person allows marketing — analytics consent alone never loads them; no replay. They receive only two signals — a page view and the
 * trial conversion (`trial_started`) — and never an event property: the platform's own tag
 * reads its click id (fbclid / ttclid / li_fat_id) from the URL, which attribution.ts carries
 * from the landing to the console. Ids come from env NAMES read by each app.
 *
 * Withdrawing marketing stops our sends at once, removes the script tags we injected, and tells
 * the platforms that have a consent API (Meta `consent revoke`, TikTok `revokeConsent`) so their
 * own automatic tracking stops too; a re-grant tells them `grant` again. LinkedIn has no consent
 * API: its already-loaded code stays in memory until the next page load, and we send it nothing.
 */

type Fn = ((...args: unknown[]) => void) & Record<string, unknown>;
type PixelWindow = Window & Record<string, unknown>;

interface PixelOptions {
  /** The window to use; injectable for tests. */
  win?: PixelWindow;
  /** Inject the platform script (default true). Off in tests. */
  loadScript?: boolean;
}

function pixel(
  id: string,
  { win, loadScript = true }: PixelOptions,
  boot: (w: PixelWindow, load: (src: string) => void) => void,
  send: (w: PixelWindow, e: TrackedEvent) => void,
  consent?: { grant: (w: PixelWindow) => void; revoke: (w: PixelWindow) => void },
): AnalyticsAdapter {
  const w = () =>
    win ?? (typeof window === "undefined" ? undefined : (window as unknown as PixelWindow));
  const scripts: HTMLScriptElement[] = [];
  const load = (src: string) => {
    if (!loadScript || typeof document === "undefined") return;
    const s = document.createElement("script");
    s.async = true;
    s.src = src;
    document.head.appendChild(s);
    scripts.push(s);
  };
  let booted = false;
  let allowed = false;
  // What the platform was last told; a revoke only ever follows a grant.
  let told = false;
  return {
    id,
    category: "marketing",
    track(e) {
      const g = w();
      if (allowed && booted && g) send(g, e);
    },
    setConsent(c: ConsentChoices) {
      allowed = c.marketing;
      const g = w();
      if (!g || allowed === told) return;
      told = allowed;
      if (!allowed) {
        consent?.revoke(g);
        for (const s of scripts.splice(0)) s.remove();
      } else if (!booted) {
        booted = true;
        boot(g, load);
      } else consent?.grant(g);
    },
  };
}

/**
 * Meta pixel (`fbevents.js`). `page_view` → `PageView`, `trial_started` → `StartTrial`
 * (standard event). The id is read from `NEXT_PUBLIC_META_PIXEL_ID` / `VITE_META_PIXEL_ID`.
 */
export function metaPixelAdapter({
  pixelId,
  ...opts
}: PixelOptions & { pixelId: string }): AnalyticsAdapter {
  const fbq = (w: PixelWindow) => w.fbq as Fn;
  return pixel(
    "meta-pixel",
    opts,
    (w, load) => {
      if (!w.fbq) {
        // The official stub: calls queue until fbevents.js replaces callMethod.
        const n = function (...args: unknown[]) {
          if (typeof n.callMethod === "function") (n.callMethod as Fn)(...args);
          else (n.queue as unknown[]).push(args);
        } as Fn;
        Object.assign(n, { push: n, loaded: true, version: "2.0", queue: [] });
        w.fbq = n;
        w._fbq ??= n;
        load("https://connect.facebook.net/en_US/fbevents.js");
      }
      fbq(w)("consent", "grant");
      fbq(w)("init", pixelId);
    },
    (w, e) => {
      if (e.name === "page_view") fbq(w)("track", "PageView");
      else if (e.name === "trial_started") fbq(w)("track", "StartTrial");
    },
    { grant: (w) => fbq(w)("consent", "grant"), revoke: (w) => fbq(w)("consent", "revoke") },
  );
}

const TTQ_METHODS = [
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
 * TikTok pixel (`events.js`). `page_view` → `ttq.page()`, `trial_started` → `StartTrial`
 * (a TikTok standard event). The id is read from `NEXT_PUBLIC_TIKTOK_PIXEL_ID` /
 * `VITE_TIKTOK_PIXEL_ID`.
 */
export function tiktokPixelAdapter({
  pixelId,
  ...opts
}: PixelOptions & { pixelId: string }): AnalyticsAdapter {
  const ttq = (w: PixelWindow) => w.ttq as Fn & unknown[];
  return pixel(
    "tiktok-pixel",
    opts,
    (w, load) => {
      // The official base code, typed: a queue array with deferred methods, then load(id).
      w.TiktokAnalyticsObject = "ttq";
      const q = (w.ttq ?? []) as unknown[] & Record<string, unknown>;
      w.ttq = q;
      const defer = (t: unknown[] & Record<string, unknown>, m: string) => {
        t[m] = (...args: unknown[]) => void t.push([m, ...args]);
      };
      for (const m of TTQ_METHODS) defer(q, m);
      const src = "https://analytics.tiktok.com/i18n/pixel/events.js";
      const i = ((q._i as Record<string, unknown>) ??= {});
      i[pixelId] = Object.assign([], { _u: src });
      ((q._t as Record<string, number>) ??= {})[pixelId] = Date.now();
      ((q._o as Record<string, unknown>) ??= {})[pixelId] = {};
      load(`${src}?sdkid=${encodeURIComponent(pixelId)}&lib=ttq`);
    },
    (w, e) => {
      if (e.name === "page_view") (ttq(w).page as Fn)();
      else if (e.name === "trial_started") (ttq(w).track as Fn)("StartTrial");
    },
    {
      grant: (w) => (ttq(w).grantConsent as Fn)(),
      revoke: (w) => (ttq(w).revokeConsent as Fn)(),
    },
  );
}

/**
 * LinkedIn Insight Tag (`insight.min.js`). The tag records page views itself; `trial_started`
 * fires the event-specific conversion `conversionId` (created in Campaign Manager) when set.
 * Read from `NEXT_PUBLIC_LINKEDIN_PARTNER_ID` / `VITE_LINKEDIN_PARTNER_ID` and
 * `VITE_LINKEDIN_TRIAL_CONVERSION_ID`.
 */
export function linkedinInsightAdapter({
  partnerId,
  conversionId,
  ...opts
}: PixelOptions & { partnerId: string; conversionId?: string }): AnalyticsAdapter {
  return pixel(
    "linkedin-insight",
    opts,
    (w, load) => {
      w._linkedin_partner_id = partnerId;
      const ids = ((w._linkedin_data_partner_ids as string[] | undefined) ??= []);
      if (!ids.includes(partnerId)) ids.push(partnerId);
      if (!w.lintrk) {
        const q: unknown[] = [];
        w.lintrk = Object.assign((a: unknown, b: unknown) => void q.push([a, b]), { q });
      }
      load("https://snap.licdn.com/li.lms-analytics/insight.min.js");
    },
    (w, e) => {
      if (e.name === "trial_started" && conversionId)
        (w.lintrk as Fn)("track", { conversion_id: Number(conversionId) });
    },
  );
}
