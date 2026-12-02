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
import { CalendarClock, ChevronRight, MapPin, Receipt, type LucideIcon } from "lucide-react-native";
import { Alert, Text, View } from "react-native";

import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { CoachFace, coachSport, programmeFor } from "@/src/components/private-sessions/coach-face";
import { familyPrice } from "@/src/components/private-sessions/family-price";
import { INVOICE, PRIVATE_BOOKING } from "@/src/components/status/status";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { MorphConfirmButton } from "@/src/components/ui/morph-confirm-button";
import { Pill } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import { ProductLockup } from "@/src/components/ui/product-lockup";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Rise } from "@/src/components/ui/rise";
import { Card, Section } from "@/src/components/ui/section";
import { AvatarGroup } from "@/src/components/ui/staff-avatar";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { BigNum, Body, DataNum, Eyebrow } from "@/src/components/ui/typography";
import * as Haptics from "@/src/functions/haptics.function";
import { dayLabel, time, timeRange } from "@/src/functions/format.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

/**
 * One private session (family, adult athlete or its coach): when, where, who, the invoices the
 * caller pays and the actions the server allows (`can.cancel` with its quote, `can.markNoShow`,
 * `can.accept` for a time the academy proposed). A request shows the family's preferred times.
 * The proposed time shows its quoted price on one card (integer minor units, never animated) with
 * the accept action; the invoices the caller pays are the receipt. "Pay by Academorix" shows once,
 * on whichever of the two the screen has. Only the family's own children are named (the server
 * leaves other families out of a small group). Blocks arrive in order.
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
                <Detail b={b} sportKey={coachSport(board.coaches, b.coach.staffId)} />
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

function Detail({ b, sportKey }: { b: PrivateBookingView; sportKey: string | undefined }) {
  const { t } = useI18n();
  const tn = useTn();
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
  // The price shown is this family's own amount (a small group's whole-booking quote is not theirs).
  const own = familyPrice(b);
  const ownAmount = own.kind === "own" ? own.amount : null;
  const acceptNote = ownAmount
    ? tn("mobile.privateSessions.acceptPrice", { price: formatMoney(ownAmount) })
    : own.kind === "unknown"
      ? tn("mobile.privateSessions.acceptShareUnknown")
      : tn("mobile.privateSessions.acceptFree");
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

  const people = b.athletes.map((x) => {
    const [first = "", ...rest] = x.name.trim().split(/\s+/);
    return {
      id: x.id,
      kind: "athlete" as const,
      firstName: first,
      lastName: rest.join(" "),
      seed: x.id,
      sportKey,
    };
  });
  const who = b.athletes.map((x) => x.name).join(", ");
  const invoices = b.payment?.invoices ?? [];
  const priceCard = b.can.accept;
  // One "Pay by Academorix" lockup per screen: on the price card's screen, else on the receipt's.
  const showLockup = (priceCard && !!ownAmount) || invoices.length > 0;
  return (
    <>
      <ToneGlow programme={sportKey} testID="private-session.glow" />
      <Rise index={0}>
        <StripeRow
          testID="private-session.header"
          programme={programmeFor(sportKey)}
          title={b.coach.name}
          subtitle={`${dayLabel(b.startsAt)} · ${timeRange(b.startsAt, b.endsAt)}`}
          subtitleLines={2}
          leading={<CoachFace staffId={b.coach.staffId} name={b.coach.name} size="lg" />}
          trailing={<Pill label={t(s.labelKey)} tone={s.tone} />}
        >
          {b.venue ? <Line icon={MapPin} text={b.venue} /> : null}
          {people.length ? (
            <View className="flex-row items-center gap-2">
              <AvatarGroup people={people} size="sm" testID="private-session.athletes" />
              <Text className="flex-1 font-body text-sm text-muted">{who}</Text>
            </View>
          ) : null}
          {b.note ? <Body className="text-sm">{b.note}</Body> : null}
          {b.status === "requested" ? (
            <Body className="text-sm text-muted">{t("mobile.privateSessions.awaiting")}</Body>
          ) : null}
          {b.status === "proposed" ? (
            <Body className="text-sm text-muted">{t("mobile.privateSessions.proposedTime")}</Body>
          ) : null}
          {b.lateCancel ? (
            <Body className="text-sm text-muted">{t("mobile.privateSessions.lateCancelled")}</Body>
          ) : null}
        </StripeRow>
      </Rise>

      {b.status === "requested" && b.preferredSlots.length ? (
        <Rise index={1}>
          <Section title={t("mobile.privateSessions.preferred")}>
            <Card className="gap-2">
              {b.preferredSlots.map((iso) => (
                <Line key={iso} icon={CalendarClock} text={`${dayLabel(iso)} · ${time(iso)}`} />
              ))}
            </Card>
          </Section>
        </Rise>
      ) : null}

      {priceCard ? (
        <Rise index={2}>
          <Card className="gap-3">
            {ownAmount ? (
              <>
                <Eyebrow>{t("mobile.privateSessions.price.label")}</Eyebrow>
                <BigNum
                  testID="private-session-price"
                  className="text-5xl leading-[52px]"
                  accessibilityLabel={t("mobile.privateSessions.price.a11y", {
                    price: formatMoney(ownAmount),
                  })}
                >
                  {formatMoney(ownAmount)}
                </BigNum>
              </>
            ) : null}
            <Body className="text-sm text-muted">{acceptNote}</Body>
            <Button
              variant="primary"
              testID="private-session-accept"
              onPress={doAccept}
              isDisabled={accept.isPending}
              accessibilityLabel={
                ownAmount
                  ? t("mobile.privateSessions.acceptA11y", { price: formatMoney(ownAmount) })
                  : t("mobile.privateSessions.accept")
              }
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.privateSessions.accept")}
              </Button.Label>
            </Button>
          </Card>
        </Rise>
      ) : null}

      {invoices.length ? (
        <Rise index={3}>
          <Section title={t("mobile.privateSessions.payment")}>
            <Card className="gap-0 p-0">
              {invoices.map((inv, i) => {
                const st = inv.status === "pending" ? null : INVOICE[inv.status];
                const status = st ? t(st.labelKey) : t("mobile.privateSessions.invoicePending");
                const amount = formatMoney(inv.amount);
                const invoiceId = inv.invoiceId;
                const row = (
                  <>
                    <Icon as={Receipt} size={20} color="muted" />
                    <View className="flex-1 gap-0.5">
                      <DataNum className="text-base">{amount}</DataNum>
                      <Text className="font-body text-xs text-muted">
                        {[inv.invoiceNumber, inv.payerName].filter(Boolean).join(" · ")}
                      </Text>
                    </View>
                    <Pill label={status} tone={st?.tone ?? "neutral"} />
                  </>
                );
                const cls = `min-h-14 flex-row items-center gap-3 px-4 py-3 ${i ? "border-t border-border" : ""}`;
                return invoiceId ? (
                  <PressableScale
                    key={inv.orderId}
                    testID={`privateSession.invoice.${inv.orderId}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${t("mobile.privateSessions.openInvoice")}, ${amount}, ${status}`}
                    onPress={() =>
                      router.push({ pathname: "/invoices/[id]", params: { id: invoiceId } })
                    }
                    className={cls}
                  >
                    {row}
                    <Icon as={ChevronRight} mirror size={18} color="muted" />
                  </PressableScale>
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
        </Rise>
      ) : null}

      {b.can.cancel ? (
        <Rise index={4}>
          <View className="gap-2">
            {quote ? <Body className="px-1 text-xs text-muted">{quote}</Body> : null}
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
        </Rise>
      ) : null}
      {b.can.markNoShow ? (
        <Button
          variant="secondary"
          testID="private-session-no-show"
          onPress={confirmNoShow}
          isDisabled={noShow.isPending}
          accessibilityLabel={t("mobile.privateSessions.markNoShow")}
        >
          <Button.Label>{t("mobile.privateSessions.markNoShow")}</Button.Label>
        </Button>
      ) : null}
      {showLockup ? <ProductLockup product="pay" testID="private-session.lockup" /> : null}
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
