import { formatMoney } from "@academorix/domain";
import { Button } from "heroui-native";
import { Text, View } from "react-native";

import { KeyValue } from "@/src/components/commerce/rows";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { BigNum, Eyebrow } from "@/src/components/ui/typography";
import type { DeskReceiptData } from "@/src/functions/desk-receipt.function";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

export type { DeskReceiptData };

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
  // The amount is the server's recorded figure; with none there is no amount line, only "confirming".
  const amount = data.amount ? formatMoney(data.amount) : null;
  return (
    <View
      testID="desk.receipt"
      className="gap-5 rounded-lg border border-border bg-surface p-5"
      accessibilityLiveRegion="polite"
    >
      <View
        accessible
        accessibilityRole="summary"
        accessibilityLabel={
          amount
            ? t("mobile.desk.receipt.a11y", { amount, number: data.invoiceNumber })
            : t("mobile.desk.receipt.a11yConfirming", { number: data.invoiceNumber })
        }
        className="items-center gap-3"
      >
        <SuccessTick
          size={72}
          label={t("mobile.desk.payment.recorded")}
          testID="desk.receipt.tick"
        />
        <Eyebrow>{t("mobile.desk.payment.recorded")}</Eyebrow>
        {amount ? (
          <BigNum testID="desk.receipt.amount" className="text-5xl leading-[56px]">
            {amount}
          </BigNum>
        ) : (
          <Text testID="desk.receipt.confirming" className="font-body-semibold text-lg text-muted">
            {t("mobile.desk.receipt.confirming")}
          </Text>
        )}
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
