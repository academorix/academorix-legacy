import type { ExpenseView } from "@academorix/api";
import { formatMoney } from "@academorix/domain";
import { Text, View } from "react-native";

import { Pill } from "@/src/components/ui/pill";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * What an expense says about itself, inside the sheet's card: who is paid, where and when, its
 * reference, and the VAT split with the server's reason for the reclaim. Amounts are the server's
 * integer minor units through `formatMoney` and never animate. The over-limit pill is the
 * server's `overThreshold` (approving it asks to confirm the amount).
 */
export function InboxExpenseFacts({ expense: e }: { expense: ExpenseView }) {
  const { t } = useI18n();
  return (
    <View className="gap-3 border-t border-border pt-3" testID="staffExpense.facts">
      <Text className="font-body text-sm text-muted">
        {t("mobile.staff.needsAction.expenseMeta", {
          branch: e.branch.name,
          date: shortDate(e.incurredOn),
        })}
      </Text>
      {e.overThreshold ? (
        <View className="flex-row">
          <Pill tone="warning" label={t("mobile.staff.expense.overThreshold")} />
        </View>
      ) : null}
      <Fact label={t("mobile.staff.expense.payee")} value={e.payee.name} />
      <Fact label={t("mobile.staff.expense.reference")} value={e.number} />
      <Fact label={t("mobile.staff.expense.net")} value={formatMoney(e.net)} />
      <Fact
        label={t("mobile.staff.expense.vat", { rate: String(e.vatRateBps / 100) })}
        value={formatMoney(e.vat)}
      />
      <Fact
        label={t(
          e.vatReclaimable ? "mobile.staff.expense.reclaimYes" : "mobile.staff.expense.reclaimNo",
        )}
        value={e.vatReclaimReason}
      />
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} className="gap-0.5">
      <Text className="font-body text-xs uppercase text-muted">{label}</Text>
      <Text className="font-body-semibold text-base text-foreground">{value}</Text>
    </View>
  );
}
