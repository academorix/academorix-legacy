import { useMembershipRecommendation } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { Text, View } from "react-native";

import { useI18n } from "@/src/components/i18n/i18n";

/*
 * Spec 058 E.44 — under the payer's membership card: a cheaper plan or session pack for how the
 * child actually attends. Nothing renders while the academy has recommendations off, while
 * loading, on error, or when nothing saves enough. The reasons are value-only codes from the
 * server, worded here.
 */
export function PlanSuggestion({ membershipId }: { membershipId: string }) {
  const { t } = useI18n();
  const q = useMembershipRecommendation(membershipId);
  const rec = q.data?.enabled ? q.data.recommendation : null;
  if (!rec) return null;
  const money = (amountMinor: number) => formatMoney({ amountMinor, currency: rec.currency });
  const attendance = rec.reasons.find((r) => r.code === "typical_attendance");
  const cost = rec.reasons.find((r) => r.code === "monthly_cost");
  const saving = rec.reasons.find((r) => r.code === "saving");
  return (
    <View
      accessible
      accessibilityLabel={t("mobile.family.planSuggestion.title")}
      className="gap-1 rounded-lg border border-border bg-surface p-3"
    >
      <Text className="font-body-semibold text-xs uppercase text-muted">
        {t("mobile.family.planSuggestion.title")}
      </Text>
      <Text className="font-body-semibold text-sm text-foreground">
        {t("mobile.family.planSuggestion.offer", {
          offer: rec.offerName,
          price: money(rec.monthlyMinor),
        })}
      </Text>
      {saving?.code === "saving" ? (
        <Text className="font-body-medium text-sm text-success">
          {t("mobile.family.planSuggestion.saving", {
            amount: money(saving.savingMinor),
            pct: Math.round(saving.savingBps / 100),
          })}
        </Text>
      ) : null}
      {attendance?.code === "typical_attendance" && cost?.code === "monthly_cost" ? (
        <Text className="font-body text-xs text-muted">
          {t("mobile.family.planSuggestion.attendance", { count: attendance.sessionsPerMonth })} ·{" "}
          {t("mobile.family.planSuggestion.basis", {
            months: attendance.months,
            current: money(cost.currentMinor),
          })}
        </Text>
      ) : null}
      <Text className="font-body text-xs text-muted">{t("mobile.family.planSuggestion.note")}</Text>
    </View>
  );
}
