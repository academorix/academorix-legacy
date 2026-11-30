import type { FacilityBookingView, PublicFacilityView } from "@academorix/api";
import {
  useBookableFacilities,
  useBookFacility,
  useCancelMyFacilityBooking,
  useFacilityAvailability,
  useMyFacilityBookings,
} from "@academorix/api/react";
import {
  addDays,
  type FacilityBookingStatus,
  formatMoney,
  localDateOf,
  money,
  utcToLocal,
} from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { router, Stack } from "expo-router";
import { Button, Skeleton } from "heroui-native";
import { CalendarClock, MapPin } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Alert, Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { useNow } from "@/src/components/coach/use-now";
import { ChoiceChip, ChoiceGroup } from "@/src/components/commerce/choice-chip";
import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import { ReadState } from "@/src/components/studio/read-state";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { Title } from "@/src/components/ui/typography";
import { formatDate } from "@/src/functions/format.function";
import { describePeakT, formatMinutesT } from "@/src/functions/domain-labels.function";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";

/**
 * Book a court or lane — for families where the academy opened public booking. Pick a space,
 * a day and a length; free start times come from the server (the same conflict engine the
 * console uses, so a lesson or a closure never shows as free). Booking creates an order to
 * pay from Orders; the family can cancel up to the space's cut-off.
 */
export default function BookFacilityScreen() {
  const { t } = useI18n();
  const q = useBookableFacilities();
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.facilities.title"), headerLargeTitle: true }} />
      <QueryState query={q} title={t("mobile.queryState.title.facilities")}>
        {(data) =>
          !data.enabled || data.facilities.length === 0 ? (
            <Empty
              icon={MapPin}
              title={t("mobile.facilities.closed.title")}
              description={t("mobile.facilities.closed.description")}
            />
          ) : (
            <Booker facilities={data.facilities} />
          )
        }
      </QueryState>
    </>
  );
}

const BOOKING_STATUS: Record<FacilityBookingStatus, AcademorixMessageKey> = {
  held: "mobile.facilities.status.held",
  pending_payment: "mobile.facilities.status.pending_payment",
  confirmed: "mobile.facilities.status.confirmed",
  cancelled: "mobile.facilities.status.cancelled",
};

const hhmm = (iso: string, tz: string) => utcToLocal(iso, tz).slice(11);
const dayChip = (date: string) =>
  formatDate(new Date(`${date}T12:00:00Z`), { weekday: "short", day: "numeric", timeZone: "UTC" });

function Booker({ facilities }: { facilities: readonly PublicFacilityView[] }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const online = useIsOnline();
  const [facilityId, setFacilityId] = useState(facilities[0]!.resourceId);
  const f = facilities.find((x) => x.resourceId === facilityId) ?? facilities[0]!;
  const clock = useNow(60_000);
  const today = localDateOf(clock.toISOString(), f.timeZone);
  const days = useMemo(
    () => Array.from({ length: Math.min(f.rules.horizonDays, 14) }, (_, i) => addDays(today, i)),
    [today, f.rules.horizonDays],
  );
  const [date, setDate] = useState(days[0]!);
  const lengths = useMemo(() => {
    const out: number[] = [];
    for (let m = f.rules.minMinutes; m <= f.rules.maxMinutes; m += f.rules.slotMinutes) out.push(m);
    return out;
  }, [f.rules]);
  const [minutes, setMinutes] = useState(lengths[0]!);
  const len = lengths.includes(minutes) ? minutes : lengths[0]!;
  const slots = useFacilityAvailability(f.resourceId, date, len);
  const [start, setStart] = useState<string | null>(null);
  const chosen = slots.data?.find((s) => s.start === start) ?? null;
  const book = useBookFacility();
  const mine = useMyFacilityBookings();

  const branches = [...new Set(facilities.map((x) => x.branchName))];

  const confirm = async () => {
    if (!chosen) return;
    try {
      const b = await book.mutateAsync({
        resourceId: f.resourceId,
        start: chosen.start,
        end: chosen.end,
        headcount: 2,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toastSuccess(
        toast,
        t("mobile.facilities.booked"),
        t("mobile.facilities.bookedDesc", {
          space: f.name,
          when: `${dayChip(date)} ${hhmm(chosen.start, f.timeZone)}`,
        }),
      );
      setStart(null);
      if (b.orderId) router.push({ pathname: "/orders/[id]", params: { id: b.orderId } });
    } catch (e) {
      toastFailure(toast, t("mobile.facilities.couldntBook"), e);
    }
  };

  return (
    <Screen onRefresh={() => Promise.all([slots.refetch(), mine.refetch()])}>
      <Section title={t("mobile.facilities.space")} pictogram="venue">
        <View className="gap-3">
          {branches.map((b) => (
            <ChoiceGroup key={b} label={b}>
              {facilities
                .filter((x) => x.branchName === b)
                .map((x) => (
                  <ChoiceChip
                    key={x.resourceId}
                    label={x.label.split(" · ").slice(-2).join(" · ")}
                    selected={x.resourceId === f.resourceId}
                    onPress={() => {
                      setFacilityId(x.resourceId);
                      setStart(null);
                    }}
                  />
                ))}
            </ChoiceGroup>
          ))}
          <Text className="font-body text-sm text-muted">
            {f.pricing.peakHourlyMinor !== null
              ? t("mobile.facilities.perHourPeak", {
                  price: formatMoney(money(f.pricing.hourlyMinor, f.pricing.currency)),
                  peakPrice: formatMoney(money(f.pricing.peakHourlyMinor, f.pricing.currency)),
                  windows: f.pricing.peak.map((w) => describePeakT(t, w)).join("; "),
                })
              : t("mobile.facilities.perHour", {
                  price: formatMoney(money(f.pricing.hourlyMinor, f.pricing.currency)),
                })}
          </Text>
        </View>
      </Section>

      <Section title={t("mobile.facilities.when")}>
        <View className="gap-4">
          <ChoiceGroup label={t("mobile.facilities.day")}>
            {days.map((d) => (
              <ChoiceChip
                key={d}
                label={d === today ? t("mobile.facilities.today") : dayChip(d)}
                selected={d === date}
                onPress={() => {
                  setDate(d);
                  setStart(null);
                }}
              />
            ))}
          </ChoiceGroup>
          <ChoiceGroup label={t("mobile.facilities.howLong")}>
            {lengths.map((m) => (
              <ChoiceChip
                key={m}
                label={formatMinutesT(t, m)}
                selected={m === len}
                onPress={() => {
                  setMinutes(m);
                  setStart(null);
                }}
              />
            ))}
          </ChoiceGroup>
          <View className="gap-2">
            <Text className="font-body-semibold text-sm text-foreground">
              {t("mobile.facilities.startTime")}
            </Text>
            {slots.data === undefined ? (
              <ReadState
                query={slots}
                testID="facilities.slots"
                title={t("mobile.queryState.title.facilities")}
                skeleton={
                  <View
                    className="flex-row flex-wrap gap-2"
                    accessibilityLabel={t("mobile.facilities.finding")}
                  >
                    {[0, 1, 2, 3].map((i) => (
                      <Skeleton key={i} className="h-11 w-20 rounded-md" />
                    ))}
                  </View>
                }
              />
            ) : slots.data.length ? (
              <View
                className="flex-row flex-wrap gap-2"
                accessibilityRole="radiogroup"
                accessibilityLabel={t("mobile.facilities.startTime")}
              >
                {slots.data.map((s) => (
                  <ChoiceChip
                    key={s.start}
                    label={hhmm(s.start, f.timeZone)}
                    selected={s.start === start}
                    onPress={() => setStart(s.start)}
                  />
                ))}
              </View>
            ) : (
              <Empty
                compact
                pictogram="venue"
                testID="facilities.slots.empty"
                title={t("mobile.facilities.nothingFree")}
              />
            )}
          </View>
        </View>
      </Section>

      {chosen ? (
        <Card className="gap-3">
          <View className="gap-1">
            <Title>{f.name}</Title>
            <Text className="font-body text-sm text-muted">
              {f.branchName} · {dayChip(date)} · {hhmm(chosen.start, f.timeZone)}–
              {hhmm(chosen.end, f.timeZone)}
            </Text>
          </View>
          <Text className="font-body text-base text-foreground">
            {formatMoney(money(chosen.quote.totalMinor, chosen.quote.currency))}
            <Text className="text-muted">{t("mobile.facilities.vatNote")}</Text>
          </Text>
          <Button
            onPress={() => void confirm()}
            isDisabled={book.isPending || !online}
            className="min-h-11"
            accessibilityLabel={t("mobile.facilities.bookA11y")}
          >
            {book.isPending ? (
              <ButtonSpinner />
            ) : (
              <Button.Label>{t("mobile.facilities.book")}</Button.Label>
            )}
          </Button>
          {!online ? (
            <Text testID="facilities.offline" className="font-body text-sm text-muted">
              {t("mobile.offline.needsConnection")}
            </Text>
          ) : null}
          <Text className="font-body text-xs text-muted">
            {t("mobile.facilities.cancelNote", { hours: f.rules.cancelHours })}
          </Text>
        </Card>
      ) : null}

      <MyBookings query={mine} />
    </Screen>
  );
}

function MyBookings({ query }: { query: ReturnType<typeof useMyFacilityBookings> }) {
  const { t } = useI18n();
  const online = useIsOnline();
  const cancel = useCancelMyFacilityBooking();
  const { toast } = useToast();
  const now = useNow(60_000).toISOString();
  // A failed read must not look like "no bookings": say so, with Try again.
  if (query.data === undefined)
    return (
      <Section title={t("mobile.facilities.yourBookings")}>
        <ReadState
          query={query}
          testID="facilities.mine"
          title={t("mobile.queryState.title.facilities")}
          rows={1}
        />
      </Section>
    );
  const bookings: readonly FacilityBookingView[] = query.data;
  const upcoming = bookings.filter((b) => b.end > now && b.status !== "cancelled");
  if (!upcoming.length) return null;
  const open = (b: FacilityBookingView) =>
    Alert.alert(
      b.label,
      `${dayChip(localDateOf(b.start, b.timeZone))} · ${hhmm(b.start, b.timeZone)}–${hhmm(b.end, b.timeZone)}${
        b.canCancel && !online ? `\n${t("mobile.offline.needsConnection")}` : ""
      }`,
      [
        ...(b.orderId
          ? [
              {
                text: t("mobile.facilities.openOrder"),
                onPress: () =>
                  router.push({ pathname: "/orders/[id]", params: { id: b.orderId! } }),
              },
            ]
          : []),
        ...(b.canCancel && online
          ? [
              {
                text: t("mobile.facilities.cancelBooking"),
                style: "destructive" as const,
                onPress: () =>
                  void cancel.mutateAsync({ bookingId: b.id }).then(
                    () => toastSuccess(toast, t("mobile.facilities.bookingCancelled")),
                    (e: unknown) => toastFailure(toast, t("mobile.facilities.couldntCancel"), e),
                  ),
              },
            ]
          : []),
        { text: t("mobile.ui.close"), style: "cancel" as const },
      ],
    );
  return (
    <Section title={t("mobile.facilities.yourBookings")}>
      <Card className="gap-0 p-0">
        {upcoming.map((b, i) => (
          <PressableScale
            key={b.id}
            testID={`facilities.booking.${b.id}`}
            accessibilityRole="button"
            accessibilityLabel={`${b.label}, ${t(BOOKING_STATUS[b.status])}`}
            accessibilityHint={
              b.canCancel
                ? t("mobile.facilities.optionsHintCancel")
                : t("mobile.facilities.optionsHint")
            }
            onPress={() => open(b)}
            className={`min-h-11 flex-row items-center gap-3 px-4 py-3 ${i > 0 ? "border-t border-border" : ""}`}
          >
            <Icon as={CalendarClock} size={20} color="muted" />
            <View className="flex-1 gap-0.5">
              <Text className="font-body-semibold text-sm text-foreground">{b.label}</Text>
              <Text className="font-body text-xs text-muted">
                {dayChip(localDateOf(b.start, b.timeZone))} · {hhmm(b.start, b.timeZone)}–
                {hhmm(b.end, b.timeZone)}
                {b.orderNumber ? ` · ${b.orderNumber}` : ""}
              </Text>
            </View>
            <Pill
              label={t(BOOKING_STATUS[b.status])}
              tone={
                b.status === "confirmed"
                  ? "success"
                  : b.status === "pending_payment"
                    ? "warning"
                    : "neutral"
              }
            />
          </PressableScale>
        ))}
      </Card>
    </Section>
  );
}
