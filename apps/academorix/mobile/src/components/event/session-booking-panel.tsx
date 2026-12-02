import type {
  BookingFundingOption,
  EntitlementReservation,
  EventDetail,
  SessionBookingQuote,
} from "@academorix/api";
import {
  useBookSession,
  useCancelSessionBooking,
  useJoinSessionWaitlist,
  useLeaveSessionWaitlist,
  useMyEntitlements,
  useSessionBookingQuote,
  useSessionBookings,
  useSessionWaitlist,
} from "@academorix/api/react";
import { formatMoney, money } from "@academorix/domain";
import { router } from "expo-router";
import { Button, Skeleton } from "heroui-native";
import { useState } from "react";
import { Alert, Text, View } from "react-native";

import { useNow } from "@/src/components/coach/use-now";
import { ChoiceChip, ChoiceGroup } from "@/src/components/commerce/choice-chip";
import { SOURCE_KEY } from "@/src/components/commerce/session-units";
import { MorphConfirmButton } from "@/src/components/ui/morph-confirm-button";
import { FormField } from "@/src/components/ui/form-field";
import { Pill } from "@/src/components/ui/pill";
import { Notice } from "@/src/components/ui/notice";
import { Card, Section } from "@/src/components/ui/section";
import { SwitchRow } from "@/src/components/ui/switch-row";
import * as Haptics from "@/src/functions/haptics.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";
import { longDate, shortDate, time } from "@/src/functions/format.function";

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

/** E.24: one source in the picker, in plain words (colour is never the signal). */
function optionLabel(t: T, o: BookingFundingOption): string {
  if (o.source === "payg" && o.amountMinor !== null && o.currency)
    return t("mobile.event.booking.option.payg", {
      amount: formatMoney(money(o.amountMinor, o.currency)),
    });
  const what = t(SOURCE_KEY[o.grantSource ?? "pack"]);
  return o.expiresOn
    ? t("mobile.event.booking.option.lotUntil", {
        source: what,
        left: o.available,
        date: shortDate(o.expiresOn),
      })
    : t("mobile.event.booking.option.lot", { source: what, left: o.available });
}

/** What the quote picked, as the picker's `prefer` value. */
const chosen = (q: NonNullable<SessionBookingQuote["quote"]>): string | null =>
  q.source === "payg" ? "payg" : (q.draws[0]?.grantId ?? null);

/**
 * E.24: the cancel sheet's copy — whether the units (or PAYG money) come back, decided by the
 * deadline and the late-cancel rule locked on this booking. Unknown funding = the general rule.
 */
function cancelCopy(t: T, r: EntitlementReservation | undefined): string {
  if (!r) return t("mobile.event.booking.cancelBody");
  const late = Date.now() > Date.parse(r.cancelDeadline);
  if (r.source === "payg")
    return !late || r.lateCancel === "release"
      ? t("mobile.event.booking.cancelPaygRefund")
      : t("mobile.event.booking.cancelPaygKept");
  return !late || r.lateCancel === "release"
    ? t("mobile.event.booking.cancelReleased", { units: r.units })
    : t("mobile.event.booking.cancelForfeited", {
        units: r.units,
        date: longDate(r.cancelDeadline),
        time: time(r.cancelDeadline),
      });
}

export function SessionBookingPanel({ detail }: { detail: EventDetail }) {
  const { t } = useI18n();
  const eventId = detail.event.id;
  const bookings = useSessionBookings(eventId);
  const waitlist = useSessionWaitlist(bookings.data?.seats.bookable ? eventId : null);
  const seats = bookings.data?.seats;
  const now = useNow(30_000);
  const started = new Date(detail.event.startsAt).getTime() <= now.getTime();
  // A failed bookings load must not look like "nothing to book": say so, with a way to retry.
  if (
    bookings.isError &&
    !seats &&
    detail.rsvps.length > 0 &&
    !started &&
    detail.event.status === "scheduled"
  )
    return (
      <Section title={t("mobile.event.booking.title")}>
        <Notice
          tone="warning"
          title={t("mobile.event.state.bookingFailed")}
          testID="event.booking.failed"
          action={
            <Button
              size="sm"
              variant="secondary"
              className="min-h-11 self-start"
              testID="event.booking.retry"
              accessibilityLabel={t("mobile.queryState.retry")}
              onPress={() => void bookings.refetch()}
            >
              <Button.Label>{t("mobile.queryState.retry")}</Button.Label>
            </Button>
          }
        />
      </Section>
    );
  if (!seats?.bookable || detail.rsvps.length === 0) return null;
  if (started || detail.event.status !== "scheduled") return null;
  return (
    <Section title={t("mobile.event.booking.title")}>
      <Card className="gap-4">
        <Text className="font-body text-sm text-muted">
          {seats.left === null
            ? t("mobile.event.booking.noLimit")
            : t("mobile.event.booking.seatsLeft", { count: seats.left })}
        </Text>
        {waitlist.isError ? (
          <Text
            testID="event.booking.waitlistFailed"
            className="font-body text-xs text-warning"
            accessibilityRole="alert"
          >
            {t("mobile.event.state.waitlistFailed")}
          </Text>
        ) : null}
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
  const tn = useTn();
  const { toast } = useToast();
  const online = useIsOnline();
  const [payg, setPayg] = useState(false);
  const [code, setCode] = useState("");
  // E.24: the family's pick, sent only when the academy allows the override.
  const [prefer, setPrefer] = useState<string | null>(null);
  const offered = place?.status === "offered";
  const canBook = !booking && (!full || offered);
  const quote = useSessionBookingQuote(
    canBook
      ? {
          eventId,
          athleteId,
          paygAuthorized: payg,
          ...(prefer ? { prefer } : {}),
          ...(payg && code.trim() ? { promoCode: code.trim() } : {}),
        }
      : null,
  );
  // The booking's own funding (deadline + locked late-cancel rule) for the cancel copy.
  const units = useMyEntitlements();
  const reservation = booking
    ? units.data?.flatMap((c) => c.reservations).find((r) => r.bookingId === booking.id)
    : undefined;
  const book = useBookSession();
  const cancel = useCancelSessionBooking();
  const join = useJoinSessionWaitlist();
  const leave = useLeaveSessionWaitlist();
  const failed = (e: unknown) => {
    toastFailure(toast, t("mobile.event.booking.failed"), e);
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
        <MorphConfirmButton
          testID={`event.booking.cancel.${booking.id}`}
          direction="top-end"
          isDisabled={cancel.isPending || !online}
          label={t("mobile.event.booking.cancel")}
          accessibilityLabel={t("mobile.event.booking.cancelA11y", { name })}
          prompt={`${t("mobile.event.booking.cancelTitle", { name })} ${cancelCopy(t, reservation)}`}
          confirmLabel={t("mobile.event.booking.cancel")}
          keepLabel={t("mobile.event.booking.keep")}
          onConfirm={() =>
            cancel.mutate(
              { bookingId: booking.id },
              {
                onSuccess: () => done(t("mobile.event.booking.cancelled")),
                onError: failed,
              },
            )
          }
        />
        {!online ? <NeedsConnection /> : null}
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
      {canBook && !quote.data && quote.isPending ? (
        <View
          accessible
          accessibilityLabel={t("mobile.event.state.quoteLoading")}
          accessibilityState={{ busy: true }}
          testID="event.booking.quoteLoading"
        >
          <Skeleton className="h-5 w-3/4 rounded-md" />
        </View>
      ) : null}
      {canBook && !quote.data && quote.isError ? (
        <View className="gap-2">
          <Text
            className="font-body text-sm text-warning"
            accessibilityRole="alert"
            testID="event.booking.quoteFailed"
          >
            {t("mobile.event.state.quoteFailed")}
          </Text>
          <Button
            size="sm"
            variant="secondary"
            className="min-h-11 self-start"
            testID="event.booking.quoteRetry"
            accessibilityLabel={t("mobile.queryState.retry")}
            onPress={() => void quote.refetch()}
          >
            <Button.Label>{t("mobile.queryState.retry")}</Button.Label>
          </Button>
        </View>
      ) : null}
      {canBook && quote.data ? (
        <>
          <Text className="font-body text-sm text-foreground">{quoteLine(t, quote.data)}</Text>
          {q?.parentOverride && q.options.length > 1 ? (
            <ChoiceGroup label={t("mobile.event.booking.payFrom")}>
              {q.options.map((o) => (
                <ChoiceChip
                  key={o.prefer}
                  label={optionLabel(t, o)}
                  selected={(prefer ?? chosen(q)) === o.prefer}
                  onPress={() => setPrefer(o.prefer)}
                />
              ))}
            </ChoiceGroup>
          ) : null}
          {q && q.source !== "none" && q.cancelDeadline ? (
            <Text className="font-body text-xs text-muted">
              {t("mobile.event.booking.deadline", {
                date: longDate(q.cancelDeadline),
                time: time(q.cancelDeadline),
              })}
            </Text>
          ) : null}
          {q?.source === "none" && !needsPayg ? (
            <Button
              size="sm"
              variant="secondary"
              className="min-h-11"
              testID="event.booking.seePacks"
              accessibilityLabel={t("mobile.event.booking.seePacks")}
              onPress={() => router.push("/packs")}
            >
              <Button.Label>{t("mobile.event.booking.seePacks")}</Button.Label>
            </Button>
          ) : null}
          {needsPayg || payg ? (
            <SwitchRow
              variant="plain"
              title={tn("mobile.event.booking.agreePayg")}
              accessibilityLabel={t("mobile.event.booking.agreePayg")}
              selected={payg}
              onSelectedChange={setPayg}
            />
          ) : null}
          {payg ? (
            <FormField
              hideLabel
              label={t("mobile.event.booking.promoCode")}
              accessibilityLabel={t("mobile.event.booking.promoCode")}
              placeholder={t("mobile.event.booking.promoCode")}
              value={code}
              onChangeText={setCode}
              inputProps={{ autoCapitalize: "characters" }}
            />
          ) : null}
          {q?.promotionMessage ? (
            <Text className="font-body text-xs text-warning">{q.promotionMessage}</Text>
          ) : null}
          <Button
            size="sm"
            variant="primary"
            className="min-h-11"
            isDisabled={!bookable || book.isPending || !online}
            testID={`event.booking.book.${athleteId}`}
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
                          prefer: q?.parentOverride ? prefer : null,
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
          className="min-h-11"
          isDisabled={join.isPending || !online}
          testID={`event.booking.join.${athleteId}`}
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
          variant="secondary"
          className="min-h-11"
          isDisabled={leave.isPending || !online}
          testID={`event.booking.leave.${athleteId}`}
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
      {!online && (canBook || full || !!place) ? <NeedsConnection /> : null}
    </View>
  );
}

/** The one line under a disabled booking action when there is no connection (bookings are never queued). */
function NeedsConnection() {
  const { t } = useI18n();
  return (
    <Text
      testID="event.booking.needsConnection"
      className="font-body text-xs text-muted"
      accessibilityLiveRegion="polite"
    >
      {t("mobile.offline.needsConnection")}
    </Text>
  );
}
