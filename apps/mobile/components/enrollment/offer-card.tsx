import type { OfferView } from "@academorix/api";
import { formatMoney } from "@academorix/domain";
import { router } from "expo-router";
import { Text, View } from "react-native";

import type { StatusSpec } from "@/components/status";
import { Pill } from "@/components/ui/pill";
import { StripeRow } from "@/components/ui/stripe-row";
import { DataNum } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";
import { memberText } from "@/lib/member-text";
import { programmeOf } from "@/lib/programme";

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
  const pay = o.payLink && o.payLink.status !== "paid" ? o.payLink : null;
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
      {o.payLink ? (
        <Text className="px-1 font-body text-sm text-foreground">
          {t(
            o.payLink.status === "paid"
              ? "mobile.enrollment.offer.invoicePaid"
              : "mobile.enrollment.offer.invoice",
            { number: o.payLink.number, amount: formatMoney(o.payLink.amountDue) },
          )}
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
