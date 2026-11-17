import { formatMoney, type DeskPaymentMethod, type Money } from "@academorix/domain";
import { Button } from "heroui-native";
import { Text, View } from "react-native";

import { KeyValue } from "@/components/commerce/rows";
import { SuccessTick } from "@/components/ui/success-tick";
import { BigNum, Eyebrow } from "@/components/ui/typography";
import { shortDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

/** What the desk recorded: the server's own figures, never recomputed here. */
export interface DeskReceiptData {
  /** The order the payment was recorded against (`order.number`). */
  orderNumber: string;
  /** The invoice number the desk paid. */
  invoiceNumber: string;
  /** What the server says was settled at the desk, in integer minor units. */
  amount: Money;
  method: DeskPaymentMethod;
  /** The receipt number or terminal reference the cashier typed. */
  reference: string;
  /** The day the server marked the order paid (an ISO date), when it says. */
  paidOn: string | null;
}

/**
 * The desk receipt (board MobileStaffDesk frame 9), shown in place of the invoice once a payment
 * is recorded: the success tick draws once, the amount sits in the display figure (it never
 * counts: money does not animate), then the facts the cashier needs to read back to the payer.
 * The one accent action is Done. The Pay by Academorix lockup is the screen's, not this card's, so
 * it shows once.
 */
export function DeskReceipt({
  data,
  onDone,
  onBack,
}: {
  data: DeskReceiptData;
  /** Close the sheet. */
  onDone: () => void;
  /** Back to the payer's other invoices. */
  onBack: () => void;
}) {
  const { t } = useI18n();
  const amount = formatMoney(data.amount);
  return (
    <View
      testID="desk.receipt"
      className="gap-5 rounded-lg border border-border bg-surface p-5"
      accessibilityLiveRegion="polite"
    >
      <View
        accessible
        accessibilityRole="summary"
        accessibilityLabel={t("mobile.desk.receipt.a11y", {
          amount,
          number: data.invoiceNumber,
        })}
        className="items-center gap-3"
      >
        <SuccessTick
          size={72}
          label={t("mobile.desk.payment.recorded")}
          testID="desk.receipt.tick"
        />
        <Eyebrow>{t("mobile.desk.payment.recorded")}</Eyebrow>
        <BigNum testID="desk.receipt.amount" className="text-5xl leading-[56px]">
          {amount}
        </BigNum>
      </View>
      <View className="gap-2.5 border-t border-border pt-4">
        <KeyValue label={t("mobile.desk.receipt.invoice")} value={data.invoiceNumber} />
        <KeyValue label={t("mobile.desk.receipt.order")} value={data.orderNumber} />
        <KeyValue
          label={t("mobile.desk.receipt.method")}
          value={t(
            data.method === "cash"
              ? "mobile.desk.payment.method.cash"
              : "mobile.desk.payment.method.card",
          )}
        />
        <KeyValue label={t("mobile.desk.receipt.reference")} value={data.reference} />
        {data.paidOn ? (
          <KeyValue label={t("mobile.desk.receipt.paidOn")} value={shortDate(data.paidOn)} />
        ) : null}
      </View>
      <Text className="font-body text-sm text-muted">{t("mobile.desk.receipt.note")}</Text>
      <View className="gap-2">
        <Button
          size="lg"
          accessibilityLabel={t("mobile.desk.receipt.done")}
          testID="desk.receipt.done"
          onPress={onDone}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.desk.receipt.done")}
          </Button.Label>
        </Button>
        <Button
          variant="secondary"
          accessibilityLabel={t("mobile.desk.receipt.backToPayer")}
          testID="desk.receipt.back"
          onPress={onBack}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.desk.receipt.backToPayer")}
          </Button.Label>
        </Button>
      </View>
    </View>
  );
}
