import { useAcademyAiCredits } from "@academorix/api/react";

import { useI18n } from "@/components/i18n/i18n";

import { formatNumber } from "../format";
import { SettingsRow } from "./kit";

/*
 * Billing → AI credits: the spending caps the server holds (R1-73). The academy's own monthly cap
 * and the per-member cap, in whole credits as the server answers them, and the purchased credits
 * left. Owners / admins only: the endpoint refuses anyone else and the rows then draw nothing.
 * Overage prices and branch-level meters are not answered by the server yet (reported as owed).
 */
export function AiCapRows() {
  const { t } = useI18n();
  const q = useAcademyAiCredits();
  const c = q.data;
  if (!c) return null;
  return (
    <>
      <SettingsRow
        description={t("console.billing.usage.academyCapBody")}
        label={t("console.billing.usage.academyCap")}
        value={
          c.academyCap === null || c.academyCap <= 0
            ? t("console.billing.usage.noCap")
            : t("console.billing.usage.credits", { count: formatNumber(c.academyCap) })
        }
      />
      {c.memberCap !== null ? (
        <SettingsRow
          label={t("console.billing.usage.memberCap")}
          value={
            c.memberCap <= 0
              ? t("console.billing.usage.noCap")
              : t("console.billing.usage.credits", { count: formatNumber(c.memberCap) })
          }
        />
      ) : null}
    </>
  );
}
