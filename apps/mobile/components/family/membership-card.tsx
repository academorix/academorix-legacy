import type { ChildSummary } from "@academorix/api";
import { formatMoney } from "@academorix/domain";
import { Text, View } from "react-native";

import { MEMBERSHIP } from "@/components/status";
import { Avatar } from "@/components/ui/avatar";
import { Pill } from "@/components/ui/pill";
import { Card } from "@/components/ui/section";
import { shortDate } from "@/lib/format";

import { MembershipActions } from "./membership-actions";
import { PayerNote } from "./payer-note";
import { DisplayNum } from "@/components/ui/typography";

const CADENCE = { monthly: "month", termly: "term", annual: "year" } as const;

/** One child's membership (D4: one per child). Payer gets "Manage"; other guardians read only (D5). */
export function MembershipCard({ child }: { child: ChildSummary }) {
  const { athlete, membership: m, isPayer } = child;
  return (
    <Card className="gap-3">
      <View className="flex-row items-center gap-3">
        <Avatar
          firstName={athlete.firstName}
          lastName={athlete.lastName}
          photoUrl={athlete.photoUrl}
          seed={athlete.id}
          size="sm"
        />
        <View className="flex-1">
          <Text className="font-body-semibold text-base text-foreground">
            {athlete.firstName} {athlete.lastName}
          </Text>
          <Text numberOfLines={1} className="font-body text-xs text-muted">
            {m ? m.plan.name : "No membership"}
          </Text>
        </View>
        {m ? (
          <Pill label={MEMBERSHIP[m.status].label} tone={MEMBERSHIP[m.status].tone} />
        ) : null}
      </View>

      {m ? (
        <>
          <View className="flex-row items-baseline gap-1">
            <DisplayNum className="text-3xl">{formatMoney(m.plan.price)}</DisplayNum>
            <Text className="font-body text-sm text-muted">/ {CADENCE[m.plan.cadence]}</Text>
            {m.siblingDiscountBps > 0 ? (
              <Pill
                className="ml-2 self-center"
                tone="success"
                label={`Sibling −${m.siblingDiscountBps / 100}%`}
              />
            ) : null}
          </View>
          <View className="gap-1">
            <Row
              label="Current period"
              value={`${shortDate(m.currentPeriodStart)} – ${shortDate(m.currentPeriodEnd)}`}
            />
            {m.cancelAtPeriodEnd ? (
              <Row label="Ends" value={shortDate(m.currentPeriodEnd)} tone="danger" />
            ) : m.status === "paused" ? (
              <Row label="Next bill" value="Paused" />
            ) : m.nextBillOn ? (
              <Row label="Next bill" value={shortDate(m.nextBillOn)} />
            ) : null}
          </View>
          <View className="flex-row items-center justify-between gap-3 border-t border-border pt-3">
            <PayerNote
              athleteId={athlete.id}
              payerUserId={m.payerUserId}
              isPayer={isPayer}
              className="flex-1"
            />
            {isPayer ? <MembershipActions membership={m} childName={athlete.firstName} /> : null}
          </View>
        </>
      ) : null}
    </Card>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: "danger" }) {
  return (
    <View className="flex-row justify-between">
      <Text className="font-body text-sm text-muted">{label}</Text>
      <Text
        className={`font-body-medium text-sm ${tone === "danger" ? "text-danger" : "text-foreground"}`}
      >
        {value}
      </Text>
    </View>
  );
}
