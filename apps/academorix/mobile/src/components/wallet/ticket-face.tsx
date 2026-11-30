/*
 * TicketFace: the front of a trial or event ticket (MobileWalletTickets 1 to 6, 14 to 16). A deep
 * programme-tone card (the same night ground and slanted bars as the membership pass face) with the
 * kind, the title, when and where, and "Admits N". A used ticket says Used with the time; a
 * cancelled one says Cancelled with the reason. The state is words and an icon, never colour alone.
 *
 * Props-driven: it takes `TicketFacts` and nothing else, so it can never show a child, a surname, a
 * photo, a date of birth or medical data: "Admits N" is a count. A ticket has no character and no
 * face on it. No motion of its own: the panel that holds it rises in.
 */
import { Ban, CircleCheck, Users } from "lucide-react-native";
import { Text, View } from "react-native";

import { programmeTone } from "@/src/components/brand/programme-tone";
import { useChalk } from "@/src/components/story/dark";
import { Icon } from "@/src/components/ui/icon";
import { leanSkew } from "@/src/components/ui/lean";
import { longDate, time } from "@/src/functions/format.function";
import { useI18n, useScript } from "@/src/components/i18n/i18n";
import { arabicTextStyle } from "@/src/functions/typography.function";

import {
  TICKET_CANCEL_KEY,
  TICKET_KIND_KEY,
  TICKET_STATE_KEY,
  type TicketFacts,
} from "./ticket-model";

export interface TicketFaceProps {
  facts: TicketFacts;
  testID: string;
}

export function TicketFace({ facts, testID }: TicketFaceProps) {
  const { t } = useI18n();
  const script = useScript();
  const chalk = useChalk();
  const { poster } = programmeTone(facts.sportKey);
  const live = facts.state === "valid";
  const kind = t(TICKET_KIND_KEY[facts.kind]);
  const stateLabel = t(TICKET_STATE_KEY[facts.state]);
  const when = t("mobile.walletTicket.face.when", {
    date: longDate(facts.startsAt),
    time: time(facts.startsAt),
  });
  const admits = t("mobile.walletTicket.face.admits", { count: facts.admits });
  const reason =
    facts.state === "cancelled" ? t(TICKET_CANCEL_KEY[facts.cancelReason ?? "unknown"]) : null;
  const usedLine =
    facts.state === "used" && facts.usedAt
      ? t("mobile.walletTicket.face.usedAt", { time: time(facts.usedAt) })
      : null;
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={t("mobile.walletTicket.face.a11y", {
        kind,
        title: facts.title,
        when,
        admits,
        academy: facts.academyName,
        state: stateLabel,
      })}
      className="overflow-hidden rounded-xl bg-night"
      style={{ borderCurve: "continuous" }}
    >
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className={`absolute inset-0 ${poster}`}
      />
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="absolute inset-0"
      >
        <View
          className="absolute inset-y-0 end-0 w-12 bg-chalk/5"
          style={{ transform: [{ skewX: leanSkew() }] }}
        />
        <View
          className="absolute inset-y-0 end-14 w-3 bg-chalk/10"
          style={{ transform: [{ skewX: leanSkew() }] }}
        />
      </View>
      <View className={`gap-4 p-5 ${live ? "" : "opacity-80"}`}>
        <View className="min-w-0 gap-1 pe-14">
          <Text
            numberOfLines={1}
            className="font-body-semibold text-xs uppercase tracking-wider text-chalk/80"
            style={arabicTextStyle(script)}
            maxFontSizeMultiplier={1.6}
          >
            {kind}
          </Text>
          <Text
            numberOfLines={2}
            className="font-heading-bold text-[28px] uppercase leading-[30px] text-chalk"
            style={arabicTextStyle(script, 40)}
            maxFontSizeMultiplier={1.6}
          >
            {facts.title}
          </Text>
        </View>
        <View className="gap-1">
          <Text
            testID={`${testID}.when`}
            className="font-body-semibold text-sm text-chalk"
            maxFontSizeMultiplier={1.6}
          >
            {when}
          </Text>
          {facts.venue ? (
            <Text
              numberOfLines={2}
              className="font-body text-sm text-chalk/90"
              maxFontSizeMultiplier={1.6}
            >
              {facts.venue}
            </Text>
          ) : null}
        </View>
        <View className="flex-row items-end justify-between gap-3">
          <View className="min-w-0 flex-1 gap-1">
            <View className="flex-row items-center gap-1.5 self-start rounded-full bg-chalk/15 px-3 py-1.5">
              <Icon as={Users} size={14} rawColor={chalk} />
              <Text
                testID={`${testID}.admits`}
                className="font-body-semibold text-sm text-chalk"
                style={{ fontVariant: ["tabular-nums"] }}
                maxFontSizeMultiplier={1.4}
              >
                {admits}
              </Text>
            </View>
            <Text
              numberOfLines={1}
              className="font-body text-xs text-chalk/80"
              maxFontSizeMultiplier={1.6}
            >
              {facts.academyName}
            </Text>
          </View>
          {live ? null : (
            <View className="flex-row items-center gap-1 rounded-full bg-chalk px-2.5 py-1">
              <Icon
                as={facts.state === "used" ? CircleCheck : Ban}
                size={12}
                color={facts.state === "used" ? "foreground" : "danger"}
              />
              <Text
                testID={`${testID}.state`}
                className="font-body-semibold text-xs text-night"
                maxFontSizeMultiplier={1.4}
              >
                {stateLabel}
              </Text>
            </View>
          )}
        </View>
        {reason || usedLine ? (
          <Text
            testID={`${testID}.note`}
            className="font-body text-sm text-chalk"
            maxFontSizeMultiplier={1.6}
          >
            {reason ?? usedLine}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
