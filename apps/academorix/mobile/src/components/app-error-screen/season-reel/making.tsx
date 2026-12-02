import { router, Stack } from "expo-router";
import { Button } from "heroui-native";
import { ActivityIndicator, Text, View } from "react-native";

import { Illustration } from "@/src/components/brand/illustration";
import { Screen } from "@/src/components/ui/screen";
import { Card } from "@/src/components/ui/section";
import { Title } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * "Making the reel" (board frame 3): shown while the server makes it. The steps are what the
 * server does, in order; the family may leave, and a notification (no child's name) says when the
 * reel is ready.
 */
export function SeasonReelMaking({ name, seasonName }: { name: string; seasonName: string }) {
  const { t } = useI18n();
  const steps = [
    t("mobile.seasonReel.making.sessions"),
    t("mobile.seasonReel.making.awards"),
    t("mobile.seasonReel.making.moments"),
    t("mobile.seasonReel.making.together"),
  ];
  return (
    <Screen>
      <Stack.Screen options={{ title: name }} />
      <View testID="seasonReel.making" className="items-center gap-3 pt-4">
        <Illustration name="perf-video" width={160} />
        <Title className="text-center">{t("mobile.seasonReel.making.title")}</Title>
        <Text className="font-body text-sm text-muted">{seasonName}</Text>
      </View>
      <Card className="gap-3">
        {steps.map((label) => (
          <View
            key={label}
            className="flex-row items-center gap-3"
            accessible
            accessibilityLabel={label}
          >
            <ActivityIndicator size="small" accessibilityElementsHidden />
            <Text className="flex-1 font-body text-sm text-foreground">{label}</Text>
          </View>
        ))}
      </Card>
      <Text accessibilityLiveRegion="polite" className="font-body text-sm text-muted">
        {t("mobile.seasonReel.making.leave")}
      </Text>
      <Button variant="secondary" onPress={() => router.back()} testID="seasonReel.making.close">
        <Button.Label className="font-body-semibold">{t("mobile.seasonReel.close")}</Button.Label>
      </Button>
    </Screen>
  );
}
