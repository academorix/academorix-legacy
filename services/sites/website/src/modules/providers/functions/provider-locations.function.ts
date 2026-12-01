/*
 * Provider processing locations, read from each provider's own published page (ACA-1088). CTO decision of
 * 26 Nov 2026 on the owner's "apply all recommendations": a location comes from the provider's published
 * data-location or sub-processor page plus our own account's region setting; each entry names the page it
 * was read from and the date it was read; where the provider lets us choose a region, the entry records the
 * one closest to the UAE, and a follow-up says so when our account is not shown to be on it. The CTO confirms
 * these in place of the owner.
 *
 * Migration 10 writes `location` into the provider's site-fields row where nobody has set one (and never
 * over an operator's edit). The Ops console shows `sources` and `readOn` next to the location while the row
 * still says exactly `location` (`locationSourceOf`); once an operator writes a different location, the
 * value is theirs and no source is claimed for it. The same list feeds the sub-processor list (ACA-105,
 * `apps/academorix/help/src/internal/policies/sub-processors.md`).
 *
 * Intercom has no provider row (owner, 15 and 16 Nov: out of the provider list, migration 6), so its entry
 * is never shown in Ops; it is kept here because the support chat can still be pointed at it
 * (`support.chat.provider`), and the sub-processor list needs its location.
 */

export interface LocationSource {
  /** What the provider row says (at most `LOCATION_MAX` characters). Migration 10 writes this text. */
  location: string;
  /** The provider pages it was read from, the main one first (https only). */
  sources: readonly string[];
  /** The day the pages were read (YYYY-MM-DD). */
  readOn: string;
  /** The region choice the provider offers and the one closest to the UAE; null when there is no choice. */
  regionChoice: string | null;
  /** What is still to check in our own account; null when nothing is. */
  followUp: string | null;
  /** False where there is no provider row in Ops (Intercom). */
  listed: boolean;
}

export const LOCATION_FROM_SOURCE: Readonly<Record<string, LocationSource>> = {
  resend: {
    location: "United States (account data and logs); email sent from Ireland (AWS eu-west-1)",
    sources: ["https://resend.com/docs/dashboard/domains/regions"],
    readOn: "2026-11-27",
    regionChoice:
      "A sending region per domain: us-east-1 (North Virginia), eu-west-1 (Ireland), sa-east-1 (São Paulo), ap-northeast-1 (Tokyo). eu-west-1 is the closest to the UAE. Account data, email metadata and logs stay in the United States whatever the region.",
    followUp:
      "The sending region of our verified domain is set in the Resend dashboard, not in this repository: confirm it is eu-west-1, or add the domain again in eu-west-1.",
    listed: true,
  },
  whatsapp: {
    location:
      "UAE with Cloud API local storage (AE); contact data and transit in Meta's data centres",
    sources: [
      "https://developers.facebook.com/docs/whatsapp/cloud-api/overview/local-storage",
      "https://developers.facebook.com/docs/whatsapp/cloud-api/reference/registration",
    ],
    readOn: "2026-11-27",
    regionChoice:
      "Local storage keeps message content at rest in one chosen country (data_localization_region): AU, ID, IN, JP, SG, KR, DE, CH, GB, BR, BH, ZA, AE, CA. AE (United Arab Emirates) is our own country. Contact book data is always held in Meta's data centres.",
    followUp:
      "Our WhatsApp number is not registered yet (WhatsApp is Coming): register it with data_localization_region AE.",
    listed: true,
  },
  google_calendar: {
    location: "Google's global data centres (no region choice for Calendar)",
    sources: [
      "https://cloud.google.com/terms/data-processing-addendum/",
      "https://www.google.com/about/datacenters/locations/",
    ],
    readOn: "2026-11-27",
    regionChoice: null,
    followUp: null,
    listed: true,
  },
  intercom: {
    location: "EU (Dublin, Ireland, AWS eu-west-1)",
    sources: ["https://www.intercom.com/legal/subprocessors"],
    readOn: "2026-11-27",
    regionChoice:
      "Workspace hosting in the US (default), the EU (Dublin, AWS eu-west-1) or Australia (Sydney, AWS ap-southeast-2). The EU is the closest to the UAE, and our setting support.intercom.region defaults to eu (services/platform/support/src/modules/support_chat/support_chat.settings.ts).",
    followUp: null,
    listed: false,
  },
};

/** What Ops shows next to a provider's location: its source, only while the row still says the read value. */
export interface LocationSourceWire {
  sources: string[];
  readOn: string;
  regionChoice: string | null;
  followUp: string | null;
}

export function locationSourceOf(
  key: string,
  processingLocation: string | null | undefined,
): LocationSourceWire | null {
  const fact = LOCATION_FROM_SOURCE[key];
  if (!fact?.listed || processingLocation?.trim() !== fact.location) return null;
  return {
    sources: [...fact.sources],
    readOn: fact.readOn,
    regionChoice: fact.regionChoice,
    followUp: fact.followUp,
  };
}
