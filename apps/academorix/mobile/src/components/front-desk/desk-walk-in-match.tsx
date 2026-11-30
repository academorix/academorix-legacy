import type { WalkInMatch } from "@academorix/api";
import { useFlag } from "@academorix/api/react";
import { formatMoney, type Id } from "@academorix/domain";
import { useCan } from "@academorix/tenancy";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { View } from "react-native";

import { splitName } from "@/src/components/safety/labels";
import { Pill } from "@/src/components/ui/pill";
import { Face } from "@/src/components/ui/staff-avatar";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { useQueuedCheckIn } from "@/src/functions/desk-check-in.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useQueue } from "@/src/components/queue-runtime/queue-runtime";
import { useSharedDesk } from "@/src/components/shared-desk/shared-desk";
import { deskActionAllowed } from "@/src/functions/shared-desk-policy.function";

/**
 * One match of the walk-in lookup (board MobileStaffDesk frame 5): the person's face (an athlete's
 * drawn character, a guardian's drawn avatar), their name and detail, pills for who they are, what
 * is on today and what is owed, and what the desk can do next: check the athlete in on today's
 * session through the offline queue, or take a payment (behind `frontDesk.mobilePayments`).
 * The amount owed is shown through `formatMoney`, in whole minor units, and never counts.
 */
export function DeskWalkInMatch({ m }: { m: WalkInMatch }) {
  const { t } = useI18n();
  const checkIn = useQueuedCheckIn();
  const { entries } = useQueue();
  const policy = useSharedDesk();
  const payPerm = useCan("payments.record_desk");
  const paymentsOn = useFlag("frontDesk.mobilePayments");
  const canPay = paymentsOn && payPerm && deskActionAllowed(policy, "payments");
  const today = m.todaySession;
  const queued =
    !!today &&
    entries.some(
      (e) =>
        e.state === "pending" &&
        e.payload.kind === "desk.checkIn" &&
        e.payload.eventId === today.eventId &&
        e.payload.athleteIds.includes(m.id as Id<"athlete">),
    );
  const canMark =
    m.kind === "athlete" &&
    !!today &&
    !queued &&
    (today.state === "expected" || today.state === "arrived");
  const { firstName, lastName } = splitName(m.name);
  return (
    <StripeRow
      testID={`desk.walkIn.match.${m.id}`}
      stripe={false}
      title={m.name}
      subtitle={m.detail}
      subtitleLines={2}
      leading={
        <Face
          kind={m.kind === "athlete" ? "athlete" : "guardian"}
          size="base"
          firstName={firstName}
          lastName={lastName}
          seed={m.id}
        />
      }
      footer={
        <>
          <View className="flex-row flex-wrap items-center gap-2">
            <Pill
              rowHeight
              label={t(
                m.kind === "athlete" ? "mobile.desk.walkIn.athlete" : "mobile.desk.walkIn.guardian",
              )}
              tone="neutral"
            />
            {today ? <Pill rowHeight label={today.title} tone="info" /> : null}
            {queued ? (
              <Pill rowHeight label={t("mobile.desk.board.queuedTile")} tone="warning" />
            ) : null}
            {m.openInvoices > 0 && m.amountDue ? (
              <Pill
                rowHeight
                label={t("mobile.desk.walkIn.owes", {
                  count: m.openInvoices,
                  amount: formatMoney(m.amountDue),
                })}
                tone="warning"
              />
            ) : null}
          </View>
          {(canMark && today) || (canPay && m.payerUserId) ? (
            <View className="flex-row flex-wrap gap-2">
              {canMark && today ? (
                <Button
                  size="sm"
                  className="min-h-11"
                  accessibilityLabel={t("mobile.frontDesk.checkInLabel", { name: m.name })}
                  testID={`desk.walkIn.checkIn.${m.id}`}
                  onPress={() => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                    void checkIn(today.eventId, [m.id as Id<"athlete">]);
                  }}
                >
                  <Button.Label className="font-body-semibold">
                    {t("mobile.frontDesk.checkIn")}
                  </Button.Label>
                </Button>
              ) : null}
              {canPay && m.payerUserId ? (
                <Button
                  size="sm"
                  className="min-h-11"
                  variant="secondary"
                  accessibilityLabel={t("mobile.desk.walkIn.takePaymentFor", { name: m.name })}
                  testID={`desk.walkIn.pay.${m.id}`}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    router.push({
                      pathname: "/staff/payment",
                      // The name only feeds the server's payer search (it matches a payer's or a child's
                      // name); the payer card shows the server's own name for the id.
                      params: { payerUserId: m.payerUserId as string, name: m.name },
                    });
                  }}
                >
                  <Button.Label className="font-body-semibold">
                    {t("mobile.desk.action.payment")}
                  </Button.Label>
                </Button>
              ) : null}
            </View>
          ) : null}
        </>
      }
    />
  );
}
