import type { ChildEntitlements, EntitlementReservation } from "@academorix/api";
import { useEvent, useMyEntitlements } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { router } from "expo-router";
import { CalendarClock, ChevronRight } from "lucide-react-native";
import { Fragment } from "react";
import { PressableFeedback } from "heroui-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Card, Section } from "@/src/components/ui/section";
import { DisplayNum, Eyebrow } from "@/src/components/ui/typography";
import { dayLabel, shortDate, time } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";

export const SOURCE_KEY: Record<
  ChildEntitlements["lots"][number]["source"] | "payg",
  AcademorixMessageKey
> = {
  allowance: "mobile.wallet.units.source.allowance",
  pack: "mobile.wallet.units.source.pack",
  make_up: "mobile.wallet.units.source.makeUp",
  carryover: "mobile.wallet.units.source.carryover",
  trial: "mobile.wallet.units.source.trial",
  adjustment: "mobile.wallet.units.source.adjustment",
  exception: "mobile.wallet.units.source.exception",
  payg: "mobile.wallet.units.source.payg",
};

const KIND_KEY: Record<ChildEntitlements["history"][number]["kind"], AcademorixMessageKey> = {
  grant: "mobile.wallet.units.kind.grant",
  reserve: "mobile.wallet.units.kind.reserve",
  release: "mobile.wallet.units.kind.release",
  consume: "mobile.wallet.units.kind.consume",
  consume_direct: "mobile.wallet.units.kind.consume",
  forfeit: "mobile.wallet.units.kind.forfeit",
  expire: "mobile.wallet.units.kind.expire",
  reverse: "mobile.wallet.units.kind.reverse",
  adjust: "mobile.wallet.units.kind.adjust",
  exception: "mobile.wallet.units.kind.exception",
};

const Divider = () => <View className="mx-4 h-px bg-border" />;

/**
 * Spec 058 E.23 — the wallet's session units, one card per child the caller pays for: this
 * cycle's allowance, the lots (soonest expiry first), bookings holding units with their cancel
 * deadline, and the unit history. Renders nothing for an academy that sells no session units.
 */
export function SessionUnits() {
  const { t } = useI18n();
  const q = useMyEntitlements();
  const children = q.data ?? [];
  if (children.length === 0) return null;
  return (
    <>
      {children.map((c) => (
        <Section
          key={c.athleteId}
          title={t("mobile.wallet.units.section", { name: c.athleteName })}
        >
          <Card className="gap-1">
            <Eyebrow>
              {c.thisCycle
                ? t("mobile.wallet.units.thisCycle")
                : t("mobile.wallet.units.available")}
            </Eyebrow>
            <DisplayNum
              className="text-4xl leading-[40px]"
              accessibilityLabel={
                c.thisCycle
                  ? t("mobile.wallet.units.cycleLabel", {
                      left: c.thisCycle.available,
                      included: c.thisCycle.included,
                    })
                  : t("mobile.wallet.units.availableLabel", { count: c.available })
              }
            >
              {c.thisCycle ? `${c.thisCycle.available} / ${c.thisCycle.included}` : c.available}
            </DisplayNum>
            {c.thisCycle ? (
              <Text className="font-body-medium text-sm text-muted">
                {t("mobile.wallet.units.cycleDetail", {
                  used: c.thisCycle.used,
                  reserved: c.thisCycle.reserved,
                })}
                {c.thisCycle.cycleEnd
                  ? ` · ${t("mobile.wallet.units.renews", { date: shortDate(c.thisCycle.cycleEnd) })}`
                  : ""}
              </Text>
            ) : null}
            {c.thisCycle && c.available !== c.thisCycle.available ? (
              <Text className="font-body text-xs text-muted">
                {t("mobile.wallet.units.availableAll", { count: c.available })}
              </Text>
            ) : null}
          </Card>

          {c.reservations.length > 0 ? (
            <Card className="p-0">
              {c.reservations.map((r, i) => (
                <Fragment key={r.bookingId}>
                  {i > 0 ? <Divider /> : null}
                  <ReservationRow r={r} />
                </Fragment>
              ))}
            </Card>
          ) : null}

          {c.lots.length > 0 ? (
            <Card className="p-0">
              {c.lots.map((l, i) => {
                const done = l.isExpired || l.available === 0;
                const state = l.isExpired
                  ? { label: t("mobile.labels.state.expired"), tone: "danger" as const }
                  : l.expiringSoon
                    ? { label: t("mobile.wallet.stateExpiringSoon"), tone: "warning" as const }
                    : null;
                const expiry = l.expiresOn
                  ? t(l.isExpired ? "mobile.wallet.expiredOn" : "mobile.wallet.expiresOnShort", {
                      date: shortDate(l.expiresOn),
                    })
                  : t("mobile.wallet.neverExpires");
                return (
                  <Fragment key={l.id}>
                    {i > 0 ? <Divider /> : null}
                    <View
                      accessible
                      accessibilityLabel={t("mobile.wallet.units.lotLabel", {
                        source: t(SOURCE_KEY[l.source]),
                        left: l.available,
                        units: l.units,
                        reserved: l.reserved,
                        expiry,
                        state: state?.label ?? "",
                      })}
                      className="flex-row items-center gap-3 px-4 py-3"
                    >
                      <View className="flex-1 gap-0.5">
                        <Text className="font-body-semibold text-base text-foreground">
                          {t(SOURCE_KEY[l.source])}
                        </Text>
                        <Text className="font-body text-xs text-muted">
                          {expiry}
                          {l.reserved > 0
                            ? ` · ${t("mobile.wallet.units.reservedShort", { count: l.reserved })}`
                            : ""}
                        </Text>
                      </View>
                      <View className="items-end gap-1">
                        <Text
                          className={`font-heading-semibold text-base ${done ? "text-muted line-through" : "text-foreground"}`}
                          style={{ fontVariant: ["tabular-nums"] }}
                        >
                          {t("mobile.wallet.units.ofUnits", { left: l.available, units: l.units })}
                        </Text>
                        {state ? <Pill label={state.label} tone={state.tone} /> : null}
                      </View>
                    </View>
                  </Fragment>
                );
              })}
            </Card>
          ) : null}

          {c.history.length > 0 ? (
            <Card className="p-0">
              {c.history.map((h, i) => {
                const sign = h.availableChange > 0 ? "+" : h.availableChange < 0 ? "−" : "";
                const amount = Math.abs(h.availableChange) || h.units;
                return (
                  <Fragment key={h.id}>
                    {i > 0 ? <Divider /> : null}
                    <View
                      accessible
                      accessibilityLabel={t("mobile.wallet.units.entryLabel", {
                        kind: t(KIND_KEY[h.kind]),
                        direction:
                          h.availableChange > 0 ? "plus" : h.availableChange < 0 ? "minus" : "none",
                        count: amount,
                        date: shortDate(h.at),
                      })}
                      className="flex-row items-center gap-3 px-4 py-3"
                    >
                      <Text className="flex-1 font-body text-sm text-foreground">
                        {t(KIND_KEY[h.kind])} · {shortDate(h.at)}
                      </Text>
                      <Text
                        className={`font-body-semibold text-sm ${sign === "+" ? "text-success" : "text-foreground"}`}
                        style={{ fontVariant: ["tabular-nums"] }}
                      >
                        {sign}
                        {t("mobile.wallet.units.count", { count: amount })}
                      </Text>
                    </View>
                  </Fragment>
                );
              })}
            </Card>
          ) : null}
        </Section>
      ))}
    </>
  );
}

/** A booking holding units: the session (title + time from scheduling) and its cancel deadline. */
function ReservationRow({ r }: { r: EntitlementReservation }) {
  const { t } = useI18n();
  const e = useEvent(r.sessionId).data?.event;
  const title = e?.title ?? t("mobile.wallet.units.session");
  const when = e ? `${dayLabel(e.startsAt)} · ${time(e.startsAt)}` : "";
  const paid = r.amount
    ? formatMoney(r.amount)
    : t("mobile.wallet.units.count", { count: r.units });
  const deadline = t("mobile.wallet.units.cancelBy", {
    date: `${dayLabel(r.cancelDeadline)} ${time(r.cancelDeadline)}`,
  });
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={t("mobile.wallet.units.reservationLabel", {
        title,
        when,
        paid,
        source: t(SOURCE_KEY[r.source]),
        deadline,
      })}
      onPress={() => router.push({ pathname: "/events/[id]", params: { id: r.sessionId } })}
      className="flex-row items-center gap-3 px-4 py-3"
    >
      <PressableFeedback.Highlight />
      <View className="size-10 items-center justify-center rounded-lg bg-surface-secondary">
        <Icon as={CalendarClock} size={18} color="muted" />
      </View>
      <View className="flex-1 gap-0.5">
        <Text numberOfLines={1} className="font-body-semibold text-base text-foreground">
          {title}
        </Text>
        <Text className="font-body text-xs text-muted">
          {when ? `${when} · ` : ""}
          {paid} · {t(SOURCE_KEY[r.source])}
        </Text>
        <Text className="font-body text-xs text-muted">{deadline}</Text>
      </View>
      <Icon as={ChevronRight} mirror size={16} color="muted" />
    </PressableFeedback>
  );
}
