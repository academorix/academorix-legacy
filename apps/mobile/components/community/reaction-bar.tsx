import type { CommunityReactionSummary } from "@academorix/domain";
import { Button } from "heroui-native";
import { SmilePlus } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { useI18n } from "@/lib/i18n";

/**
 * Quick reactions first (with their counts), then any other emoji people used, then "more" for the
 * emoji picker. Mine is outlined and announced as selected, not only tinted. Nobody's name is shown.
 */
export function ReactionBar({
  reactions,
  quick,
  canReact,
  onReact,
  onMore,
  testID,
}: {
  reactions: readonly CommunityReactionSummary[];
  quick: readonly string[];
  canReact: boolean;
  onReact: (emoji: string) => void;
  onMore: () => void;
  testID: string;
}) {
  const { t } = useI18n();
  const byEmoji = new Map(reactions.map((r) => [r.emoji, r]));
  const others = reactions.filter((r) => !quick.includes(r.emoji) && r.count > 0);
  const shown = [
    ...quick.map((e) => byEmoji.get(e) ?? { emoji: e, count: 0, mine: false }),
    ...others,
  ];
  return (
    <View className="flex-row flex-wrap items-center gap-1.5">
      {shown.map((r) => (
        <Button
          key={r.emoji}
          size="sm"
          variant={r.mine ? "secondary" : "ghost"}
          isDisabled={!canReact}
          testID={`${testID}.react.${r.emoji}`}
          accessibilityRole="button"
          accessibilityState={{ selected: r.mine, disabled: !canReact }}
          accessibilityLabel={
            r.mine
              ? t("mobile.community.react.remove", { emoji: r.emoji, count: r.count })
              : t("mobile.community.react.add", { emoji: r.emoji, count: r.count })
          }
          className={`min-w-10 rounded-full border px-2.5 ${r.mine ? "border-foreground" : "border-border"}`}
          onPress={() => onReact(r.emoji)}
        >
          <Text className="text-base">{r.emoji}</Text>
          {r.count > 0 ? (
            <Text className={`text-sm text-foreground ${r.mine ? "font-body-bold" : "font-body"}`}>
              {r.count}
            </Text>
          ) : null}
        </Button>
      ))}
      <Button
        size="sm"
        variant="ghost"
        isIconOnly
        isDisabled={!canReact}
        testID={`${testID}.react.more`}
        accessibilityLabel={t("mobile.community.react.more")}
        className="rounded-full border border-border"
        onPress={onMore}
      >
        <Icon as={SmilePlus} size={18} color="muted" />
      </Button>
    </View>
  );
}
