import type { EventDetail, SessionBookingQuote } from "@academorix/api";
import {
  useBookSession,
  useCancelSessionBooking,
  useJoinSessionWaitlist,
  useLeaveSessionWaitlist,
  useSessionBookingQuote,
  useSessionBookings,
  useSessionWaitlist,
} from "@academorix/api/react";
import { formatMoney, money } from "@academorix/domain";
import { Button, Switch } from "heroui-native";
import { useState } from "react";
import { Alert, Text, TextInput, View } from "react-native";

import { Pill } from "@/components/ui/pill";
import { Card, Section } from "@/components/ui/section";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";
import { longDate, time } from "@/lib/format";

/*
 * Spec 058 (E.24 / E.35 / E.39) — booking a bookable session from the event screen, per child:
 * "Paid from …" before confirming (AC-10), a promotion code for pay as you go, the cancellation
 * deadline, cancel; and when the session is full, the waitlist (join, place in line, the offer
 * with its deadline, leave). The server decides everything — funding, seats, offers — this only
 * shows its answers. Rendered for families (`!detail.canManage`) on bookable sessions only.
 */

type T = ReturnType<typeof useI18n>["t"];

function quoteLine(t: T, q: SessionBookingQuote): string {
  if (!q.funded || !q.quote) return t("mobile.event.booking.placeOnly");
  const c = q.quote;
  if (c.source === "allowance")
    return t("mobile.event.booking.fromPlan", { units: c.units, left: c.remainingAfter });
  if (c.source === "credits")
    return t("mobile.event.booking.fromCredits", { units: c.units, left: c.remainingAfter });
  if (c.source === "payg" && c.amountMinor !== null && c.currency)
    return t("mobile.event.booking.payg", {
      amount: formatMoney(money(c.amountMinor, c.currency)),
    });
  return c.reason === "payg_not_allowed"
    ? t("mobile.event.booking.needsPayg")
    : t("mobile.event.booking.noSessions");
}

export function SessionBookingPanel({ detail }: { detail: EventDetail }) {
  const { t } = useI18n();
  const eventId = detail.event.id;
  const bookings = useSessionBookings(eventId);
  const waitlist = useSessionWaitlist(bookings.data?.seats.bookable ? eventId : null);
  const seats = bookings.data?.seats;
  if (!seats?.bookable || detail.rsvps.length === 0) return null;
  const started = new Date(detail.event.startsAt).getTime() <= Date.now();
  if (started || detail.event.status !== "scheduled") return null;
  return (
    <Section title={t("mobile.event.booking.title")}>
      <Card className="gap-4">
        <Text className="font-body text-sm text-muted">
          {seats.left === null
            ? t("mobile.event.booking.noLimit")
            : t("mobile.event.booking.seatsLeft", { count: seats.left })}
        </Text>
        {detail.rsvps.map((r, i) => (
          <View key={r.athleteId} className={i > 0 ? "border-t border-border pt-4" : ""}>
            <ChildBooking
              athleteId={r.athleteId}
              eventId={eventId}
              full={seats.left === 0}
              name={r.athlete.firstName}
              booking={bookings.data?.bookings.find((b) => b.athleteId === r.athleteId) ?? null}
              place={waitlist.data?.entries.find((w) => w.athleteId === r.athleteId) ?? null}
            />
          </View>
        ))}
      </Card>
    </Section>
  );
}

function ChildBooking({
  eventId,
  athleteId,
  name,
  full,
  booking,
  place,
}: {
  eventId: string;
  athleteId: string;
  name: string;
  full: boolean;
  booking: { id: string } | null;
  place: {
    id: string;
    status: string;
    position: number | null;
    offerExpiresAt: string | null;
  } | null;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const [payg, setPayg] = useState(false);
  const [code, setCode] = useState("");
  const offered = place?.status === "offered";
  const canBook = !booking && (!full || offered);
  const quote = useSessionBookingQuote(
    canBook
      ? {
          eventId,
          athleteId,
          paygAuthorized: payg,
          ...(payg && code.trim() ? { promoCode: code.trim() } : {}),
        }
      : null,
  );
  const book = useBookSession();
  const cancel = useCancelSessionBooking();
  const join = useJoinSessionWaitlist();
  const leave = useLeaveSessionWaitlist();
  const failed = (e: unknown) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    toast.show({
      variant: "danger",
      label: t("mobile.event.booking.failed"),
      description: e instanceof Error ? e.message : undefined,
    });
  };
  const done = (label: string) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    toast.show({ variant: "success", label });
  };
  const q = quote.data?.quote;
  const needsPayg = q?.source === "none" && q.reason === "payg_not_allowed";
  const bookable = !!quote.data && (!quote.data.funded || (q && q.source !== "none"));

  if (booking)
    return (
      <View className="gap-3">
        <View className="flex-row items-center justify-between gap-3">
          <Text className="font-body-semibold text-base text-foreground">{name}</Text>
          <Pill label={t("mobile.event.booking.booked")} tone="success" />
        </View>
        <Button
          size="sm"
          variant="danger-soft"
          isDisabled={cancel.isPending}
          accessibilityLabel={t("mobile.event.booking.cancelA11y", { name })}
          onPress={() =>
            Alert.alert(
              t("mobile.event.booking.cancelTitle", { name }),
              t("mobile.event.booking.cancelBody"),
              [
                { text: t("mobile.event.booking.keep"), style: "cancel" },
                {
                  text: t("mobile.event.booking.cancel"),
                  style: "destructive",
                  onPress: () =>
                    cancel.mutate(
                      { bookingId: booking.id },
                      {
                        onSuccess: () => done(t("mobile.event.booking.cancelled")),
                        onError: failed,
                      },
                    ),
                },
              ],
            )
          }
        >
          <Button.Label>{t("mobile.event.booking.cancel")}</Button.Label>
        </Button>
      </View>
    );

  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between gap-3">
        <Text className="font-body-semibold text-base text-foreground">{name}</Text>
        {place?.status === "waiting" ? (
          <Pill
            label={t("mobile.event.booking.waitingPlace", { place: place.position ?? 0 })}
            tone="neutral"
          />
        ) : offered ? (
          <Pill label={t("mobile.event.booking.offered")} tone="accent" />
        ) : null}
      </View>
      {offered && place?.offerExpiresAt ? (
        <Text className="font-body text-sm text-foreground" accessibilityRole="alert">
          {t("mobile.event.booking.offerUntil", {
            date: longDate(place.offerExpiresAt),
            time: time(place.offerExpiresAt),
          })}
        </Text>
      ) : null}
      {canBook && quote.data ? (
        <>
          <Text className="font-body text-sm text-foreground">{quoteLine(t, quote.data)}</Text>
          {q && q.source !== "none" && q.cancelDeadline ? (
            <Text className="font-body text-xs text-muted">
              {t("mobile.event.booking.deadline", {
                date: longDate(q.cancelDeadline),
                time: time(q.cancelDeadline),
              })}
            </Text>
          ) : null}
          {needsPayg || payg ? (
            <View className="flex-row items-center justify-between gap-3">
              <Text className="flex-1 font-body text-sm text-foreground">
                {t("mobile.event.booking.agreePayg")}
              </Text>
              <Switch
                accessibilityLabel={t("mobile.event.booking.agreePayg")}
                isSelected={payg}
                onSelectedChange={setPayg}
              />
            </View>
          ) : null}
          {payg ? (
            <TextInput
              accessibilityLabel={t("mobile.event.booking.promoCode")}
              autoCapitalize="characters"
              className="rounded-xl border border-border px-3 py-2 font-body text-base text-foreground"
              placeholder={t("mobile.event.booking.promoCode")}
              value={code}
              onChangeText={setCode}
            />
          ) : null}
          {q?.promotionMessage ? (
            <Text className="font-body text-xs text-warning">{q.promotionMessage}</Text>
          ) : null}
          <Button
            size="sm"
            variant="primary"
            isDisabled={!bookable || book.isPending}
            accessibilityLabel={t("mobile.event.booking.bookA11y", { name })}
            onPress={() =>
              Alert.alert(
                t("mobile.event.booking.confirmTitle", { name }),
                quoteLine(t, quote.data!),
                [
                  { text: t("mobile.event.booking.notNow"), style: "cancel" },
                  {
                    text: t("mobile.event.booking.book"),
                    onPress: () =>
                      book.mutate(
                        {
                          eventId,
                          athleteId,
                          paygAuthorized: payg,
                          promoCode: payg && code.trim() ? code.trim() : null,
                        },
                        {
                          onSuccess: () => done(t("mobile.event.booking.bookedToast", { name })),
                          onError: failed,
                        },
                      ),
                  },
                ],
              )
            }
          >
            <Button.Label>{t("mobile.event.booking.book")}</Button.Label>
          </Button>
        </>
      ) : null}
      {full && !place ? (
        <Button
          size="sm"
          variant="secondary"
          isDisabled={join.isPending}
          accessibilityLabel={t("mobile.event.booking.joinA11y", { name })}
          onPress={() =>
            join.mutate(
              { eventId, athleteId },
              { onSuccess: () => done(t("mobile.event.booking.joined")), onError: failed },
            )
          }
        >
          <Button.Label>{t("mobile.event.booking.join")}</Button.Label>
        </Button>
      ) : null}
      {place && (place.status === "waiting" || offered) ? (
        <Button
          size="sm"
          variant="tertiary"
          isDisabled={leave.isPending}
          accessibilityLabel={t("mobile.event.booking.leaveA11y", { name })}
          onPress={() =>
            leave.mutate(
              { entryId: place.id },
              { onSuccess: () => done(t("mobile.event.booking.left")), onError: failed },
            )
          }
        >
          <Button.Label>
            {offered ? t("mobile.event.booking.decline") : t("mobile.event.booking.leave")}
          </Button.Label>
        </Button>
      ) : null}
    </View>
  );
}
