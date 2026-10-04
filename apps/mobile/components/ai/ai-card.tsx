import { PressableFeedback } from "heroui-native";
import { Sparkles } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { useI18n } from "@/lib/i18n";

import { useAssistant, type AssistantOpenRequest } from "./assistant";

/**
 * A quiet inline Academorix AI entry point: bordered surface, ✨, a "Coming soon" pill and a
 * line saying what it will do. Tapping opens the assistant sheet on this topic — it never
 * produces or writes text itself. Inside a native modal (where the root sheet would render
 * underneath) use `inline`: tapping then expands a coming-soon note in place.
 */
export function AiCard({
  title,
  description,
  topic,
  record,
  inline = false,
  className = "",
}: {
  title: string;
  description: string;
  topic: string;
  record?: AssistantOpenRequest["record"];
  /** Expand a coming-soon note in place instead of opening the sheet. */
  inline?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const { open, available } = useAssistant();
  const [expanded, setExpanded] = useState(false);
  if (!available) return null;
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={t("mobile.ai.card.label", { title, description })}
      accessibilityHint={inline ? undefined : t("mobile.ai.opensAssistant")}
      accessibilityState={inline ? { expanded } : undefined}
      onPress={() => (inline ? setExpanded((e) => !e) : open({ topic, record }))}
      className={`flex-row items-start gap-3 rounded-md border border-border bg-surface px-4 py-3 ${className}`}
    >
      <View className="size-8 items-center justify-center rounded-full bg-surface-secondary">
        <Icon as={Sparkles} size={16} color="muted" />
      </View>
      <View className="flex-1 gap-1">
        <View className="flex-row items-center justify-between gap-2">
          <Text numberOfLines={1} className="shrink font-body-semibold text-base text-foreground">
            {title}
          </Text>
          <Pill label={t("common.comingSoon")} icon={null} />
        </View>
        <Text className="font-body text-sm text-muted">{description}</Text>
        {inline && expanded ? (
          <Text accessibilityLiveRegion="polite" className="font-body text-sm text-foreground">
            {t("mobile.ai.card.inlineNote")}
          </Text>
        ) : null}
      </View>
    </PressableFeedback>
  );
}
