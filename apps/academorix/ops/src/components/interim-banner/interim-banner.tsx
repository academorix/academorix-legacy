/**
 * The interim hosting banner over every Ops page (ACA-3137): shown while `residency.interimEu` is on
 * (`interimBanner`, ../../functions/interim-banner.function.ts), naming the region the backend runs in
 * (the server's `interimRegion`). The words are the `residency` locale namespace's in the operator's
 * language (English and Arabic written; any other language falls back to English). A warning Alert
 * with its icon, so the colour is never the only signal.
 */
import { useOperatorFlags } from "@academorix/api/react";
import type { ResidencyWords } from "@academorix/domain";
import ar from "@academorix/domain/locales/ar/residency.json";
import en from "@academorix/domain/locales/en/residency.json";
import { Alert } from "@heroui/react";

import { useI18n } from "@/components/i18n/i18n";
import { interimBanner, interimBannerText } from "@/functions/interim-banner.function";

const WORDS: Readonly<Record<string, ResidencyWords>> = { en, ar };

export function InterimBanner() {
  const { locale } = useI18n();
  const data = useOperatorFlags().data;
  const state = interimBanner(data?.flags, data?.interimRegion);
  if (!state) return null;
  return (
    <Alert className="mb-5" role="alert" status="warning">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{interimBannerText(state, WORDS[locale], en)}</Alert.Title>
      </Alert.Content>
    </Alert>
  );
}
