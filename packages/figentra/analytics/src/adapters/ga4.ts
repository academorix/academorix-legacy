import type { ConsentChoices } from "../core/consent";
import type { AnalyticsAdapter } from "../core/tracker";

type Gtag = (...args: unknown[]) => void;
interface GtagWindow {
  dataLayer?: unknown[];
  gtag?: Gtag;
}

export interface Ga4Options {
  /** `G-…`, read by the landing from `NEXT_PUBLIC_GA_ID`. */
  measurementId: string;
  /** The window to use; injectable for tests. */
  win?: Window & GtagWindow;
  /** Inject gtag.js (default true). Off in tests. */
  loadScript?: boolean;
  /**
   * Cross-domain measurement (landing ↔ console): gtag's linker adds `_gl` to links between
   * these hosts so one visitor stays one GA4 user. Active only once gtag loads (after consent).
   */
  linkerDomains?: readonly string[];
}

/**
 * GA4 for the landing and the console sign-up (never the mobile app). Consent Mode v2: everything is
 * `denied` by default and gtag.js is only fetched once analytics is allowed. Then
 * `analytics_storage` follows analytics, and `ad_storage`, `ad_user_data` and `ad_personalization`
 * follow marketing (Google Ads conversion signals), updated on every change. No Google signals;
 * page_view is sent by us (catalogued, paths normalised).
 */
export function ga4Adapter({
  measurementId,
  win,
  loadScript = true,
  linkerDomains,
}: Ga4Options): AnalyticsAdapter {
  let ready = false;
  const w = () =>
    win ?? (typeof window === "undefined" ? undefined : (window as Window & GtagWindow));

  const boot = () => {
    const g = w();
    if (!g || ready) return;
    ready = true;
    g.dataLayer = g.dataLayer ?? [];
    g.gtag =
      g.gtag ??
      function gtag() {
        // gtag.js reads the `arguments` object, not an array.
        // eslint-disable-next-line prefer-rest-params
        g.dataLayer!.push(arguments);
      };
    g.gtag("consent", "default", {
      analytics_storage: "denied",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
    });
    g.gtag("js", new Date());
    g.gtag("config", measurementId, {
      send_page_view: false,
      allow_google_signals: false,
      ...(linkerDomains?.length ? { linker: { domains: [...linkerDomains] } } : {}),
    });
    if (loadScript && typeof document !== "undefined") {
      const s = document.createElement("script");
      s.async = true;
      s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
      document.head.appendChild(s);
    }
  };

  let allowed = false;
  return {
    id: "ga4",
    category: "analytics",
    track(e) {
      const g = w();
      if (!allowed || !g?.gtag) return;
      if (e.name === "page_view") g.gtag("event", "page_view", { page_path: e.props.path });
      else g.gtag("event", e.name, { ...e.props });
    },
    setConsent(c: ConsentChoices) {
      allowed = c.analytics;
      if (c.analytics) boot();
      w()?.gtag?.("consent", "update", consentMode(c));
    },
  };
}

/** GA4 Consent Mode v2 from the person's choices: analytics → analytics_storage, marketing → ad_*. */
function consentMode(c: ConsentChoices) {
  const v = (on: boolean) => (on ? "granted" : "denied");
  return {
    analytics_storage: v(c.analytics),
    ad_storage: v(c.marketing),
    ad_user_data: v(c.marketing),
    ad_personalization: v(c.marketing),
  };
}
