import { useLocalSearchParams } from "expo-router";
import { ScrollView, Text, View } from "react-native";

import { CountUp } from "@/src/components/ui/count-up";
import { Rise } from "@/src/components/ui/rise";
import { Body, Title } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";
import { verticalScrollProps } from "@/src/functions/scroll.function";

/*
 * Reaction counts (a small sheet): each emoji with how many members used it, the number counting up
 * once. The server never says who reacted, so there are no names here (and the sheet says so), and
 * the counts come from the list the member just saw.
 */
export default function ReactionCounts() {
  const { t } = useI18n();
  const { summary } = useLocalSearchParams<{ summary?: string }>();
  let rows: [string, number][] = [];
  try {
    const parsed: unknown = JSON.parse(summary ?? "[]");
    if (Array.isArray(parsed))
      rows = parsed.filter(
        (r): r is [string, number] =>
          Array.isArray(r) && typeof r[0] === "string" && typeof r[1] === "number",
      );
  } catch {
    rows = [];
  }
  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-3 px-5 pb-10 pt-6">
      <Title>{t("mobile.community.reactions.title")}</Title>
      <Body className="text-sm text-muted" testID="community.reactions.note">
        {t("mobile.community.reactions.noNames")}
      </Body>
      {rows.map(([emoji, count], i) => (
        <Rise key={emoji} index={i}>
          <View
            testID={`community.reactions.${emoji}`}
            accessible
            accessibilityLabel={t("mobile.community.reactions.row", { emoji, count })}
            className="min-h-14 flex-row items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3"
          >
            <Text className="text-3xl" importantForAccessibility="no-hide-descendants">
              {emoji}
            </Text>
            <View className="flex-1 items-end">
              <CountUp value={count} className="text-3xl" />
            </View>
          </View>
        </Rise>
      ))}
    </ScrollView>
  );
}
