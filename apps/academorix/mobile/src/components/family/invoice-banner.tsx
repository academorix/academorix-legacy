import type { Invoice } from "@academorix/domain";
import { router } from "expo-router";
import { AlertTriangle, ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Pictogram } from "@/src/components/brand/pictogram";
import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";
import { DisplayNum, Eyebrow } from "@/src/components/ui/typography";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

import { formatTotals } from "./money";

/** "You have X due" — one invoice opens it, several open the Payments tab. Overdue is loud. */
export function InvoiceBanner({ invoices }: { invoices: readonly Invoice[] }) {
  const { t } = useI18n();
  if (invoices.length === 0) return null;
  const overdue = invoices.some((i) => i.status === "overdue");
  const first = invoices[0]!; // sorted by due date
  const total = formatTotals(invoices.map((i) => i.amountDue));
  const label = t("mobile.family.invoiceBanner.open", { count: invoices.length });
  const due = overdue
    ? t("mobile.family.invoiceBanner.overdue")
    : t("mobile.family.invoiceBanner.nextDue", { date: shortDate(first.dueOn) });
  return (
    <PressableScale
      testID="home.invoice"
      accessibilityRole="button"
      accessibilityLabel={t("mobile.family.invoiceBanner.a11y", { label, total, due })}
      onPress={() =>
        invoices.length === 1
          ? router.push({ pathname: "/invoices/[id]", params: { id: first.id } })
          : router.push("/family/payments")
      }
      className={`flex-row items-center gap-3 rounded-lg border p-4 ${overdue ? "border-danger bg-danger-soft" : "border-border bg-surface"}`}
    >
      <View
        className={`size-11 items-center justify-center rounded-md ${overdue ? "bg-danger" : "bg-surface-secondary"}`}
      >
        {overdue ? (
          <Icon as={AlertTriangle} size={20} color="background" />
        ) : (
          <Pictogram name="invoice" size={24} color="foreground" />
        )}
      </View>
      <View className="flex-1 gap-0.5">
        <Eyebrow>{label}</Eyebrow>
        <DisplayNum className="text-3xl leading-8">{total}</DisplayNum>
        <Text
          className={`font-body-medium text-sm ${overdue ? "text-danger-soft-foreground" : "text-muted"}`}
        >
          {due}
        </Text>
      </View>
      <Icon as={ChevronRight} mirror size={20} color="muted" />
    </PressableScale>
  );
}
