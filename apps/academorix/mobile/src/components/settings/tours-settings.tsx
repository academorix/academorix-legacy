import { useTrack } from "@academorix/analytics/native";
import { useSetToursAutoplay, useDeviceTours } from "@academorix/api/react";
import * as Haptics from "@/src/functions/haptics.function";
import { ListGroup } from "heroui-native";
import { Alert, View } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { useToast } from "@/src/functions/toast.function";
import { Eyebrow } from "@/src/components/ui/typography";
import { NavRow } from "@/src/components/ui/nav-row";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { useI18n } from "@/src/components/i18n/i18n";
import { useStories } from "@/src/components/walkthroughs/use-stories";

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

  const fail = (e: unknown) => toastFailure(toast, t("mobile.tours.failed"), e);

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
        <SwitchRow
          title={t("setting.tours.autoplay")}
          description={t("setting.tours.autoplay.description")}
          switchTestID="settings.tours.autoplay"
          accessibilityLabel={t("setting.tours.autoplay")}
          disabled={autoplay.isPending}
          selected={tours.autoplay}
          onSelectedChange={(on) => {
            void Haptics.selectionAsync();
            autoplay.mutate(on, {
              onSuccess: () => track("tours_autoplay_changed", { surface: "mobile", enabled: on }),
              onError: fail,
            });
          }}
        />
        {replayable.length ? (
          <NavRow
            testID="settings.tours.replay"
            title={t("mobile.tours.replay")}
            description={t("mobile.tours.replayHint")}
            accessibilityLabel={t("mobile.tours.replay")}
            accessibilityHint={t("mobile.tours.replayHint")}
            chevron="heroui"
            href="/tours"
          />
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
