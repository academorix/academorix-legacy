import type { Invoice } from "@academorix/domain";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { AlertTriangle, ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Pictogram } from "@/components/brand/pictogram";
import { Icon } from "@/components/ui/icon";
import { DisplayNum, Eyebrow } from "@/components/ui/typography";
import { shortDate } from "@/lib/format";

import { formatTotals } from "./money";

/** "You have X due" — one invoice opens it, several open the Payments tab. Overdue is loud. */
export function InvoiceBanner({ invoices }: { invoices: readonly Invoice[] }) {
  if (invoices.length === 0) return null;
  const overdue = invoices.some((i) => i.status === "overdue");
  const first = invoices[0]!; // sorted by due date
  const total = formatTotals(invoices.map((i) => i.amountDue));
  const label = invoices.length === 1 ? "1 invoice open" : `${invoices.length} invoices open`;
  const due = overdue ? "Overdue — please pay now" : `Next due ${shortDate(first.dueOn)}`;
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${total} due. ${due}`}
      onPress={() =>
        invoices.length === 1
          ? router.push({ pathname: "/invoices/[id]", params: { id: first.id } })
          : router.push("/family/payments")
      }
      className={`flex-row items-center gap-3 rounded-md border p-4 ${overdue ? "border-danger bg-danger-soft" : "border-border bg-surface"}`}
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
    </PressableFeedback>
  );
}
