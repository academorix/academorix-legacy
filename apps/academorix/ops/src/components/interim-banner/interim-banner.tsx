/**
 * The interim hosting banner over every Ops page (ACA-3137): shown while `residency.interimEu` is on
 * (`interimBanner`, ../../functions/interim-banner.function.ts). The words are the registry's notice;
 * a warning Alert with its icon, so the colour is never the only signal.
 */
import { useOperatorFlags } from "@academorix/api/react";
import { Alert } from "@heroui/react";

import { interimBanner } from "@/functions/interim-banner.function";

export function InterimBanner() {
  const entry = interimBanner(useOperatorFlags().data?.flags);
  if (!entry) return null;
  return (
    <Alert className="mb-5" role="alert" status="warning">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{entry.notice}</Alert.Title>
      </Alert.Content>
    </Alert>
  );
}
