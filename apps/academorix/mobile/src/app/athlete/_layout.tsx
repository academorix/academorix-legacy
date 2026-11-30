import { useMessageInbox } from "@academorix/api/react";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { useThemeColor } from "heroui-native";

import { TAB_ICON } from "@/src/components/brand/tab-icons";
import { composeAccessory } from "@/src/components/compose-accessory/compose-accessory";
import { NATIVE_TABS_DIRECTION, useScript, useT } from "@/src/components/i18n/i18n";
import { nativeTabsLabelStyle } from "@/src/functions/typography.function";
import { useModuleOn } from "@/src/functions/modules.function";
import { usePersonaTabStory } from "@/src/components/walkthroughs/use-tab-story";

/** Athlete tab set (Brand System mock e): Home · Schedule · Progress · Goals · Me. */
export default function AthleteTabs() {
  // Spec 053: the focused tab's story, once, after it has settled.
  usePersonaTabStory("athlete");
  // Active tab: the link role (grass-volt on paper, volt on night); idle: muted.
  const [tint, idle] = useThemeColor(["link", "muted"]);
  const t = useT();
  const script = useScript();
  // The server decides who may compose (row 4.23 bottom accessory, iOS 26+).
  const canCompose = useMessageInbox().data?.canCompose ?? false;
  const goalsOn = useModuleOn("goals");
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
      <NativeTabs.Trigger name="(home)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.home} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.home")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(schedule)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.schedule} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.schedule")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(progress)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.progress} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.progress")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger hidden={!goalsOn} name="(goals)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.notes} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.goals")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(me)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.person} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.me")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
