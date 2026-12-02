"use client";

import { ConsentBanner } from "@academorix/analytics/web";
import type { ComponentProps } from "react";

import { legalLangAttrs } from "@/src/constants/marketing/content/legal-words.constant";

import { useSiteCopy } from "../util/site-copy";
import { LandConsentBanner } from "./consent-banner";

/**
 * What the landing mounts for consent: the 2026-11 banner when the dataset carries
 * `siteSettings.states`, the earlier card (same consent, same store) until it does.
 */
export function LandConsent({
  offerAdvertising,
  legacy,
}: {
  offerAdvertising: boolean;
  legacy: ComponentProps<typeof ConsentBanner>;
}) {
  const { locale, settings } = useSiteCopy();
  if (!settings.states) {
    // The earlier card's words are consent text: marked English where no native review is recorded.
    // The card is the analytics package's own (no hook for its words alone), so the mark sits on
    // the wrapper; the 2026-11 banner below marks only its words.
    const legal = legalLangAttrs(locale);
    if (!legal.lang) return <ConsentBanner {...legacy} />;
    return (
      <div className="contents" {...legal}>
        <ConsentBanner {...legacy} />
      </div>
    );
  }
  return <LandConsentBanner copy={settings.states.consent} offerAdvertising={offerAdvertising} />;
}
