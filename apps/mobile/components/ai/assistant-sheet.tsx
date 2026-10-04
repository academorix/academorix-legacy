import * as Haptics from "expo-haptics";
import { BottomSheet, Button, PressableFeedback } from "heroui-native";
import { Bell, Check, Eye, Lock, MessageCircleQuestion, Sparkles } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Eyebrow } from "@/components/ui/typography";
import { capabilities, suggestedPrompts, type AssistantContext } from "@/lib/assistant-context";
import { useI18n } from "@/lib/i18n";

/**
 * The assistant sheet. Coming soon: the engine isn't built, so a tapped prompt is shown as
 * "Not answered yet" — never a made-up answer. The context chip shows what the assistant would
 * be looking at; private screens say so and offer nothing.
 */
export function AssistantSheet({
  isOpen,
  onOpenChange,
  context,
  notified,
  onNotify,
  queued,
  onQueue,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  context: AssistantContext;
  notified: boolean;
  onNotify: () => void;
  /** The prompt last tapped (reset each time the sheet opens). */
  queued: string | null;
  onQueue: (prompt: string) => void;
}) {
  const { t } = useI18n();
  const prompts = suggestedPrompts(t, context);
  const can = capabilities(t, context.persona);

  return (
    <BottomSheet isOpen={isOpen} onOpenChange={onOpenChange}>
      <BottomSheet.Portal>
        <BottomSheet.Overlay />
        <BottomSheet.Content>
          <View className="gap-5 pb-6">
            <View className="flex-row items-center justify-between gap-3">
              <View className="flex-1 flex-row items-center gap-2">
                <Icon as={Sparkles} size={20} color="foreground" />
                <BottomSheet.Title className="font-heading-semibold text-xl">
                  {t("mobile.ai.name")}
                </BottomSheet.Title>
                <Pill label={t("common.comingSoon")} icon={null} />
              </View>
              <BottomSheet.Close />
            </View>

            {/* Context chip: what the assistant would be looking at. */}
            <View
              accessible
              accessibilityLabel={t("mobile.ai.sheet.lookingAt", { screen: context.screen.label })}
              className="flex-row items-center gap-2 self-start rounded-full border border-border px-3 py-1.5"
            >
              <Icon as={context.private ? Lock : Eye} size={14} color="muted" />
              <Text className="font-body text-sm text-muted">
                {t("mobile.ai.sheet.lookingAtPrefix")}{" "}
                <Text className="font-body-semibold text-foreground">{context.screen.label}</Text>
              </Text>
            </View>

            {context.private ? (
              <Text className="font-body text-sm text-muted">
                {t("mobile.ai.sheet.privateScreen")}
              </Text>
            ) : (
              <View className="gap-2">
                <Eyebrow>{t("mobile.ai.sheet.tryAsking")}</Eyebrow>
                {prompts.map((p) => {
                  const isQueued = queued === p;
                  return (
                    <PressableFeedback
                      key={p}
                      accessibilityRole="button"
                      accessibilityLabel={t("mobile.ai.sheet.promptLabel", { prompt: p })}
                      accessibilityState={{ selected: isQueued }}
                      onPress={() => {
                        void Haptics.selectionAsync();
                        onQueue(p);
                      }}
                      className="gap-2 rounded-md border border-border bg-surface px-4 py-3"
                    >
                      <View className="flex-row items-center gap-3">
                        <Icon as={MessageCircleQuestion} size={18} color="muted" />
                        <Text className="flex-1 font-body text-base text-foreground">{p}</Text>
                      </View>
                      {isQueued ? (
                        <View className="gap-1.5">
                          <Pill label={t("mobile.ai.sheet.notAnswered")} tone="info" />
                          <Text className="font-body text-sm text-muted">
                            {t("mobile.ai.sheet.noAnswerNote")}
                          </Text>
                        </View>
                      ) : null}
                    </PressableFeedback>
                  );
                })}
              </View>
            )}

            <View className="gap-2">
              <Eyebrow>{t("mobile.ai.sheet.ableTo")}</Eyebrow>
              {can.map((c) => (
                <View key={c} className="flex-row items-start gap-2">
                  <View className="pt-0.5">
                    <Icon as={Check} size={14} color="muted" />
                  </View>
                  <Text className="flex-1 font-body text-sm text-foreground">{c}</Text>
                </View>
              ))}
              <Text className="pt-1 font-body text-xs text-muted">
                {t("mobile.ai.sheet.draftsNote")}
              </Text>
            </View>

            {notified ? (
              <View
                accessibilityLiveRegion="polite"
                className="flex-row items-center gap-2 rounded-md bg-surface-secondary px-4 py-3"
              >
                <Icon as={Check} size={16} color="foreground" />
                <Text className="font-body-semibold text-sm text-foreground">
                  {t("mobile.ai.sheet.notifyConfirmed")}
                </Text>
              </View>
            ) : (
              <Button
                variant="secondary"
                accessibilityLabel={t("mobile.ai.sheet.notifyLabel")}
                onPress={() => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  onNotify();
                }}
              >
                <Icon as={Bell} size={16} />
                <Button.Label className="font-body-semibold">
                  {t("mobile.ai.sheet.notify")}
                </Button.Label>
              </Button>
            )}
          </View>
        </BottomSheet.Content>
      </BottomSheet.Portal>
    </BottomSheet>
  );
}
