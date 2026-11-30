import type { ChildSummary } from "@academorix/api";
import { formatMoney } from "@academorix/domain";
import { Text, View } from "react-native";

import { MEMBERSHIP } from "@/src/components/status/status";
import { Pill } from "@/src/components/ui/pill";
import { Face } from "@/src/components/ui/staff-avatar";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { shortDate } from "@/src/functions/format.function";
import { programmeOf } from "@/src/functions/programme.function";
import { primarySportKey } from "@/src/functions/sport-theme.function";

import { MembershipActions } from "./membership-actions";
import { PayerNote } from "./payer-note";
import { PlanSuggestion } from "./plan-suggestion";
import { DisplayNum } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";

const CADENCE = {
  monthly: "mobile.family.membershipCard.perMonth",
  termly: "mobile.family.membershipCard.perTerm",
  annual: "mobile.family.membershipCard.perYear",
} as const;

/**
 * One child's membership (D4: one per child). The card belongs to the child, so it wears their
 * programme stripe and drawn face. The plan price is integer money through `formatMoney`, never
 * animated. Payer gets "Manage"; other guardians read only (D5).
 */
export function MembershipCard({ child }: { child: ChildSummary }) {
  const { t } = useI18n();
  const { athlete, membership: m, isPayer, enrollments } = child;
  const sportKey = primarySportKey(enrollments);
  return (
    <StripeRow
      testID={`payments.membership.${athlete.id}`}
      programme={sportKey ? programmeOf(sportKey) : undefined}
      title={`${athlete.firstName} ${athlete.lastName}`}
      subtitle={m ? m.plan.name : t("mobile.family.childCard.noMembership")}
      leading={
        <Face
          kind="athlete"
          size="base"
          firstName={athlete.firstName}
          lastName={athlete.lastName}
          photoUrl={athlete.photoUrl}
          seed={athlete.id}
          avatar={athlete.avatar}
          sportKey={sportKey}
        />
      }
      trailing={
        m ? (
          <Pill label={t(MEMBERSHIP[m.status].labelKey)} tone={MEMBERSHIP[m.status].tone} />
        ) : null
      }
    >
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
    </StripeRow>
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
