import type { OfferView } from "@academorix/api";
import { formatMoney } from "@academorix/domain";
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";

import { Pill, type Tone } from "@/components/ui/pill";
import { Card } from "@/components/ui/section";
import { DataNum, Heading } from "@/components/ui/typography";

const STATE: Record<OfferView["state"], { label: string; tone: Tone }> = {
  sent: { label: "Waiting for your answer", tone: "warning" },
  accepted: { label: "Accepted", tone: "success" },
  declined: { label: "Declined", tone: "neutral" },
  expired: { label: "Expired", tone: "danger" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
};

/**
 * A place offer: the team, the deadline countdown (icon + word on the last day) and, once
 * accepted, the first invoice to pay. Tapping an open offer opens the answer sheet.
 */
export function OfferCard({ offer: o }: { offer: OfferView }) {
  const s = STATE[o.state];
  const open = o.state === "sent" && o.can.respond;
  const body = (
    <Card className="gap-2">
      <View className="flex-row items-start justify-between gap-3">
        <View className="flex-1 gap-0.5">
          <Heading className="text-base">{o.childName}</Heading>
          <Text className="font-body text-sm text-muted">A place on {o.teamName}</Text>
        </View>
        <Pill label={s.label} tone={s.tone} />
      </View>
      {o.state === "sent" && o.countdown ? (
        <View className="flex-row items-baseline gap-1.5">
          <DataNum className="text-lg">{o.countdown.label}</DataNum>
          <Text className="font-body text-sm text-muted">
            left to answer{o.countdown.urgent ? " — last day" : ""}
          </Text>
        </View>
      ) : null}
      {o.payLink ? (
        <Text className="font-body text-sm text-foreground">
          First invoice {o.payLink.number} · {formatMoney(o.payLink.amountDue)}
          {o.payLink.status === "paid" ? " · paid" : ""}
        </Text>
      ) : o.plan && o.state === "sent" ? (
        <Text className="font-body text-sm text-muted">
          {o.plan.name} · {formatMoney(o.plan.price)} + VAT
        </Text>
      ) : null}
    </Card>
  );
  if (!open && !(o.payLink && o.payLink.status !== "paid")) return body;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        open ? `Answer the offer for ${o.childName}` : `Pay the first invoice for ${o.childName}`
      }
      onPress={() =>
        router.push(open ? `/enrollment/offer/${o.id}` : `/pay/${o.payLink!.invoiceId}`)
      }
    >
      {body}
    </Pressable>
  );
}
