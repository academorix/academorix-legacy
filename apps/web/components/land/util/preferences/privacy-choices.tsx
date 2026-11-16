"use client";

import { useConsent } from "@academorix/analytics/web";

import { useSiteCopy } from "@/components/site/site-copy";

/**
 * Footer link that reopens the consent preferences, so a visitor can change their mind at any
 * time (PDPL / GDPR: withdrawing is as easy as giving). A button — it opens a panel, it does not
 * navigate.
 */
export function PrivacyChoicesButton() {
  const { openSettings } = useConsent();
  const { settings } = useSiteCopy();
  return (
    <button
      className="-mx-1 inline-flex min-h-11 items-center self-start rounded-(--radius) px-1 text-sm text-muted underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:min-h-0"
      type="button"
      onClick={openSettings}
    >
      {settings.consent.manageLabel}
    </button>
  );
}
