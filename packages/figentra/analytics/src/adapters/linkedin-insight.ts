import type { ConsentChoices } from "../core/consent";
import type { AnalyticsAdapter, TrackedEvent } from "../core/tracker";

type Lintrk = ((...args: unknown[]) => void) & { q?: unknown[] };
interface LinkedInWindow {
  _linkedin_data_partner_ids?: string[];
  _linkedin_partner_id?: string;
  lintrk?: Lintrk;
}

export interface LinkedInInsightOptions {
  /** The partner id, read by the landing from `NEXT_PUBLIC_LINKEDIN_PARTNER_ID`. */
  partnerId: string;
  /**
   * The Campaign Manager conversion id for a catalogued event, or null. Only these are sent, with
   * no properties (an event carrying a `dedupeId` adds it as the `event_id`). Without a conversion
   * id the Insight Tag still counts the page it loaded on, nothing else.
   */
  conversion: (e: TrackedEvent) => number | null;
  win?: Window & LinkedInWindow;
  /** Inject insight.min.js (default true). Off in tests. */
  loadScript?: boolean;
}

/**
 * LinkedIn Insight Tag for the landing only, gated on the `advertising` consent. Nothing loads
 * before that yes. The tag counts the page it is loaded on by itself (no call to switch that off,
 * and none for later client navigations: only the loading page is counted) and has no revoke
 * call: a withdrawal stops every conversion call from this adapter at once, and the library,
 * once loaded, stays until the next page load (the private-path guard asks for that load).
 */
export function linkedInInsightAdapter({
  partnerId,
  conversion,
  win,
  loadScript = true,
}: LinkedInInsightOptions): AnalyticsAdapter {
  let booted = false;
  let allowed = false;
  const w = () =>
    win ?? (typeof window === "undefined" ? undefined : (window as Window & LinkedInWindow));

  const boot = () => {
    const g = w();
    if (!g || booted) return;
    booted = true;
    g._linkedin_partner_id = partnerId;
    g._linkedin_data_partner_ids = g._linkedin_data_partner_ids ?? [];
    if (!g._linkedin_data_partner_ids.includes(partnerId))
      g._linkedin_data_partner_ids.push(partnerId);
    if (!g.lintrk) {
      const lintrk: Lintrk = (...args: unknown[]) => void lintrk.q!.push(args);
      lintrk.q = [];
      g.lintrk = lintrk;
      if (loadScript && typeof document !== "undefined") {
        const s = document.createElement("script");
        s.async = true;
        s.src = "https://snap.licdn.com/li.lms-analytics/insight.min.js";
        document.head.appendChild(s);
      }
    }
  };

  return {
    id: "linkedin-insight",
    category: "advertising",
    track(e) {
      const lintrk = w()?.lintrk;
      if (!allowed || !lintrk) return;
      const id = conversion(e);
      if (id === null) return;
      lintrk("track", { conversion_id: id, ...(e.dedupeId ? { event_id: e.dedupeId } : {}) });
    },
    setConsent(c: ConsentChoices) {
      allowed = c.advertising;
      if (allowed) boot();
    },
  };
}
