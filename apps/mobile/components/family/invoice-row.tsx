import type { Invoice } from "@academorix/domain";
import { formatMoney } from "@academorix/domain";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight, Receipt } from "lucide-react-native";
import { Text, View } from "react-native";

import { INVOICE } from "@/components/status";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { shortDate } from "@/lib/format";

import { isPayable } from "./money";
import { useI18n } from "@/lib/i18n";

/** One invoice (always per child — the family view groups, never merges). */
export function InvoiceRow({ invoice, childName }: { invoice: Invoice; childName?: string }) {
  const { t } = useI18n();
  const s = INVOICE[invoice.status];
  const open = isPayable(invoice);
  const amount = formatMoney(open ? invoice.amountDue : invoice.total);
  const overdue = invoice.status === "overdue";
  return (
    <PressableFeedback
      testID={`payments.invoice.${invoice.id}`}
      accessibilityRole="button"
      accessibilityLabel={t(
        childName ? "mobile.family.invoice.a11yFor" : "mobile.family.invoice.a11y",
        { number: invoice.number, child: childName ?? "", amount, status: t(s.labelKey) },
      )}
      onPress={() => router.push({ pathname: "/invoices/[id]", params: { id: invoice.id } })}
      className="flex-row items-center gap-3 px-4 py-3"
    >
      <View
        className={`size-10 items-center justify-center rounded-lg ${overdue ? "bg-danger-soft" : "bg-surface-secondary"}`}
      >
        <Icon as={Receipt} size={18} color={overdue ? "danger" : "muted"} />
      </View>
      <View className="flex-1 gap-0.5">
        <Text numberOfLines={1} className="font-body-semibold text-base text-foreground">
          {childName ? `${childName} · ` : ""}
          {invoice.number}
        </Text>
        <Text className={`font-body text-xs ${overdue ? "text-danger" : "text-muted"}`}>
          {open
            ? t("mobile.family.invoice.due", { date: shortDate(invoice.dueOn) })
            : t("mobile.family.invoice.issued", { date: shortDate(invoice.issuedOn) })}
        </Text>
      </View>
      <View className="items-end gap-1">
        <Text className="font-heading-semibold text-base text-foreground">{amount}</Text>
        <Pill label={t(s.labelKey)} tone={s.tone} />
      </View>
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </PressableFeedback>
  );
}
