import { useVerifiedBadge } from "@academorix/api/react";
import { ShieldCheck } from "@gravity-ui/icons";

import { useT } from "@/components/i18n/i18n";

import { ToneChip } from "../tone-chip";

/** "Identity verified" on a guardian / staff profile (16.6). Nothing while unknown or unverified. */
export function VerifiedChip({ userId }: { userId: string }) {
  const t = useT();
  const q = useVerifiedBadge(userId);
  return q.data ? (
    <ToneChip icon={ShieldCheck} label={t("console.people360.identityVerified")} tone="success" />
  ) : null;
}
