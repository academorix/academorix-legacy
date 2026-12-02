import { PressableFeedback } from "heroui-native";
import { Text, View } from "react-native";

import { AiMark } from "@/src/components/ui/ai-mark";
import { AiNotForRole } from "@/src/components/ui/ai-not-for-role";
import { FallbackText } from "@/src/components/ui/fallback-text";
import { Pill } from "@/src/components/ui/pill";
import { useI18n } from "@/src/components/i18n/i18n";

import { useAssistant, type AssistantOpenRequest } from "./assistant";

/**
 * An inline Academorix AI entry point: bordered surface, the AI mark, an "AI" pill and a line saying
 * what it drafts. Tapping opens the assistant sheet, which runs this topic on the record (the
 * server reads only what the person may see, never medical or safeguarding data) and shows an
 * editable, AI-labelled draft. Where the server says AI is not for this role, the card is
 * replaced by that one line. Inside a native modal use `AiAssessSuggest`-style inline flows
 * instead — the root sheet would render underneath.
 */
export function AiCard({
  title,
  description,
  descriptionKey,
  topic,
  record,
  className = "",
}: {
  title: string;
  description: string;
  /** The catalogue key `description` came from: drawn marked when it shows the approved English (ACA-3020). */
  descriptionKey?: string;
  topic: string;
  record?: AssistantOpenRequest["record"];
  className?: string;
}) {
  const { t } = useI18n();
  const { open, available, notForRole } = useAssistant();
  if (notForRole) return <AiNotForRole />;
  if (!available) return null;
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={t("mobile.ai.card.label", { title, description })}
      accessibilityHint={t("mobile.ai.opensAssistant")}
      onPress={() => open({ topic, record })}
      className={`flex-row items-start gap-3 rounded-md border border-border bg-surface px-4 py-3 ${className}`}
    >
      <View className="size-8 items-center justify-center rounded-full bg-surface-secondary">
        <AiMark size={16} />
      </View>
      <View className="flex-1 gap-1">
        <View className="flex-row items-center justify-between gap-2">
          <Text numberOfLines={1} className="shrink font-body-semibold text-base text-foreground">
            {title}
          </Text>
          <Pill label={t("mobile.ai.pill")} icon={null} />
        </View>
        <Text className="font-body text-sm text-muted">
          {descriptionKey ? <FallbackText k={descriptionKey} text={description} /> : description}
        </Text>
      </View>
    </PressableFeedback>
  );
}
