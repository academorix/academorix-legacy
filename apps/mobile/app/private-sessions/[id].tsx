import type { PrivateBookingView } from "@academorix/api";
import {
  useAcceptPrivateSession,
  useCancelPrivateBooking,
  useMarkPrivateNoShow,
  usePrivateSessions,
} from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import {
  CalendarClock,
  ChevronRight,
  MapPin,
  Receipt,
  Users,
  type LucideIcon,
} from "lucide-react-native";
import { Alert, Pressable, Text, View } from "react-native";

import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { INVOICE, PRIVATE_BOOKING } from "@/components/status";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { MorphConfirmButton } from "@/components/ui/morph-confirm-button";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { Title } from "@/components/ui/typography";
import * as Haptics from "@/lib/haptics";
import { dayLabel, time, timeRange } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

/**
 * One private session (family, adult athlete or its coach): when, where, who, the invoices the
 * caller pays and the actions the server allows (`can.cancel` with its quote, `can.markNoShow`,
 * `can.accept` for a time the academy proposed). A request shows the family's preferred times.
 */
export default function PrivateSessionDetail() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = usePrivateSessions();
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.header.privateSession") }} />
      <QueryState query={q}>
        {(board) => {
          const b = board.bookings.find((x) => x.id === id);
          return (
            <Screen onRefresh={() => q.refetch()}>
              {b ? (
                <Detail b={b} />
              ) : (
                <Empty icon={CalendarClock} title={t("mobile.privateSessions.notFound")} />
              )}
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}

function Detail({ b }: { b: PrivateBookingView }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const cancel = useCancelPrivateBooking();
  const noShow = useMarkPrivateNoShow();
  const accept = useAcceptPrivateSession();
  const s = PRIVATE_BOOKING[b.status];
  const pending = b.status === "requested" || b.status === "proposed";
  const q = b.cancelQuote;
  // The server's quote (§13.4): free until the academy's cutoff, later the invoice stays.
  const quote = !q
    ? undefined
    : !q.late
      ? t("mobile.privateSessions.cancelFreeUntil", {
          time: `${dayLabel(q.freeUntil)} ${time(q.freeUntil)}`,
        })
      : q.fee
        ? t("mobile.privateSessions.cancelLateFee", { fee: formatMoney(q.fee) })
        : t("mobile.privateSessions.cancelLate");

  const cancelLabel = pending
    ? t("mobile.privateSessions.withdraw")
    : t("mobile.privateSessions.cancel");
  const doCancel = () =>
    void cancel
      .mutateAsync({
        bookingId: b.id,
        reason: pending
          ? t("mobile.privateSessions.withdrawReason")
          : t("mobile.privateSessions.cancelReason"),
      })
      .then(
        () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toastSuccess(
            toast,
            pending ? t("mobile.privateSessions.withdrawn") : t("mobile.privateSessions.cancelled"),
          );
        },
        (e: unknown) => toastFailure(toast, t("mobile.privateSessions.couldntCancel"), e),
      );
  // Accepting books it; a priced one raises the invoice the server quoted.
  const acceptNote = b.price
    ? t("mobile.privateSessions.acceptPrice", { price: formatMoney(b.price) })
    : t("mobile.privateSessions.acceptFree");
  const doAccept = () =>
    void accept.mutateAsync({ bookingId: b.id }).then(
      () => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        toastSuccess(toast, t("mobile.privateSessions.accepted"));
      },
      (e: unknown) => toastFailure(toast, t("mobile.privateSessions.couldntAccept"), e),
    );
  const doNoShow = () =>
    void noShow.mutateAsync({ bookingId: b.id }).then(
      () => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        toastSuccess(toast, t("mobile.privateSessions.markedNoShow"));
      },
      (e: unknown) => toastFailure(toast, t("mobile.privateSessions.couldntMarkNoShow"), e),
    );
  const confirmNoShow = () =>
    Alert.alert(t("mobile.privateSessions.markNoShowTitle"), undefined, [
      { text: t("mobile.ui.close"), style: "cancel" },
      { text: t("mobile.privateSessions.markNoShow"), style: "destructive", onPress: doNoShow },
    ]);

  const who = b.athletes.map((x) => x.name).join(", ");
  return (
    <>
      <Card className="gap-3">
        <View className="flex-row items-start justify-between gap-3">
          <Title className="flex-1 text-2xl leading-7">{b.coach.name}</Title>
          <Pill label={t(s.labelKey)} tone={s.tone} />
        </View>
        <Line
          icon={CalendarClock}
          text={`${dayLabel(b.startsAt)} · ${timeRange(b.startsAt, b.endsAt)}`}
        />
        {b.venue ? <Line icon={MapPin} text={b.venue} /> : null}
        {who ? <Line icon={Users} text={who} /> : null}
        {b.note ? <Text className="font-body text-sm text-foreground">{b.note}</Text> : null}
        {b.status === "requested" ? (
          <Text className="font-body text-sm text-muted">
            {t("mobile.privateSessions.awaiting")}
          </Text>
        ) : null}
        {b.status === "proposed" ? (
          <Text className="font-body text-sm text-muted">
            {t("mobile.privateSessions.proposedTime")}
          </Text>
        ) : null}
        {b.lateCancel ? (
          <Text className="font-body text-sm text-muted">
            {t("mobile.privateSessions.lateCancelled")}
          </Text>
        ) : null}
      </Card>

      {b.status === "requested" && b.preferredSlots.length ? (
        <Section title={t("mobile.privateSessions.preferred")}>
          <Card className="gap-2">
            {b.preferredSlots.map((iso) => (
              <Line key={iso} icon={CalendarClock} text={`${dayLabel(iso)} · ${time(iso)}`} />
            ))}
          </Card>
        </Section>
      ) : null}

      {b.can.accept ? (
        <View className="gap-2">
          <Text className="px-1 font-body text-xs text-muted">{acceptNote}</Text>
          <Button
            variant="primary"
            testID="private-session-accept"
            onPress={doAccept}
            isDisabled={accept.isPending}
            accessibilityLabel={t("mobile.privateSessions.accept")}
          >
            <Button.Label>{t("mobile.privateSessions.accept")}</Button.Label>
          </Button>
        </View>
      ) : null}

      {b.payment?.invoices.length ? (
        <Section title={t("mobile.privateSessions.payment")}>
          <Card className="gap-0 p-0">
            {b.payment.invoices.map((inv, i) => {
              const st = inv.status === "pending" ? null : INVOICE[inv.status];
              const status = st ? t(st.labelKey) : t("mobile.privateSessions.invoicePending");
              const amount = formatMoney(inv.amount);
              const invoiceId = inv.invoiceId;
              const row = (
                <>
                  <Icon as={Receipt} size={20} color="muted" />
                  <View className="flex-1 gap-0.5">
                    <Text className="font-body-semibold text-sm text-foreground">{amount}</Text>
                    <Text className="font-body text-xs text-muted">
                      {[inv.invoiceNumber, inv.payerName].filter(Boolean).join(" · ")}
                    </Text>
                  </View>
                  <Pill label={status} tone={st?.tone ?? "neutral"} />
                </>
              );
              const cls = `flex-row items-center gap-3 px-4 py-3 ${i ? "border-t border-border" : ""}`;
              return invoiceId ? (
                <Pressable
                  key={inv.orderId}
                  accessibilityRole="button"
                  accessibilityLabel={`${t("mobile.privateSessions.openInvoice")}, ${amount}, ${status}`}
                  onPress={() =>
                    router.push({ pathname: "/invoices/[id]", params: { id: invoiceId } })
                  }
                  className={cls}
                >
                  {row}
                  <Icon as={ChevronRight} mirror size={18} color="muted" />
                </Pressable>
              ) : (
                <View
                  key={inv.orderId}
                  accessible
                  accessibilityLabel={`${amount}, ${status}`}
                  className={cls}
                >
                  {row}
                </View>
              );
            })}
          </Card>
        </Section>
      ) : null}

      {b.can.cancel ? (
        <View className="gap-2">
          {quote ? <Text className="px-1 font-body text-xs text-muted">{quote}</Text> : null}
          <MorphConfirmButton
            testID="privateSession.cancel"
            direction="top"
            isDisabled={cancel.isPending}
            label={cancelLabel}
            prompt={`${
              pending
                ? t("mobile.privateSessions.withdrawTitle")
                : t("mobile.privateSessions.cancelTitle")
            }${quote ? ` ${quote}` : ""}`}
            confirmLabel={cancelLabel}
            keepLabel={t("mobile.privateSessions.keep")}
            onConfirm={doCancel}
          />
        </View>
      ) : null}
      {b.can.markNoShow ? (
        <Button
          variant="secondary"
          onPress={confirmNoShow}
          isDisabled={noShow.isPending}
          accessibilityLabel={t("mobile.privateSessions.markNoShow")}
        >
          <Button.Label>{t("mobile.privateSessions.markNoShow")}</Button.Label>
        </Button>
      ) : null}
    </>
  );
}

function Line({ icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <View className="flex-row items-center gap-2">
      <Icon as={icon} size={16} color="muted" />
      <Text className="flex-1 font-body text-sm text-muted">{text}</Text>
    </View>
  );
}
