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
import { PlanSuggestion } from "./plan-suggestion";
import { DisplayNum } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";

const CADENCE = {
  monthly: "mobile.family.membershipCard.perMonth",
  termly: "mobile.family.membershipCard.perTerm",
  annual: "mobile.family.membershipCard.perYear",
} as const;

/** One child's membership (D4: one per child). Payer gets "Manage"; other guardians read only (D5). */
export function MembershipCard({ child }: { child: ChildSummary }) {
  const { t } = useI18n();
  const { athlete, membership: m, isPayer } = child;
  return (
    <Card className="gap-3">
      <View className="flex-row items-center gap-3">
        <Avatar
          role="athlete"
          firstName={athlete.firstName}
          lastName={athlete.lastName}
          photoUrl={athlete.photoUrl}
          seed={athlete.id}
          avatar={athlete.avatar}
          size="sm"
        />
        <View className="flex-1">
          <Text className="font-body-semibold text-base text-foreground">
            {athlete.firstName} {athlete.lastName}
          </Text>
          <Text numberOfLines={1} className="font-body text-xs text-muted">
            {m ? m.plan.name : t("mobile.family.childCard.noMembership")}
          </Text>
        </View>
        {m ? (
          <Pill label={t(MEMBERSHIP[m.status].labelKey)} tone={MEMBERSHIP[m.status].tone} />
        ) : null}
      </View>

      {m ? (
        <>
          <View className="flex-row items-baseline gap-1">
            <DisplayNum className="text-3xl">{formatMoney(m.plan.price)}</DisplayNum>
            <Text className="font-body text-sm text-muted">{t(CADENCE[m.plan.cadence])}</Text>
            {m.siblingDiscountBps > 0 ? (
              <Pill
                className="ms-2 self-center"
                tone="success"
                label={t("mobile.family.membershipCard.sibling", {
                  pct: m.siblingDiscountBps / 100,
                })}
              />
            ) : null}
          </View>
          <View className="gap-1">
            <Row
              label={t("mobile.family.membershipCard.currentPeriod")}
              value={`${shortDate(m.currentPeriodStart)} – ${shortDate(m.currentPeriodEnd)}`}
            />
            {m.cancelAtPeriodEnd ? (
              <Row
                label={t("mobile.family.membershipCard.ends")}
                value={shortDate(m.currentPeriodEnd)}
                tone="danger"
              />
            ) : m.status === "paused" ? (
              <Row
                label={t("mobile.family.membershipCard.nextBill")}
                value={t("mobile.family.membershipCard.paused")}
              />
            ) : m.nextBillOn ? (
              <Row
                label={t("mobile.family.membershipCard.nextBill")}
                value={shortDate(m.nextBillOn)}
              />
            ) : null}
          </View>
          {isPayer && m.status === "active" ? <PlanSuggestion membershipId={m.id} /> : null}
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
