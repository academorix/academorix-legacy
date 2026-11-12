import type { ConsentChoices } from "../core/consent";
import type { AnalyticsAdapter, TrackedEvent } from "../core/tracker";

type Gtag = (...args: unknown[]) => void;
interface GtagWindow {
  dataLayer?: unknown[];
  gtag?: Gtag;
}

export interface GoogleAdsOptions {
  /** `AW-…`, read by the landing from `NEXT_PUBLIC_GOOGLE_ADS_ID`. */
  conversionId: string;
  /**
   * The conversion label (the part after `AW-…/`) for a catalogued event, or null.
   * Only these events are sent, with no properties (an event carrying a `dedupeId` sends it as
   * the `transaction_id`, matching the server-side offline conversion's `orderId`).
   */
  conversion: (e: TrackedEvent) => string | null;
  win?: Window & GtagWindow;
  /** Inject gtag.js when no other tag has (default true). Off in tests. */
  loadScript?: boolean;
}

/**
 * Google Ads conversion tag for the landing and the console sign-up only, gated on the
 * `advertising` consent
 * (Consent Mode v2: ad storage stays denied until that yes). Shares gtag with GA4 when both
 * are configured. No enhanced conversions on the client — hashed ids go server-side.
 */
export function googleAdsAdapter({
  conversionId,
  conversion,
  win,
  loadScript = true,
}: GoogleAdsOptions): AnalyticsAdapter {
  let booted = false;
  let allowed = false;
  const w = () =>
    win ?? (typeof window === "undefined" ? undefined : (window as Window & GtagWindow));

  const boot = () => {
    const g = w();
    if (!g || booted) return;
    booted = true;
    g.dataLayer = g.dataLayer ?? [];
    if (!g.gtag) {
      g.gtag = function gtag() {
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
      if (loadScript && typeof document !== "undefined") {
        const s = document.createElement("script");
        s.async = true;
        s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(conversionId)}`;
        document.head.appendChild(s);
      }
    }
    g.gtag("config", conversionId, { allow_ad_personalization_signals: false });
  };

  return {
    id: "google-ads",
    category: "advertising",
    track(e) {
      const g = w();
      if (!allowed || !g?.gtag) return;
      const label = conversion(e);
      if (!label) return;
      // `transaction_id` = the server-side conversion's `orderId`: Google Ads counts it once.
      g.gtag("event", "conversion", {
        send_to: `${conversionId}/${label}`,
        ...(e.dedupeId ? { transaction_id: e.dedupeId } : {}),
      });
    },
    setConsent(c: ConsentChoices) {
      allowed = c.advertising;
      if (allowed) boot();
      // Personalisation stays denied: conversions are measured, audiences are not built.
      w()?.gtag?.("consent", "update", {
        ad_storage: allowed ? "granted" : "denied",
        ad_user_data: allowed ? "granted" : "denied",
        ad_personalization: "denied",
      });
    },
  };
}
