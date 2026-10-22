import { useTrack } from "@academorix/analytics/native";
import { isApiError } from "@academorix/api";
import { useSetToursAutoplay, useDeviceTours } from "@academorix/api/react";
import * as Haptics from "@/lib/haptics";
import { router } from "expo-router";
import { ListGroup, Switch } from "heroui-native";
import { Alert, View } from "react-native";

import { useToast } from "@/lib/toast";
import { Eyebrow } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";
import { useStories } from "@/walkthroughs/use-stories";

/**
 * Settings → Tours (spec 053 Requirement 8.2): the Autoplay switch, "Replay tours" (the persona's
 * available tab stories) and "Reset all tours". Hidden while the `walkthroughs` flag is off.
 */
export function ToursSettings() {
  const { t } = useI18n();
  const { enabled, reset, replayable } = useStories();
  const tours = useDeviceTours();
  const autoplay = useSetToursAutoplay();
  const track = useTrack();
  const { toast } = useToast();
  if (!enabled) return null;

  const fail = (e: unknown) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    toast.show({
      variant: "danger",
      label: isApiError(e) ? e.message : t("mobile.tours.failed"),
    });
  };

  const confirmReset = () =>
    Alert.alert(t("mobile.tours.reset"), t("mobile.tours.resetBody"), [
      { text: t("mobile.tours.cancel"), style: "cancel" },
      {
        text: t("mobile.tours.resetConfirm"),
        style: "destructive",
        onPress: () =>
          reset.mutate(
            {},
            {
              onSuccess: () => {
                track("tours_reset", { surface: "mobile", scope: "all" });
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                toast.show({ variant: "success", label: t("mobile.tours.resetDone") });
              },
              onError: fail,
            },
          ),
      },
    ]);

  return (
    <View className="gap-3">
      <Eyebrow className="px-1">{t("mobile.tours.title")}</Eyebrow>
      <ListGroup className="rounded-md">
        <ListGroup.Item accessible={false}>
          <ListGroup.ItemContent>
            <ListGroup.ItemTitle className="font-body-semibold">
              {t("setting.tours.autoplay")}
            </ListGroup.ItemTitle>
            <ListGroup.ItemDescription className="font-body">
              {t("setting.tours.autoplay.description")}
            </ListGroup.ItemDescription>
          </ListGroup.ItemContent>
          <ListGroup.ItemSuffix>
            <Switch
              testID="settings.tours.autoplay"
              accessibilityLabel={t("setting.tours.autoplay")}
              isDisabled={autoplay.isPending}
              isSelected={tours.autoplay}
              onSelectedChange={(on) => {
                void Haptics.selectionAsync();
                autoplay.mutate(on, {
                  onSuccess: () =>
                    track("tours_autoplay_changed", { surface: "mobile", enabled: on }),
                  onError: fail,
                });
              }}
            />
          </ListGroup.ItemSuffix>
        </ListGroup.Item>
        {replayable.length ? (
          <ListGroup.Item
            testID="settings.tours.replay"
            accessibilityRole="button"
            accessibilityLabel={t("mobile.tours.replay")}
            accessibilityHint={t("mobile.tours.replayHint")}
            onPress={() => router.push("/tours")}
          >
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">
                {t("mobile.tours.replay")}
              </ListGroup.ItemTitle>
              <ListGroup.ItemDescription className="font-body">
                {t("mobile.tours.replayHint")}
              </ListGroup.ItemDescription>
            </ListGroup.ItemContent>
            <ListGroup.ItemSuffix />
          </ListGroup.Item>
        ) : null}
        <ListGroup.Item
          testID="settings.tours.reset"
          accessibilityRole="button"
          accessibilityLabel={t("mobile.tours.reset")}
          onPress={confirmReset}
        >
          <ListGroup.ItemContent>
            <ListGroup.ItemTitle className="font-body-semibold">
              {t("mobile.tours.reset")}
            </ListGroup.ItemTitle>
          </ListGroup.ItemContent>
        </ListGroup.Item>
      </ListGroup>
    </View>
  );
}
