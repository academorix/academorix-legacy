import { aiThinkingMotion } from "@academorix/brand/ai-states";
import { Text, View } from "react-native";

import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";

import { AiMark } from "./ai-mark";

/**
 * Academorix AI is thinking (apps/academorix/docs/src/internal/standards/ui.md, "Academorix AI", point 8): the AI mark with its
 * bars sprinting one after another, and the words ("Thinking…" by default), so the state never
 * rests on motion alone. Still under reduced motion. Announced politely once.
 */
export function AiThinking({ label }: { label?: string }) {
  const { t } = useI18n();
  const motion = aiThinkingMotion(useReducedMotion());
  const words = label ?? t("ai.status.thinking");
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={words}
      accessibilityLiveRegion="polite"
      className="flex-row items-center gap-1.5"
    >
      <AiMark size={16} working={motion === "sprint"} />
      <Text className="font-body text-sm text-muted">{words}</Text>
    </View>
  );
}
