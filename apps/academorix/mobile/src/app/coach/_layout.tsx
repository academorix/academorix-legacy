import { useMessageInbox } from "@academorix/api/react";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { useThemeColor } from "heroui-native";

import { TAB_ICON } from "@/src/components/brand/tab-icons";
import { composeAccessory } from "@/src/components/compose-accessory/compose-accessory";
import { NATIVE_TABS_DIRECTION, useScript, useT } from "@/src/components/i18n/i18n";
import { nativeTabsLabelStyle } from "@/src/functions/typography.function";
import { useModuleOn } from "@/src/functions/modules.function";
import { usePersonaTabStory } from "@/src/components/walkthroughs/use-tab-story";

/**
 * Coach tab set (Brand System mock c): Today · Roster · Notes · Plans · Me. Plans is Coach
 * Studio (module flag). Notes has no read model or endpoint yet (cbc6fc6270:docs/history/REMAINING-TASKS.md), so the tab
 * stays hidden in every environment until a feature backs it — never an empty placeholder.
 */
export default function CoachTabs() {
  // Spec 053: the focused tab's story, once, after it has settled.
  usePersonaTabStory("coach");
  // Active tab: the link role (grass-volt on paper, volt on night); idle: muted.
  const [tint, idle] = useThemeColor(["link", "muted"]);
  const t = useT();
  const script = useScript();
  const studioOn = useModuleOn("studio");
  // The server's answer decides who may compose (row 4.23 bottom accessory, iOS 26+).
  const canCompose = useMessageInbox().data?.canCompose ?? false;
  return (
    <NativeTabs
      // Tab order follows the app language (Arabic: first tab on the right), not the device.
      unstable_nativeProps={NATIVE_TABS_DIRECTION}
      minimizeBehavior="never"
      // iPadOS 18+: tab bar that adapts into a sidebar (no effect on iPhone or Android).
      sidebarAdaptable
      tintColor={tint}
      iconColor={{ default: idle, selected: tint }}
      // Arabic labels in the brand's Arabic face, sized so five fit (src/functions/typography.function.ts).
      labelStyle={nativeTabsLabelStyle(script)}
    >
      {composeAccessory(canCompose)}
      <NativeTabs.Trigger name="(today)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.home} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.today")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(roster)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.roster} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.roster")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger hidden name="(notes)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.notes} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.notes")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      {/* Coach Studio is off in staging / production until it is wired (module flags). */}
      <NativeTabs.Trigger hidden={!studioOn} name="(plans)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.plans} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.plans")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(me)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.person} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.me")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
