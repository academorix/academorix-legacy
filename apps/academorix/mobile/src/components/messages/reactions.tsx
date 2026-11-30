/*
 * Reactions under a message bubble (row MSG-1). One small chip per emoji with its count. Colour is
 * never the only signal: the caller's own reaction also carries a check mark and is spoken in words
 * ("You reacted."), and the count is a figure. A chip toggles the caller's own reaction of that
 * emoji (`reactToMessage` with `on`); the server's own bounds (at most three per member) come back
 * as the toast. Counts and `mine` are the server's summary, never recomputed here.
 */
import type { ReactionSummary } from "@academorix/domain";
import { Check } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";
import { useI18n } from "@/src/components/i18n/i18n";

/** The emoji offered from the message menu: one tap each. The server accepts any single emoji. */
export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "🙏", "👏"] as const;

export function ReactionRow({
  messageId,
  reactions,
  onToggle,
  disabled = false,
  disabledReason,
}: {
  messageId: string;
  reactions: readonly ReactionSummary[];
  /** Flip the caller's reaction of this emoji: `on` is the state it should become. */
  onToggle: (emoji: string, on: boolean) => void;
  /** Offline: the chips show, a press only says why not. */
  disabled?: boolean;
  disabledReason?: string | undefined;
}) {
  const { t: tr } = useI18n();
  const shown = reactions.filter((r) => r.count > 0);
  if (!shown.length) return null;
  return (
    <View
      testID={`messages.reactions.${messageId}`}
      accessibilityRole="toolbar"
      accessibilityLabel={tr("mobile.messages.reactionsLabel")}
      className="flex-row flex-wrap gap-1.5"
    >
      {shown.map((r) => (
        <PressableScale
          key={r.emoji}
          testID={`messages.reaction.${messageId}.${r.emoji}`}
          accessibilityRole="button"
          accessibilityLabel={`${tr("mobile.messages.reactionLabel", { emoji: r.emoji, count: r.count })}${r.mine ? `. ${tr("mobile.messages.reactionMine")}` : ""}`}
          accessibilityHint={
            r.mine
              ? tr("mobile.messages.reactionRemoveHint")
              : tr("mobile.messages.reactionAddHint")
          }
          accessibilityState={{ selected: r.mine }}
          hitSlop={6}
          disabled={disabled}
          {...(disabledReason ? { disabledReason } : {})}
          onPress={() => onToggle(r.emoji, !r.mine)}
          className={`h-8 flex-row items-center gap-1 rounded-full border px-2.5 ${r.mine ? "border-accent bg-accent-soft" : "border-border bg-surface"}`}
        >
          <Text className="text-sm" maxFontSizeMultiplier={1.3}>
            {r.emoji}
          </Text>
          <Text
            className={`font-body-semibold text-xs ${r.mine ? "text-foreground" : "text-muted"}`}
            style={{ fontVariant: ["tabular-nums"] }}
            maxFontSizeMultiplier={1.3}
          >
            {String(r.count)}
          </Text>
          {r.mine ? <Icon as={Check} size={12} color="foreground" /> : null}
        </PressableScale>
      ))}
    </View>
  );
}
