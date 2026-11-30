/*
 * LoyaltyCardFace and LoyaltyPoints: the shop loyalty card (MobileWalletTickets 10 to 13). The face
 * is the deep academy-tone card (night ground, slanted bars) with the academy, the stamp cells (a
 * check in each earned one) and the words "3 of 8 stamps". When a reward is ready a slanted accent
 * sticker says so, and the reward's name sits under it. `LoyaltyPoints` is the points block: the
 * balance counting up once, the ring toward the next reward filling once and the words that go with
 * it.
 *
 * Props-driven: `LoyaltyFacts` and nothing else, so it can never show a child, a surname, a photo
 * or a date of birth. A reward that is ready is a word and a sticker, never colour alone. Points
 * are a plain count and not money, so counting up is allowed; no money is drawn here.
 */
import { useThemeColor } from "heroui-native";
import { Check } from "lucide-react-native";
import { Text, View } from "react-native";

import { programmeTone } from "@/src/components/brand/programme-tone";
import { CountUp } from "@/src/components/ui/count-up";
import { Icon } from "@/src/components/ui/icon";
import { leanSkew } from "@/src/components/ui/lean";
import { Sticker } from "@/src/components/ui/media-stage";
import { ProgressRing } from "@/src/components/ui/progress-ring";
import { Card } from "@/src/components/ui/section";
import { useI18n, useScript } from "@/src/components/i18n/i18n";
import { arabicTextStyle } from "@/src/functions/typography.function";

import {
  pointsPercent,
  pointsToGo,
  stampCells,
  stampsToGo,
  type LoyaltyFacts,
  type LoyaltyPoints as LoyaltyPointsFacts,
  type LoyaltyStamps,
} from "./loyalty-model";

export function LoyaltyCardFace({ facts, testID }: { facts: LoyaltyFacts; testID: string }) {
  const { t } = useI18n();
  const script = useScript();
  const { poster } = programmeTone(null);
  const stampsLine = facts.stamps
    ? t("mobile.loyalty.card.stampsOf", {
        earned: Math.min(facts.stamps.earned, facts.stamps.goal),
        goal: facts.stamps.goal,
      })
    : null;
  return (
    <View
      testID={testID}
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
      <View className="gap-4 p-5">
        <View className="gap-1 pe-14">
          <Text
            numberOfLines={1}
            className="font-body-semibold text-xs uppercase tracking-wider text-chalk/80"
            style={arabicTextStyle(script)}
            maxFontSizeMultiplier={1.6}
          >
            {t("mobile.loyalty.card.eyebrow")}
          </Text>
          <Text
            numberOfLines={2}
            className="font-heading-bold text-[28px] uppercase leading-[30px] text-chalk"
            style={arabicTextStyle(script, 40)}
            maxFontSizeMultiplier={1.6}
          >
            {facts.academyName}
          </Text>
        </View>
        {facts.stamps ? (
          <View className="gap-2">
            <Stamps stamps={facts.stamps} testID={`${testID}.stamps`} />
            <Text
              testID={`${testID}.stampsLine`}
              className="font-body-semibold text-sm text-chalk"
              style={{ fontVariant: ["tabular-nums"] }}
              maxFontSizeMultiplier={1.6}
            >
              {stampsLine}
            </Text>
          </View>
        ) : null}
        {facts.rewardReady ? (
          <View className="items-start gap-1.5">
            <Sticker testID={`${testID}.ready`} label={t("mobile.loyalty.card.ready")} />
            {facts.rewardTitle ? (
              <Text
                numberOfLines={2}
                className="font-body text-sm text-chalk"
                maxFontSizeMultiplier={1.6}
              >
                {facts.rewardTitle}
              </Text>
            ) : null}
          </View>
        ) : facts.stamps ? (
          <Text className="font-body text-xs text-chalk/80" maxFontSizeMultiplier={1.6}>
            {t("mobile.loyalty.card.toGo", { count: stampsToGo(facts.stamps) })}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** The stamp cells: a filled cell with a check for each stamp earned, an outline for each to go. */
function Stamps({ stamps, testID }: { stamps: LoyaltyStamps; testID: string }) {
  const { t } = useI18n();
  const cells = stampCells(stamps);
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={t("mobile.loyalty.card.stampsA11y", {
        // Never more than the goal in words, as in the cells.
        earned: Math.min(stamps.earned, stamps.goal),
        goal: stamps.goal,
      })}
      className="flex-row flex-wrap gap-2"
    >
      {cells.map((lit, i) => (
        <View
          // The position is the cell's identity: every cell looks the same until it is lit.
          // eslint-disable-next-line react/no-array-index-key
          key={i}
          className={`size-9 items-center justify-center rounded-full border ${
            lit ? "border-accent bg-accent" : "border-chalk/40"
          }`}
        >
          {lit ? <Icon as={Check} size={18} color="accent-foreground" strokeWidth={2.5} /> : null}
        </View>
      ))}
    </View>
  );
}

/** The points block: the balance counting up once and the ring toward the next reward. */
export function LoyaltyPoints({
  points,
  rewardReady,
  testID,
}: {
  points: LoyaltyPointsFacts;
  rewardReady: boolean;
  testID: string;
}) {
  const { t } = useI18n();
  const accent = useThemeColor("accent");
  const toGo = pointsToGo(points);
  return (
    <Card className="flex-row items-center gap-4">
      <ProgressRing
        testID={`${testID}.ring`}
        value={rewardReady ? 100 : pointsPercent(points)}
        color={accent}
        size={64}
        label={t("mobile.loyalty.points.ringLabel")}
        valueHidden={points.nextRewardAt === null}
      />
      <View className="min-w-0 flex-1 gap-0.5">
        <Text className="font-body-semibold text-xs uppercase tracking-wider text-muted">
          {t("mobile.loyalty.points.title")}
        </Text>
        <CountUp testID={`${testID}.balance`} value={points.balance} className="text-4xl" />
        {rewardReady ? (
          <Text className="font-body text-sm text-foreground">
            {t("mobile.loyalty.points.ready")}
          </Text>
        ) : toGo !== null ? (
          <Text className="font-body text-sm text-muted">
            {t("mobile.loyalty.points.toGo", { count: toGo })}
          </Text>
        ) : null}
      </View>
    </Card>
  );
}
