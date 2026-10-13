import { PressableFeedback } from "heroui-native";
import { Languages, Sparkles } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { useI18n } from "@/lib/i18n";

import { useAssistant } from "./assistant";

/**
 * Academorix AI in a conversation: "Summarise thread" and "Translate into my language". Each
 * opens the assistant sheet, which drafts it from the thread (members only — the server
 * refuses anyone reading it as oversight). Only the thread's id and subject leave the screen.
 */
export function ThreadAiActions({ threadId, subject }: { threadId: string; subject: string }) {
  const { t } = useI18n();
  const { open, available } = useAssistant();
  if (!available) return null;
  const record = { kind: "thread" as const, id: threadId, label: subject };
  const action = (label: string, icon: typeof Sparkles, topic: string) => (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={t("mobile.ai.card.actionLabel", { label })}
      accessibilityHint={t("mobile.ai.opensAssistant")}
      onPress={() => open({ topic, record })}
      className="flex-1 flex-row items-center justify-center gap-2 rounded-md border border-border bg-surface px-3 py-2.5"
    >
      <Icon as={icon} size={16} color="muted" />
      <Text numberOfLines={1} className="shrink font-body-semibold text-sm text-foreground">
        {label}
      </Text>
    </PressableFeedback>
  );
  return (
    <View className="gap-2">
      <View className="flex-row items-center gap-2 px-1">
        <Icon as={Sparkles} size={14} color="muted" />
        <Text className="font-body text-xs text-muted">{t("mobile.ai.name")}</Text>
        <Pill label={t("mobile.ai.pill")} icon={null} />
      </View>
      <View className="flex-row gap-2">
        {action(t("mobile.ai.thread.summarise"), Sparkles, "family.thread-summary")}
        {action(t("mobile.ai.thread.translateMine"), Languages, "family.translate")}
      </View>
    </View>
  );
}
