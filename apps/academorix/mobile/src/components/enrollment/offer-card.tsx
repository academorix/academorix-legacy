import type { OfferView } from "@academorix/api";
import { formatMoney } from "@academorix/domain";
import { router } from "expo-router";
import { Text, View } from "react-native";

import type { StatusSpec } from "@/src/components/status/status";
import { Pill } from "@/src/components/ui/pill";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { DataNum } from "@/src/components/ui/typography";
import { useOfferInvoice } from "@/src/components/enrollment/use-offer-invoice";
import { offerInvoiceKey } from "@/src/components/enrollment/offer-pay-model";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { programmeOf } from "@/src/functions/programme.function";

const STATE: Record<OfferView["state"], StatusSpec> = {
  sent: { labelKey: "mobile.enrollment.offer.state.sent", tone: "warning" },
  accepted: { labelKey: "mobile.enrollment.offer.state.accepted", tone: "success" },
  declined: { labelKey: "mobile.labels.state.declined", tone: "neutral" },
  expired: { labelKey: "mobile.labels.state.expired", tone: "danger" },
  withdrawn: { labelKey: "mobile.enrollment.offer.state.withdrawn", tone: "neutral" },
};

/**
 * A place offer: the team's programme stripe, the child, the deadline countdown (icon + word on the
 * last day) and, once accepted, the first invoice to pay. Tapping an open offer opens the answer
 * sheet; an accepted one with an unpaid invoice opens the invoice. Amounts are shown through
 * `formatMoney` and never animate.
 */
export function OfferCard({ offer: o }: { offer: OfferView }) {
  const { t } = useI18n();
  const s = STATE[o.state];
  const open = o.state === "sent" && o.can.respond;
  // The amount and the paid state are the live invoice's; the offer's own amount is a snapshot.
  const invoice = useOfferInvoice(o.payLink);
  const pay = o.payLink && invoice?.payable ? o.payLink : null;
  const onPress = open
    ? () => router.push(`/enrollment/offer/${o.id}`)
    : pay
      ? () => router.push(`/pay/${pay.invoiceId}`)
      : undefined;
  return (
    <View className="gap-2" testID={`offer.card.${o.id}`}>
      <StripeRow
        testID={`offer.row.${o.id}`}
        programme={programmeOf(o.sportKey)}
        title={memberText(o.childName)}
        subtitle={memberText(t("mobile.enrollment.offer.place", { team: o.teamName }))}
        trailing={<Pill label={t(s.labelKey)} tone={s.tone} />}
        {...(onPress ? { onPress } : {})}
        accessibilityLabel={
          open
            ? t("mobile.enrollment.offer.answerA11y", { name: o.childName })
            : pay
              ? t("mobile.enrollment.offer.payA11y", { name: o.childName })
              : `${o.childName}, ${t("mobile.enrollment.offer.place", { team: o.teamName })}, ${t(s.labelKey)}`
        }
      />
      {o.state === "sent" && o.countdown ? (
        <View className="flex-row items-baseline gap-1.5 px-1">
          <DataNum className="text-lg">{o.countdown.label}</DataNum>
          <Text className="font-body text-sm text-muted">
            {o.countdown.urgent
              ? t("mobile.enrollment.offer.leftUrgent")
              : t("mobile.enrollment.offer.left")}
          </Text>
        </View>
      ) : null}
      {o.payLink && invoice ? (
        <Text
          className="px-1 font-body text-sm text-foreground"
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
        >
          {t(offerInvoiceKey(invoice), {
            number: invoice.number,
            amount: invoice.amount ? formatMoney(invoice.amount) : "",
          })}
        </Text>
      ) : o.plan && o.state === "sent" ? (
        <Text className="px-1 font-body text-sm text-muted">
          {t("mobile.enrollment.offer.planPrice", {
            plan: o.plan.name,
            price: formatMoney(o.plan.price),
          })}
        </Text>
      ) : null}
    </View>
  );
}
