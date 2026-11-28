import type { AcademyUsageLedger, AcademyUsageMeterKey } from "@academorix/api";
import { useAcademyUsageLedger } from "@academorix/api/react";
import { formatMoney, money } from "@academorix/domain";

import { useI18n } from "@/lib/i18n";

import { formatNumber } from "../format";
import { SettingsCard, SettingsRow, SettingsRows } from "./kit";

/*
 * Billing and usage → usage this month (R1-73, ACA-840): the metered side of the plan from the one
 * usage ledger view (`GET /tenancy/billing/usage`). Each metered allowance (managed SMS and
 * WhatsApp sends today): what the plan includes, what was used, what is past it and the usage
 * price, then the month's estimate. Every figure is the server's (integer minor units in the
 * academy's currency, shown with `formatMoney`), never worked out here. Only for billing managers
 * on an active self-serve plan: otherwise the server answers no ledger and nothing draws.
 */
const METER_LABEL = {
  sms: "console.billing.ledger.meter.sms",
  whatsapp: "console.billing.ledger.meter.whatsapp",
} as const satisfies Record<AcademyUsageMeterKey, string>;

export function UsageLedgerCard({ enabled }: { enabled: boolean }) {
  const { t } = useI18n();
  const q = useAcademyUsageLedger(enabled);
  const ledger = q.data?.ledger;
  if (!enabled || !ledger) return null;
  return (
    <SettingsCard
      flush
      helper={t("console.billing.ledger.helper")}
      title={t("console.billing.ledger.title")}
    >
      <UsageLedgerRows ledger={ledger} />
    </SettingsCard>
  );
}

function UsageLedgerRows({ ledger }: { ledger: AcademyUsageLedger }) {
  const { t, locale } = useI18n();
  const price = (minor: number) => formatMoney(money(minor, ledger.currency), locale);
  const billed = ledger.lines.some((l) => l.amountMinor > 0);
  return (
    <SettingsRows>
      {ledger.lines.map((l) => {
        const parts = [
          l.over > 0
            ? t("console.billing.ledger.over", {
                count: formatNumber(l.over),
                price: price(l.perUnitMinor),
              })
            : t("console.billing.ledger.inside", { price: price(l.perUnitMinor) }),
          l.notCounted
            ? t("console.billing.ledger.notCounted", { count: formatNumber(l.notCounted) })
            : null,
        ].filter((x): x is string => x !== null);
        return (
          <SettingsRow
            key={l.key}
            description={parts.join(" ")}
            label={t(METER_LABEL[l.key])}
            value={
              l.used === null
                ? t("console.billing.ledger.notRead")
                : t("console.billing.ledger.used", {
                    used: formatNumber(l.used),
                    included: formatNumber(l.included),
                  })
            }
          />
        );
      })}
      <SettingsRow
        description={
          billed ? t("console.billing.ledger.estimateBody") : t("console.billing.ledger.noneBody")
        }
        label={t("console.billing.ledger.estimate")}
        value={billed ? price(ledger.totalMinor) : t("console.billing.ledger.none")}
      />
    </SettingsRows>
  );
}
