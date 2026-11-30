import { useSession } from "@academorix/oversight-api/react";
import { Redirect } from "expo-router";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { useThemeColor } from "heroui-native";
import { I18nManager } from "react-native";

import { Loading } from "@/src/components/screen/screen";
import { useI18n } from "@/src/components/i18n/i18n";
import { scriptOf } from "@/src/functions/locales.function";
import { tabLabelStyle } from "@/src/functions/typography.function";

/**
 * The tab bar's order follows the app's language, not the phone's: the native bar reads the
 * device language, so with the phone in English and the app in Arabic "Today" would stay on the
 * left. Read once: the direction changes only on a reload.
 */
const TABS_DIRECTION = { direction: I18nManager.isRTL ? "rtl" : "ltr" } as const;

/**
 * The four boards: Today, Academies, the Map and Settings. On an iPad the bar becomes a sidebar
 * (`sidebarAdaptable`), and each board splits into panes from the medium width (OM-M4).
 */
export default function Tabs() {
  const { t, locale } = useI18n();
  const session = useSession();
  const [tint, idle] = useThemeColor(["accent-soft-foreground", "muted"]);
  if (session.isPending) return <Loading label={t("oversight.mobile.loading")} />;
  if (!session.data) return <Redirect href="/sign-in" />;
  return (
    <NativeTabs
      iconColor={{ default: idle, selected: tint }}
      labelStyle={tabLabelStyle(scriptOf(locale))}
      minimizeBehavior="never"
      sidebarAdaptable
      tintColor={tint}
      unstable_nativeProps={TABS_DIRECTION}
    >
      <NativeTabs.Trigger name="today">
        <NativeTabs.Trigger.Icon md="today" sf={{ default: "calendar", selected: "calendar" }} />
        <NativeTabs.Trigger.Label>{t("oversight.mobile.tab.today")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="academies">
        <NativeTabs.Trigger.Icon
          md="school"
          sf={{ default: "building.2", selected: "building.2.fill" }}
        />
        <NativeTabs.Trigger.Label>{t("oversight.mobile.tab.academies")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="map">
        <NativeTabs.Trigger.Icon md="map" sf={{ default: "map", selected: "map.fill" }} />
        <NativeTabs.Trigger.Label>{t("oversight.mobile.tab.map")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="settings">
        <NativeTabs.Trigger.Icon
          md="settings"
          sf={{ default: "gearshape", selected: "gearshape.fill" }}
        />
        <NativeTabs.Trigger.Label>{t("oversight.mobile.tab.settings")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
