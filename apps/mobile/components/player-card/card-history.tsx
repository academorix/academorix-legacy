import type { CardHistoryEntry } from "@academorix/domain";
import { ScrollView, Text, View } from "react-native";

import { Eyebrow } from "@/components/ui/typography";
import { transition } from "@/lib/i18n";

import { PlayerCard } from "./player-card";

/**
 * Card versions per season, oldest first, so progress over time is visible. Each thumbnail is
 * the compact card; a season whose card rose a tier carries an "Evolved" label (words, not
 * colour). Hidden until there are two seasons to compare.
 */
export function CardHistory({ entries }: { entries: readonly CardHistoryEntry[] }) {
  if (entries.length < 2) return null;
  return (
    <View className="gap-2">
      <Eyebrow>Card history</Eyebrow>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 12, paddingEnd: 16 }}
        accessibilityLabel={`Card history, ${entries.length} seasons`}
      >
        {entries.map((e) => (
          <View key={e.seasonId} className="w-40 gap-1.5">
            <PlayerCard card={e.card} compact />
            <Text numberOfLines={1} className="font-body-medium text-xs text-foreground">
              {e.seasonName}
            </Text>
            {e.evolved ? (
              <Text className="font-body-semibold text-xs text-muted">
                Evolved · {transition(e.evolved.fromLabel, e.evolved.toLabel)}
              </Text>
            ) : null}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
