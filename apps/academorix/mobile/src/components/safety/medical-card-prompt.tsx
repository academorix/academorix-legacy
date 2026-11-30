import { useMedicalCardPrompts, usePostponeMedicalCardPrompt } from "@academorix/api/react";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { Text, View } from "react-native";

import { Card, Section } from "@/src/components/ui/section";
import { moduleOn } from "@/src/functions/config.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

import { toastFailure } from "@/src/components/commerce/feedback";

/**
 * J3 — the first-sign-in prompt on the family home: a guardian of an imported child enters or
 * confirms the medical card themselves (no import carries it). One row per child, "Add details"
 * opens the card editor, "Later" brings the prompt back in a week. Hidden where the medical
 * records module is off; never shows a card value; not cached. Renders nothing when none is due.
 */
export function MedicalCardPromptEntry() {
  const { t } = useI18n();
  const on = moduleOn("medicalRecords");
  const q = useMedicalCardPrompts({ enabled: on });
  const later = usePostponeMedicalCardPrompt();
  const { toast } = useToast();
  const prompts = on ? (q.data?.prompts ?? []) : [];
  if (prompts.length === 0) return null;
  return (
    <Section title={t("mobile.safety.cardPrompt.title")} pictogram="report">
      <View className="gap-2">
        {prompts.map((p) => (
          <Card key={p.athleteId} className="gap-3">
            <View className="gap-0.5">
              <Text className="font-body-semibold text-base text-foreground">{p.athleteName}</Text>
              <Text className="font-body text-sm text-muted">
                {p.reason === "reminder"
                  ? t("mobile.safety.cardPrompt.reminder")
                  : t("mobile.safety.cardPrompt.body")}
              </Text>
            </View>
            <View className="flex-row gap-2">
              <Button
                size="sm"
                onPress={() =>
                  router.push({
                    pathname: "/safety/medical-edit",
                    params: { athleteId: p.athleteId },
                  })
                }
                accessibilityLabel={t("mobile.safety.cardPrompt.addA11y", { name: p.athleteName })}
              >
                <Button.Label className="font-body-semibold">
                  {t("mobile.safety.cardPrompt.add")}
                </Button.Label>
              </Button>
              <Button
                size="sm"
                variant="secondary"
                isDisabled={later.isPending}
                onPress={() =>
                  later.mutate(
                    { athleteId: p.athleteId },
                    {
                      onSuccess: () => {
                        void Haptics.selectionAsync();
                        toast.show({
                          variant: "success",
                          label: t("mobile.safety.cardPrompt.laterDone"),
                        });
                      },
                      onError: (e) => {
                        toastFailure(toast, t("mobile.feedback.wentWrong"), e);
                      },
                    },
                  )
                }
                accessibilityLabel={t("mobile.safety.cardPrompt.laterA11y", {
                  name: p.athleteName,
                })}
              >
                <Button.Label className="font-body-semibold">
                  {t("mobile.safety.cardPrompt.later")}
                </Button.Label>
              </Button>
            </View>
          </Card>
        ))}
      </View>
    </Section>
  );
}
