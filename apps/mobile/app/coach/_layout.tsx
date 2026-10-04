import { NativeTabs } from "expo-router/unstable-native-tabs";
import { useThemeColor } from "heroui-native";

import { TAB_ICON } from "@/components/brand/tab-icons";
import { moduleOn } from "@/lib/config";
import { NATIVE_TABS_DIRECTION, useScript, useT } from "@/lib/i18n";
import { nativeTabsLabelStyle } from "@/lib/typography";

/** Coach tab set (Brand System mock c): Today · Roster · Plans · Notes · Me. */
export default function CoachTabs() {
  // Active tab: the link role (grass-volt on paper, volt on night); idle: muted.
  const [tint, idle] = useThemeColor(["link", "muted"]);
  const t = useT();
  const script = useScript();
  return (
    <NativeTabs
      // Tab order follows the app language (Arabic: first tab on the right), not the device.
      unstable_nativeProps={NATIVE_TABS_DIRECTION}
      minimizeBehavior="never"
      // iPadOS 18+: tab bar that adapts into a sidebar (no effect on iPhone or Android).
      sidebarAdaptable
      tintColor={tint}
      iconColor={{ default: idle, selected: tint }}
      // Arabic labels in the brand's Arabic face, sized so five fit (lib/typography.ts).
      labelStyle={nativeTabsLabelStyle(script)}
    >
      <NativeTabs.Trigger name="(today)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.home} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.today")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(roster)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.roster} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.roster")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      {/* Coach Studio is off in staging / production until it is wired (module flags). */}
      <NativeTabs.Trigger hidden={!moduleOn("studio")} name="(plans)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.plans} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.plans")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(notes)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.notes} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.notes")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(me)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.person} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.me")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
