"use client";

import { useConsent } from "@academorix/analytics/web";
import { Button } from "@heroui/react";

import { useSiteCopy } from "@/src/components/site/site-copy";

import { LegalSpan } from "../legal-lang";

/**
 * Footer link that reopens the consent preferences, so a visitor can change their mind at any
 * time (PDPL / GDPR: withdrawing is as easy as giving). A button — it opens a panel, it does not
 * navigate.
 */
export function PrivacyChoicesButton() {
  const { openSettings } = useConsent();
  const { settings } = useSiteCopy();
  return (
    <Button className="self-start" size="sm" variant="ghost" onPress={openSettings}>
      <LegalSpan>{settings.consent.manageLabel}</LegalSpan>
    </Button>
  );
}
