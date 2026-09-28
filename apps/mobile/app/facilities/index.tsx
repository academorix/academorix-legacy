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
  BOOKING_STATUS_LABEL,
  describePeak,
  formatMinutes,
  formatMoney,
  localDateOf,
  money,
  utcToLocal,
} from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { router, Stack } from "expo-router";
import { Button, useToast } from "heroui-native";
import { CalendarClock, MapPin } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";

import { ChoiceChip, ChoiceGroup } from "@/components/commerce/choice-chip";
import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { Title } from "@/components/ui/typography";

/**
 * Book a court or lane — for families where the academy opened public booking. Pick a space,
 * a day and a length; free start times come from the server (the same conflict engine the
 * console uses, so a lesson or a closure never shows as free). Booking creates an order to
 * pay from Orders; the family can cancel up to the space's cut-off.
 */
export default function BookFacilityScreen() {
  const q = useBookableFacilities();
  return (
    <>
      <Stack.Screen options={{ title: "Book a court or lane", headerLargeTitle: true }} />
      <QueryState query={q}>
        {(data) =>
          !data.enabled || data.facilities.length === 0 ? (
            <Empty
              icon={MapPin}
              title="Booking isn't open"
              description="Your academy doesn't take court or lane bookings in the app yet. Ask the front desk."
            />
          ) : (
            <Booker facilities={data.facilities} />
          )
        }
      </QueryState>
    </>
  );
}

const hhmm = (iso: string, tz: string) => utcToLocal(iso, tz).slice(11);
const dayChip = (date: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(`${date}T12:00:00Z`),
  );

function Booker({ facilities }: { facilities: readonly PublicFacilityView[] }) {
  const { toast } = useToast();
  const [facilityId, setFacilityId] = useState(facilities[0]!.resourceId);
  const f = facilities.find((x) => x.resourceId === facilityId) ?? facilities[0]!;
  const today = localDateOf(new Date().toISOString(), f.timeZone);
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
        "Booked",
        `${f.name} · ${dayChip(date)} ${hhmm(chosen.start, f.timeZone)} — pay from Orders`,
      );
      setStart(null);
      if (b.orderId) router.push({ pathname: "/orders/[id]", params: { id: b.orderId } });
    } catch (e) {
      toastFailure(toast, "Couldn't book", e);
    }
  };

  return (
    <Screen onRefresh={() => Promise.all([slots.refetch(), mine.refetch()])}>
      <Section title="Space" pictogram="venue">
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
            {formatMoney(money(f.pricing.hourlyMinor, f.pricing.currency))} an hour
            {f.pricing.peakHourlyMinor !== null
              ? ` · ${formatMoney(money(f.pricing.peakHourlyMinor, f.pricing.currency))} at peak (${f.pricing.peak.map(describePeak).join("; ")})`
              : ""}
          </Text>
        </View>
      </Section>

      <Section title="When">
        <View className="gap-4">
          <ChoiceGroup label="Day">
            {days.map((d) => (
              <ChoiceChip
                key={d}
                label={d === today ? "Today" : dayChip(d)}
                selected={d === date}
                onPress={() => {
                  setDate(d);
                  setStart(null);
                }}
              />
            ))}
          </ChoiceGroup>
          <ChoiceGroup label="How long">
            {lengths.map((m) => (
              <ChoiceChip
                key={m}
                label={formatMinutes(m)}
                selected={m === len}
                onPress={() => {
                  setMinutes(m);
                  setStart(null);
                }}
              />
            ))}
          </ChoiceGroup>
          <View className="gap-2">
            <Text className="font-body-semibold text-sm text-foreground">Start time</Text>
            {slots.isLoading ? (
              <Text className="font-body text-sm text-muted">Finding free times…</Text>
            ) : slots.data?.length ? (
              <View
                className="flex-row flex-wrap gap-2"
                accessibilityRole="radiogroup"
                accessibilityLabel="Start time"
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
              <Text className="font-body text-sm text-muted">
                Nothing free that day — try another day or a shorter time.
              </Text>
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
            <Text className="text-muted"> + VAT · paid from Orders</Text>
          </Text>
          <Button
            onPress={() => void confirm()}
            isDisabled={book.isPending}
            accessibilityLabel="Book this time"
          >
            {book.isPending ? <ButtonSpinner /> : <Button.Label>Book</Button.Label>}
          </Button>
          <Text className="font-body text-xs text-muted">
            Free cancellation up to {f.rules.cancelHours} hours before.
          </Text>
        </Card>
      ) : null}

      <MyBookings bookings={mine.data ?? []} />
    </Screen>
  );
}

function MyBookings({ bookings }: { bookings: readonly FacilityBookingView[] }) {
  const cancel = useCancelMyFacilityBooking();
  const { toast } = useToast();
  const now = new Date().toISOString();
  const upcoming = bookings.filter((b) => b.end > now && b.status !== "cancelled");
  if (!upcoming.length) return null;
  const open = (b: FacilityBookingView) =>
    Alert.alert(
      b.label,
      `${dayChip(localDateOf(b.start, b.timeZone))} · ${hhmm(b.start, b.timeZone)}–${hhmm(b.end, b.timeZone)}`,
      [
        ...(b.orderId
          ? [
              {
                text: "Open order",
                onPress: () =>
                  router.push({ pathname: "/orders/[id]", params: { id: b.orderId! } }),
              },
            ]
          : []),
        ...(b.canCancel
          ? [
              {
                text: "Cancel booking",
                style: "destructive" as const,
                onPress: () =>
                  void cancel.mutateAsync({ bookingId: b.id }).then(
                    () => toastSuccess(toast, "Booking cancelled"),
                    (e: unknown) => toastFailure(toast, "Couldn't cancel", e),
                  ),
              },
            ]
          : []),
        { text: "Close", style: "cancel" as const },
      ],
    );
  return (
    <Section title="Your bookings">
      <Card className="gap-0 p-0">
        {upcoming.map((b, i) => (
          <Pressable
            key={b.id}
            accessibilityRole="button"
            accessibilityLabel={`${b.label}, ${BOOKING_STATUS_LABEL[b.status]}`}
            accessibilityHint={b.canCancel ? "Opens options, including cancel" : "Opens options"}
            onPress={() => open(b)}
            className={`flex-row items-center gap-3 px-4 py-3 ${i > 0 ? "border-t border-border" : ""}`}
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
              label={BOOKING_STATUS_LABEL[b.status]}
              tone={
                b.status === "confirmed"
                  ? "success"
                  : b.status === "pending_payment"
                    ? "warning"
                    : "neutral"
              }
            />
          </Pressable>
        ))}
      </Card>
    </Section>
  );
}
