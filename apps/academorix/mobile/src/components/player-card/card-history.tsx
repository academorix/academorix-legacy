import type { CardHistoryEntry } from "@academorix/domain";
import { ScrollView, Text, View } from "react-native";

import { Eyebrow } from "@/src/components/ui/typography";
import { PLAYER_TIER_KEY } from "@/src/functions/domain-labels.function";
import { transition, useI18n } from "@/src/components/i18n/i18n";

import { PlayerCard } from "./player-card";

/**
 * Card versions per season, oldest first, so progress over time is visible. Each thumbnail is
 * the compact card; a season whose card rose a tier carries an "Evolved" label (words, not
 * colour). Hidden until there are two seasons to compare.
 */
export function CardHistory({ entries }: { entries: readonly CardHistoryEntry[] }) {
  const { t } = useI18n();
  if (entries.length < 2) return null;
  return (
    <View className="gap-2">
      <Eyebrow>{t("mobile.playerCard.history")}</Eyebrow>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 12, paddingEnd: 16 }}
        accessibilityLabel={t("mobile.playerCard.historyA11y", { count: entries.length })}
      >
        {entries.map((e) => (
          <View key={e.seasonId} className="w-40 gap-1.5">
            <PlayerCard card={e.card} compact />
            <Text numberOfLines={1} className="font-body-medium text-xs text-foreground">
              {e.seasonName}
            </Text>
            {e.evolved ? (
              <Text className="font-body-semibold text-xs text-muted">
                {t("mobile.playerCard.evolved", {
                  change: transition(
                    t(PLAYER_TIER_KEY[e.evolved.from]),
                    t(PLAYER_TIER_KEY[e.evolved.to]),
                  ),
                })}
              </Text>
            ) : null}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
