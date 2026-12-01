import type { AcademyPlanOverage, AcademyPlanOverageLineKey } from "@academorix/api";
import { formatMoney, money } from "@academorix/domain";

import { useI18n } from "@/components/i18n/i18n";

import { formatNumber } from "../format";
import { SettingsRow, SettingsRows } from "./kit";

/*
 * Billing and usage → above the plan (R1-73, ACA-840): what the academy's plan bills above its
 * allowance this month, from today's counts — the server's figures (`GET /tenancy/plan` →
 * `overage`, integer minor units in the academy's currency), never worked out here. The athlete
 * price (free up to the tolerance, then per extra athlete), one row per line billed (extra
 * athletes, branches, staff logins, the best-price adjustment) and the month's estimate. The
 * server sends it only to billing managers on an active self-serve plan; otherwise nothing draws.
 */
const LINE_LABEL = {
  athletes: "console.billing.overage.line.athletes",
  extra_branch: "console.billing.overage.line.extra_branch",
  extra_staff_login: "console.billing.overage.line.extra_staff_login",
  best_price_adjustment: "console.billing.overage.line.best_price_adjustment",
} as const satisfies Record<AcademyPlanOverageLineKey, string>;

export function OverageRows({ overage }: { overage: AcademyPlanOverage }) {
  const { t, locale } = useI18n();
  const price = (minor: number) => formatMoney(money(minor, overage.currency), locale);
  const a = overage.athletes;
  return (
    <SettingsRows>
      <SettingsRow
        description={t("console.billing.overage.athletePriceBody", {
          free: formatNumber(a.free),
          included: formatNumber(a.included),
        })}
        label={t("console.billing.overage.athletePrice")}
        value={t("console.billing.overage.perAthlete", { price: price(a.perExtraMinor) })}
      />
      {overage.lines.map((l) => (
        <SettingsRow
          key={l.key}
          description={
            l.key === "best_price_adjustment"
              ? t("console.billing.overage.adjustmentBody")
              : t("console.billing.overage.units", { count: formatNumber(l.units) })
          }
          label={t(LINE_LABEL[l.key])}
          value={price(l.amountMinor)}
        />
      ))}
      <SettingsRow
        description={
          overage.lines.length === 0
            ? t("console.billing.overage.noneBody")
            : t("console.billing.overage.estimateBody")
        }
        label={t("console.billing.overage.estimate")}
        value={
          overage.lines.length === 0 ? t("console.billing.overage.none") : price(overage.totalMinor)
        }
      />
    </SettingsRows>
  );
}
