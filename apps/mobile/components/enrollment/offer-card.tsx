import type { OfferView } from "@academorix/api";
import { formatMoney } from "@academorix/domain";
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";

import { Pill, type Tone } from "@/components/ui/pill";
import { Card } from "@/components/ui/section";
import { DataNum, Heading } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey, T } from "@/lib/message";

const STATE: Record<OfferView["state"], { labelKey: AcademorixMessageKey; tone: Tone }> = {
  sent: { labelKey: "mobile.enrollment.offer.state.sent", tone: "warning" },
  accepted: { labelKey: "mobile.enrollment.offer.state.accepted", tone: "success" },
  declined: { labelKey: "mobile.labels.state.declined", tone: "neutral" },
  expired: { labelKey: "mobile.labels.state.expired", tone: "danger" },
  withdrawn: { labelKey: "mobile.enrollment.offer.state.withdrawn", tone: "neutral" },
};

/** "2d 5h" / "5h 12m" / "12m" left on an offer, in the app's language (the domain's label is English). */
export function countdownLabel(t: T, c: NonNullable<OfferView["countdown"]>): string {
  if (c.expired) return t("mobile.enrollment.offer.expired");
  const mins = Math.floor(c.msLeft / 60_000);
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (d > 0) return t("mobile.labels.countdown.dh", { d, h });
  if (h > 0) return t("mobile.labels.countdown.hm", { h, m });
  return t("mobile.labels.countdown.m", { m: Math.max(1, m) });
}

/**
 * A place offer: the team, the deadline countdown (icon + word on the last day) and, once
 * accepted, the first invoice to pay. Tapping an open offer opens the answer sheet.
 */
export function OfferCard({ offer: o }: { offer: OfferView }) {
  const { t } = useI18n();
  const s = STATE[o.state];
  const open = o.state === "sent" && o.can.respond;
  const body = (
    <Card className="gap-2">
      <View className="flex-row items-start justify-between gap-3">
        <View className="flex-1 gap-0.5">
          <Heading className="text-base">{o.childName}</Heading>
          <Text className="font-body text-sm text-muted">
            {t("mobile.enrollment.offer.place", { team: o.teamName })}
          </Text>
        </View>
        <Pill label={t(s.labelKey)} tone={s.tone} />
      </View>
      {o.state === "sent" && o.countdown ? (
        <View className="flex-row items-baseline gap-1.5">
          <DataNum className="text-lg">{countdownLabel(t, o.countdown)}</DataNum>
          <Text className="font-body text-sm text-muted">
            {o.countdown.urgent
              ? t("mobile.enrollment.offer.leftUrgent")
              : t("mobile.enrollment.offer.left")}
          </Text>
        </View>
      ) : null}
      {o.payLink ? (
        <Text className="font-body text-sm text-foreground">
          {t(
            o.payLink.status === "paid"
              ? "mobile.enrollment.offer.invoicePaid"
              : "mobile.enrollment.offer.invoice",
            { number: o.payLink.number, amount: formatMoney(o.payLink.amountDue) },
          )}
        </Text>
      ) : o.plan && o.state === "sent" ? (
        <Text className="font-body text-sm text-muted">
          {t("mobile.enrollment.offer.planPrice", {
            plan: o.plan.name,
            price: formatMoney(o.plan.price),
          })}
        </Text>
      ) : null}
    </Card>
  );
  if (!open && !(o.payLink && o.payLink.status !== "paid")) return body;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        open
          ? t("mobile.enrollment.offer.answerA11y", { name: o.childName })
          : t("mobile.enrollment.offer.payA11y", { name: o.childName })
      }
      onPress={() =>
        router.push(open ? `/enrollment/offer/${o.id}` : `/pay/${o.payLink!.invoiceId}`)
      }
    >
      {body}
    </Pressable>
  );
}
