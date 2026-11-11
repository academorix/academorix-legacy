import { useAcceptCommunityRules, useCommunityHome } from "@academorix/api/react";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { Text, View, ScrollView } from "react-native";

import { ModerationContact } from "@/components/community/contact";
import { errorText } from "@/components/safety/labels";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { QueryState } from "@/components/ui/screen";
import { Title } from "@/components/ui/typography";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";
import { useToast } from "@/lib/toast";

import type { AcademorixMessageKey } from "@/lib/message";

const RULES: readonly AcademorixMessageKey[] = [
  "mobile.community.rules.kind",
  "mobile.community.rules.consent",
  "mobile.community.rules.noPrivate",
  "mobile.community.rules.report",
  "mobile.community.rules.moderators",
];

/** The community rules, shown before a member's first post or comment. */
export default function RulesSheet() {
  const { t } = useI18n();
  const { toast } = useToast();
  const home = useCommunityHome();
  const accept = useAcceptCommunityRules();
  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-4 px-5 pb-10 pt-6">
      <Title>{t("mobile.community.rules.title")}</Title>
      <QueryState query={home}>
        {(h) => (
          <View className="gap-4">
            <Text className="font-body text-sm text-muted">
              {t("mobile.community.rules.intro")}
            </Text>
            <View className="gap-3">
              {RULES.map((k, i) => (
                <View key={k} className="flex-row items-start gap-3">
                  <Text className="w-6 font-body-bold text-base text-foreground">{i + 1}.</Text>
                  <Text className="flex-1 font-body text-base text-foreground">{t(k)}</Text>
                </View>
              ))}
            </View>
            <ModerationContact />
            <Button
              size="lg"
              isDisabled={accept.isPending}
              testID="community.rules.accept"
              accessibilityLabel={t("mobile.community.rules.accept")}
              onPress={() =>
                accept
                  .mutateAsync({ version: h.rulesVersion })
                  .then(() => {
                    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                    router.back();
                  })
                  .catch((e: unknown) => {
                    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                    toast.show({ variant: "danger", label: errorText(t, e) });
                  })
              }
            >
              {accept.isPending ? <ButtonSpinner /> : null}
              <Button.Label className="font-body-semibold">
                {t("mobile.community.rules.accept")}
              </Button.Label>
            </Button>
            <Button variant="ghost" onPress={() => router.back()}>
              <Button.Label className="font-body-semibold">
                {t("mobile.community.notNow")}
              </Button.Label>
            </Button>
          </View>
        )}
      </QueryState>
    </ScrollView>
  );
}
