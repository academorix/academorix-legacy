import { Text, View } from "react-native";

import { useI18n } from "@/src/components/i18n/i18n";

import { AiMark } from "./ai-mark";

/**
 * The AI draft label (apps/academorix/docs/src/internal/standards/ui.md, "Academorix AI", point 7): under anything Academorix
 * AI wrote for a person to send or save — "AI draft · check before sending" — with the mark at
 * caption size and, when metered, the credits it used. Muted words; never a warning colour.
 */
export function AiDraftLabel({ credits }: { credits?: number }) {
  const { t } = useI18n();
  const text = t("ai.draftLabel.text");
  const used = credits !== undefined ? t("ai.draftLabel.credits", { count: credits }) : null;
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={used ? `${text}, ${used}` : text}
      className="flex-row flex-wrap items-center gap-1.5"
    >
      <AiMark size={12} />
      <Text className="font-body text-xs text-muted">{text}</Text>
      {used ? (
        <>
          <View className="size-1 rounded-full bg-muted" />
          <Text className="font-body text-xs text-muted">{used}</Text>
        </>
      ) : null}
    </View>
  );
}
