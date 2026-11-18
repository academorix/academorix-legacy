import type { WalkInMatch } from "@academorix/api";
import { useFlag, useWalkInLookup } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { useCan } from "@academorix/tenancy";
import { router } from "expo-router";
import { Button, Description, Input, Label, TextField } from "heroui-native";
import { DoorOpen, Search, UserRound } from "lucide-react-native";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { Empty } from "@/components/ui/empty";
import { Pill } from "@/components/ui/pill";
import { useQueuedCheckIn } from "@/lib/desk-check-in";
import { useQueue } from "@/lib/queue-runtime";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { formatMoney } from "@academorix/domain";
import { verticalScrollProps } from "@/lib/scroll";
import { useSharedDesk } from "@/lib/shared-desk";
import { deskActionAllowed } from "@/lib/shared-desk-policy";

/*
 * Walk-in lookup (spec 054 wave 2): a family or athlete at the desk without a booking. Type the
 * last 4 or more digits of a phone number, or a name; each match offers what the desk can do next
 * (check the athlete in on today's session through the offline queue, or take a payment).
 */
export default function WalkInScreen() {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const lookup = useWalkInLookup(q);
  const policy = useSharedDesk();
  const reception = useCan("reception.checkin");
  const allowed = reception && deskActionAllowed(policy, "checkIn");
  if (!allowed)
    return (
      <Empty
        icon={DoorOpen}
        title={t("mobile.frontDesk.noAccessTitle")}
        description={t("mobile.frontDesk.noAccessDescription")}
      />
    );
  const typed = q.trim().length >= 2;
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1 bg-background"
    >
      <ScrollView
        {...verticalScrollProps()}
        contentContainerClassName="gap-4 px-5 pb-10 pt-4"
        keyboardShouldPersistTaps="handled"
      >
        <TextField>
          <Label>{t("mobile.desk.walkIn.label")}</Label>
          <Input
            testID="desk.walkIn.input"
            value={q}
            onChangeText={setQ}
            autoFocus
            autoCorrect={false}
            returnKeyType="search"
            placeholder={t("mobile.desk.walkIn.placeholder")}
            accessibilityLabel={t("mobile.desk.walkIn.label")}
            className="font-body text-lg"
            style={{ minHeight: 52 }}
          />
          <Description>{t("mobile.desk.walkIn.hint")}</Description>
        </TextField>
        {!typed ? (
          <Empty compact icon={Search} title={t("mobile.desk.walkIn.start")} />
        ) : lookup.isError ? (
          <Text accessibilityRole="alert" className="font-body text-sm text-danger">
            {t("mobile.desk.walkIn.error")}
          </Text>
        ) : lookup.data && lookup.data.length === 0 ? (
          <Empty compact icon={UserRound} title={t("mobile.desk.walkIn.none")} />
        ) : (
          <View className="gap-3" testID="desk.walkIn.results">
            {(lookup.data ?? []).map((m) => (
              <Match key={`${m.kind}:${m.id}`} m={m} />
            ))}
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Match({ m }: { m: WalkInMatch }) {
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
  return (
    <View
      className="gap-3 rounded-md border border-border bg-surface p-4"
      testID={`desk.walkIn.match.${m.id}`}
    >
      <View className="gap-1">
        <Text className="font-body-semibold text-lg text-foreground">{m.name}</Text>
        <Text className="font-body text-sm text-muted">{m.detail}</Text>
      </View>
      <View className="flex-row flex-wrap items-center gap-2">
        <Pill
          label={t(
            m.kind === "athlete" ? "mobile.desk.walkIn.athlete" : "mobile.desk.walkIn.guardian",
          )}
          tone="neutral"
        />
        {today ? <Pill label={today.title} tone="info" /> : null}
        {queued ? <Pill label={t("mobile.desk.board.queuedTile")} tone="warning" /> : null}
        {m.openInvoices > 0 && m.amountDue ? (
          <Pill
            label={t("mobile.desk.walkIn.owes", {
              count: m.openInvoices,
              amount: formatMoney(m.amountDue),
            })}
            tone="warning"
          />
        ) : null}
      </View>
      <View className="flex-row flex-wrap gap-2">
        {canMark && today ? (
          <Button
            size="sm"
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
            variant="secondary"
            accessibilityLabel={t("mobile.desk.walkIn.takePaymentFor", { name: m.name })}
            testID={`desk.walkIn.pay.${m.id}`}
            onPress={() => {
              void Haptics.selectionAsync();
              router.push({
                pathname: "/staff/payment",
                // The name only feeds the server's payer search; the payer card shows the server's own name for the id.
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
    </View>
  );
}
