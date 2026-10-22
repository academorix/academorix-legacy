import type { PrivateBookingView, PrivateCoachView } from "@academorix/api";
import { useCancelPrivateBooking, usePrivateSessions } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import * as Haptics from "@/lib/haptics";
import { router, Stack } from "expo-router";
import { CalendarClock, UserRound } from "lucide-react-native";
import { Alert, Pressable, Text, View } from "react-native";

import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill, type Tone } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { dayLabel, time, timeRange } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

const STATUS: Record<PrivateBookingView["status"], { key: AcademorixMessageKey; tone: Tone }> = {
  booked: { key: "mobile.privateSessions.status.booked", tone: "success" },
  completed: { key: "mobile.privateSessions.status.completed", tone: "neutral" },
  cancelled: { key: "mobile.privateSessions.status.cancelled", tone: "neutral" },
  no_show: { key: "mobile.privateSessions.status.noShow", tone: "warning" },
};

/**
 * Private sessions for a family (or an adult athlete): its own bookings — only its own children
 * are listed, the server leaves other families out of a small group — and the coaches who offer
 * them. Cancelling and paying follow the server's answer (`can.cancel`, the caller's invoices).
 */
export default function PrivateSessions() {
  const { t } = useI18n();
  const q = usePrivateSessions();
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.header.privateSessions") }} />
      <Screen onRefresh={() => q.refetch()}>
        <QueryState query={q}>
          {(board) => (
            <>
              {board.bookings.length === 0 ? (
                <Empty
                  icon={CalendarClock}
                  title={t("mobile.privateSessions.emptyTitle")}
                  description={t("mobile.privateSessions.emptyDesc")}
                />
              ) : (
                <Section title={t("mobile.privateSessions.yourSessions")}>
                  <Card className="gap-0 p-0">
                    {board.bookings.map((b, i) => (
                      <BookingRow key={b.id} b={b} first={i === 0} />
                    ))}
                  </Card>
                </Section>
              )}
              {board.coaches.length ? (
                <Section title={t("mobile.privateSessions.coaches")}>
                  <Card className="gap-0 p-0">
                    {board.coaches.map((c, i) => (
                      <CoachRow key={c.staffId} c={c} first={i === 0} />
                    ))}
                  </Card>
                  <Text className="px-1 font-body text-xs text-muted">
                    {t("mobile.privateSessions.askAcademy")}
                  </Text>
                </Section>
              ) : null}
            </>
          )}
        </QueryState>
      </Screen>
    </>
  );
}

function BookingRow({ b, first }: { b: PrivateBookingView; first: boolean }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const cancel = useCancelPrivateBooking();
  const s = STATUS[b.status];
  const invoiceId = b.payment?.invoices.find((x) => x.invoiceId)?.invoiceId ?? null;
  const when = `${dayLabel(b.startsAt)} · ${timeRange(b.startsAt, b.endsAt)}`;
  const who = b.athletes.map((x) => x.name).join(", ");
  const doCancel = () =>
    void cancel
      .mutateAsync({ bookingId: b.id, reason: t("mobile.privateSessions.cancelReason") })
      .then(
        () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toastSuccess(toast, t("mobile.privateSessions.cancelled"));
        },
        (e: unknown) => toastFailure(toast, t("mobile.privateSessions.couldntCancel"), e),
      );
  // The server's quote (§13.4): free until the academy's cutoff, later the invoice stays.
  const q = b.cancelQuote;
  const confirmCancel = () =>
    Alert.alert(
      t("mobile.privateSessions.cancelTitle"),
      !q
        ? undefined
        : !q.late
          ? t("mobile.privateSessions.cancelFreeUntil", {
              time: `${dayLabel(q.freeUntil)} ${time(q.freeUntil)}`,
            })
          : q.fee
            ? t("mobile.privateSessions.cancelLateFee", { fee: formatMoney(q.fee) })
            : t("mobile.privateSessions.cancelLate"),
      [
        { text: t("mobile.privateSessions.keep"), style: "cancel" },
        { text: t("mobile.privateSessions.cancel"), style: "destructive", onPress: doCancel },
      ],
    );
  const open = () =>
    Alert.alert(b.coach.name, `${when}\n${b.venue}`, [
      ...(invoiceId
        ? [
            {
              text: t("mobile.privateSessions.openInvoice"),
              onPress: () => router.push({ pathname: "/invoices/[id]", params: { id: invoiceId } }),
            },
          ]
        : []),
      ...(b.can.cancel
        ? [
            {
              text: t("mobile.privateSessions.cancel"),
              style: "destructive" as const,
              onPress: confirmCancel,
            },
          ]
        : []),
      { text: t("mobile.ui.close"), style: "cancel" as const },
    ]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${b.coach.name}, ${when}, ${t(s.key)}`}
      accessibilityHint={t("mobile.privateSessions.optionsHint")}
      onPress={open}
      className={`flex-row items-center gap-3 px-4 py-3 ${first ? "" : "border-t border-border"}`}
    >
      <Icon as={CalendarClock} size={20} color="muted" />
      <View className="flex-1 gap-0.5">
        <Text className="font-body-semibold text-sm text-foreground">{b.coach.name}</Text>
        <Text className="font-body text-xs text-muted">{when}</Text>
        {who ? <Text className="font-body text-xs text-muted">{who}</Text> : null}
      </View>
      <Pill label={t(s.key)} tone={s.tone} />
    </Pressable>
  );
}

function CoachRow({ c, first }: { c: PrivateCoachView; first: boolean }) {
  const { t } = useI18n();
  const rate = t("mobile.privateSessions.rate", { price: formatMoney(c.hourlyRate) });
  return (
    <View
      accessible
      accessibilityLabel={`${c.name}, ${rate}`}
      className={`flex-row items-center gap-3 px-4 py-3 ${first ? "" : "border-t border-border"}`}
    >
      <Icon as={UserRound} size={20} color="muted" />
      <View className="flex-1 gap-0.5">
        <Text className="font-body-semibold text-sm text-foreground">{c.name}</Text>
        <Text className="font-body text-xs text-muted">{rate}</Text>
      </View>
    </View>
  );
}
