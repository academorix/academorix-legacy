import type { Invoice } from "@academorix/domain";
import { formatMoney } from "@academorix/domain";
import { router } from "expo-router";
import { ChevronRight, Receipt } from "lucide-react-native";
import { Text, View } from "react-native";

import { INVOICE } from "@/src/components/status/status";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { programmeOf, type Programme } from "@/src/functions/programme.function";

import { isPayable } from "./money";

/**
 * One invoice (always per child: the family view groups, never merges). The row belongs to a
 * child, so it carries the child's programme stripe (`sportKey`: their first team's sport; none =
 * the accent). The amount is plain integer money through `formatMoney`, never animated.
 */
export function InvoiceRow({
  invoice,
  childName,
  sportKey,
}: {
  invoice: Invoice;
  childName?: string;
  sportKey?: string | null | undefined;
}) {
  const { t } = useI18n();
  const s = INVOICE[invoice.status];
  const open = isPayable(invoice);
  const amount = formatMoney(open ? invoice.amountDue : invoice.total);
  const overdue = invoice.status === "overdue";
  const when = open
    ? t("mobile.payments.row.due", { date: shortDate(invoice.dueOn) })
    : t("mobile.payments.row.issued", { date: shortDate(invoice.issuedOn) });
  const programme: Programme | undefined = sportKey ? programmeOf(sportKey) : undefined;
  return (
    <StripeRow
      testID={`payments.invoice.${invoice.id}`}
      programme={programme}
      title={childName ? `${childName} · ${invoice.number}` : invoice.number}
      subtitle={when}
      accessibilityLabel={
        childName
          ? t("mobile.payments.row.a11yChild", {
              number: invoice.number,
              child: childName,
              amount,
              status: t(s.labelKey),
              when,
            })
          : t("mobile.payments.row.a11y", {
              number: invoice.number,
              amount,
              status: t(s.labelKey),
              when,
            })
      }
      onPress={() => router.push({ pathname: "/invoices/[id]", params: { id: invoice.id } })}
      leading={
        <View
          className={`size-10 items-center justify-center rounded-lg ${overdue ? "bg-danger-soft" : "bg-surface-secondary"}`}
        >
          <Icon as={Receipt} size={18} color={overdue ? "danger" : "muted"} />
        </View>
      }
      trailing={
        <View className="flex-row items-center gap-2">
          <View className="items-end gap-1">
            <Text
              className="font-heading-semibold text-base text-foreground"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {amount}
            </Text>
            <Pill label={t(s.labelKey)} tone={s.tone} />
          </View>
          <Icon as={ChevronRight} mirror size={18} color="muted" />
        </View>
      }
    />
  );
}
