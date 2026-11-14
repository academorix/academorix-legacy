import { useFlag } from "@academorix/api/react";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Pictogram } from "@/components/brand/pictogram";
import { Icon } from "@/components/ui/icon";
import { useI18n } from "@/lib/i18n";

/**
 * The way into skills challenges (AI scope wave 2): on the coach's Today and on a child's
 * development screen. Renders nothing while `video.skillsChallenges` is off.
 */
export function SkillsLink() {
  const { t } = useI18n();
  const on = useFlag("video.skillsChallenges") === true;
  if (!on) return null;
  return (
    <PressableFeedback
      testID="skills.link"
      accessibilityRole="button"
      accessibilityLabel={t("mobile.skills.linkA11y")}
      onPress={() => router.push("/development/skills")}
      className="flex-row items-center gap-3 rounded-md border border-border bg-surface px-4 py-3"
    >
      <Pictogram name="report" size={24} color="muted" />
      <View className="flex-1 gap-1">
        <Text className="font-body-semibold text-base text-foreground">
          {t("mobile.skills.title")}
        </Text>
        <Text className="font-body text-sm text-muted">{t("mobile.skills.linkSub")}</Text>
      </View>
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </PressableFeedback>
  );
}
