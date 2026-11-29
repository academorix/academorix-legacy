"use client";

import { ConsentBanner } from "@academorix/analytics/web";
import type { ComponentProps } from "react";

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
  const { settings } = useSiteCopy();
  if (!settings.states) return <ConsentBanner {...legacy} />;
  return <LandConsentBanner copy={settings.states.consent} offerAdvertising={offerAdvertising} />;
}
