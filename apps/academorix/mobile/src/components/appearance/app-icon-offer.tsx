import { useTrack } from "@academorix/analytics/native";
import { useEffectiveSettings } from "@academorix/api/react";
import { isAppIconVariant, type AppIconVariant } from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import * as Haptics from "@/src/functions/haptics.function";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { useEffect, useRef } from "react";
import { AppState, Platform, Text, View } from "react-native";

import { Title } from "@/src/components/ui/typography";
import {
  appIconNative,
  appIconOffer,
  applyAppIcon,
  dismissAppIconOffer,
  flushPendingAppIcon,
  readCurrentIcon,
  readDismissedOffers,
} from "@/src/functions/app-icon.function";
import { secureKV } from "@/src/functions/appearance.function";
import { useI18n } from "@/src/components/i18n/i18n";

/*
 * The academy icon offer (spec 057 §3.4, V.11). When the academy's icon is the effective value
 * and differs from the one on the home screen, the app asks in a form sheet; nothing changes
 * without a tap, so the iOS alert always follows a deliberate action. A dismissed offer is not
 * shown again for that variant. The settings query refetches on foreground and on an academy
 * switch, which re-runs the check: this watcher asks for it on every return to the foreground
 * and when the active academy changes. A choice waiting for the background (Android) is applied
 * when the app leaves the foreground.
 */
export function AppIconOfferWatcher() {
  const settings = useEffectiveSettings("user");
  const { tenant } = useTenant();
  const tenantId = tenant?.id;
  const refetch = settings.refetch;
  const entry = settings.data?.entries.find((e) => e.key === "appearance.appIcon");
  const offered = useRef<AppIconVariant | null>(null);
  const offer = appIconOffer(
    entry,
    readCurrentIcon(secureKV),
    readDismissedOffers(secureKV),
    appIconNative.supported,
  );

  // Foreground: the academy may have changed its default while the app was away.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void refetch();
      else if (Platform.OS === "android") void flushPendingAppIcon(secureKV).catch(() => undefined);
    });
    return () => sub.remove();
  }, [refetch]);

  // Academy switch: the new academy's default is offered with the same sheet.
  // (Not on first mount: the settings read that mounted this already runs.)
  const lastTenant = useRef(tenantId);
  useEffect(() => {
    if (lastTenant.current === tenantId) return;
    lastTenant.current = tenantId;
    if (tenantId) void refetch();
  }, [tenantId, refetch]);

  useEffect(() => {
    // Once per variant per launch; a dismissal is remembered on the device.
    if (!offer || offered.current === offer) return;
    offered.current = offer;
    const timer = setTimeout(
      () => router.push({ pathname: "/app-icon-offer", params: { variant: offer } }),
      800,
    );
    return () => clearTimeout(timer);
  }, [offer]);

  return null;
}

/** The sheet's content: "<Academy> uses a new app icon. Use it? · Keep current". */
export function AppIconOffer({ variant }: { variant: string | undefined }) {
  const { t } = useI18n();
  const track = useTrack();
  const { branding } = useTenant();
  if (!isAppIconVariant(variant)) return null;
  const academy = branding?.name ?? t("mobile.appIcon.offerAcademyFallback");

  const accept = async () => {
    await applyAppIcon(secureKV, variant, undefined, Platform.OS === "android");
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    track("app_icon_changed", { variant, source: "academy_offer" });
    router.back();
  };
  const keep = () => {
    dismissAppIconOffer(secureKV, variant);
    router.back();
  };

  return (
    <View className="flex-1 gap-4 bg-background px-6 pt-8">
      <Title>{t("mobile.appIcon.offerTitle", { academy })}</Title>
      <Text className="font-body text-base text-muted">{t("mobile.appIcon.offerBody")}</Text>
      <Button size="lg" onPress={() => void accept()}>
        <Button.Label className="font-body-semibold">{t("mobile.appIcon.offerUse")}</Button.Label>
      </Button>
      <Button size="lg" variant="ghost" onPress={keep}>
        <Button.Label className="font-body-semibold">{t("mobile.appIcon.offerKeep")}</Button.Label>
      </Button>
    </View>
  );
}
