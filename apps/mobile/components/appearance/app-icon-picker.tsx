import { useTrack } from "@academorix/analytics/native";
import { isApiError } from "@academorix/api";
import { useEffectiveSettings, useSaveSetting } from "@academorix/api/react";
import { APP_ICON_VARIANTS, type AppIconVariant } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { ListGroup } from "heroui-native";
import { useState } from "react";
import { Platform, Text, View } from "react-native";

import { Pill } from "@/components/ui/pill";
import { Eyebrow } from "@/components/ui/typography";
import { applyAppIcon, appIconNative, readAppliedIcon } from "@/lib/app-icon";
import { secureKV } from "@/lib/appearance";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

/*
 * Settings → Appearance → App icon (spec 057 §3.4, V.10). A tap saves the member's choice and
 * switches the icon; iOS then shows its own confirmation. Hidden when the platform cannot switch
 * icons or the academy locked the icon (the academy offer sheet covers that case).
 * shortcut: text rows, no preview art — the previews arrive with the icon art (V.3).
 */
export function AppIconPicker() {
  const { t } = useI18n();
  const settings = useEffectiveSettings("user");
  const save = useSaveSetting();
  const track = useTrack();
  const { toast } = useToast();
  const [applied, setApplied] = useState<AppIconVariant>(() => readAppliedIcon(secureKV));
  const entry = settings.data?.entries.find((e) => e.key === "appearance.appIcon");
  if (!appIconNative.supported || !entry?.editable) return null;

  const choose = (variant: AppIconVariant) => {
    void Haptics.selectionAsync();
    save.mutate(
      {
        scope: "user",
        key: "appearance.appIcon",
        value: variant,
        expectedVersion: entry.rowVersion,
      },
      {
        onSuccess: async () => {
          await applyAppIcon(secureKV, variant);
          setApplied(variant);
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          track("app_icon_changed", { variant, source: "member" });
        },
        onError: (e) =>
          toast.show({
            variant: "danger",
            label: isApiError(e) ? e.message : t("settings.fw.loadError"),
          }),
      },
    );
  };

  return (
    <View className="gap-3">
      <Eyebrow className="px-1">{t("setting.appearance.appIcon")}</Eyebrow>
      <ListGroup className="rounded-md">
        {APP_ICON_VARIANTS.map((v) => {
          const current = applied === v.id;
          const label = t.dynamic(v.i18n, v.id);
          return (
            <ListGroup.Item
              key={v.id}
              accessibilityLabel={label}
              accessibilityRole="radio"
              accessibilityState={{ selected: current, disabled: save.isPending }}
              disabled={save.isPending}
              onPress={() => {
                if (!current) choose(v.id);
              }}
            >
              <ListGroup.ItemContent>
                <ListGroup.ItemTitle className="font-body-semibold">{label}</ListGroup.ItemTitle>
              </ListGroup.ItemContent>
              <ListGroup.ItemSuffix>
                {/* Current is marked with text, never colour alone. */}
                {current ? <Pill label={t("mobile.appIcon.current")} tone="success" /> : null}
              </ListGroup.ItemSuffix>
            </ListGroup.Item>
          );
        })}
      </ListGroup>
      <Text className="px-1 font-body text-sm text-muted">
        {Platform.OS === "android" ? t("mobile.appIcon.noteAndroid") : t("mobile.appIcon.noteIos")}
      </Text>
    </View>
  );
}
