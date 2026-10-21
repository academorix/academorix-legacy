import { NativeTabs } from "expo-router/unstable-native-tabs";
import { useThemeColor } from "heroui-native";

import { TAB_ICON } from "@/components/brand/tab-icons";
import { NATIVE_TABS_DIRECTION, useScript, useT } from "@/lib/i18n";
import { nativeTabsLabelStyle } from "@/lib/typography";

/**
 * Staff mode tab set (spec 054 D3): Today · Inbox · Me. Desk, Athletes and Incidents join from
 * `staffTabs()` (lib/staff.ts) as their screens land (REMAINING-TASKS.md 15.10 / 15.50).
 * Presentation only: every action on these screens is decided by the server's own flags.
 */
export default function StaffTabs() {
  const [tint, idle] = useThemeColor(["link", "muted"]);
  const t = useT();
  const script = useScript();
  return (
    <NativeTabs
      // Tab order follows the app language (Arabic: first tab on the right), not the device.
      unstable_nativeProps={NATIVE_TABS_DIRECTION}
      minimizeBehavior="never"
      // iPadOS 18+: the tab bar adapts into a sidebar on a desk iPad.
      sidebarAdaptable
      tintColor={tint}
      iconColor={{ default: idle, selected: tint }}
      labelStyle={nativeTabsLabelStyle(script)}
    >
      <NativeTabs.Trigger name="(today)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.home} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.today")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(inbox)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.notes} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.inbox")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(me)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.person} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.me")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
