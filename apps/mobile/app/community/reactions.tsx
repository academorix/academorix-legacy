import { useLocalSearchParams } from "expo-router";
import { ScrollView, Text, View } from "react-native";

import { Title } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";

/*
 * Reaction counts (a small sheet): each emoji with how many members used it. The server never says
 * who reacted, so there are no names here, and the counts come from the list the member just saw.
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
      {rows.map(([emoji, count]) => (
        <View
          key={emoji}
          testID={`community.reactions.${emoji}`}
          accessible
          accessibilityLabel={t("mobile.community.reactions.row", { emoji, count })}
          className="flex-row items-center gap-3 rounded-md bg-surface-secondary px-4 py-3"
        >
          <Text className="text-2xl">{emoji}</Text>
          <Text className="flex-1 font-body-semibold text-base text-foreground">{count}</Text>
        </View>
      ))}
    </ScrollView>
  );
}
