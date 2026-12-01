import { useMessageInbox } from "@academorix/api/react";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { useThemeColor } from "heroui-native";

import { TAB_ICON } from "@/src/components/brand/tab-icons";
import { composeAccessory } from "@/src/components/compose-accessory/compose-accessory";
import { NATIVE_TABS_DIRECTION, useScript, useT } from "@/src/components/i18n/i18n";
import { nativeTabsLabelStyle } from "@/src/functions/typography.function";
import { useModuleOn } from "@/src/functions/modules.function";
import { usePersonaTabStory } from "@/src/components/walkthroughs/use-tab-story";

/** Family tab set (Brand System mock d): Home · Schedule · Progress · Payments · Family. */
export default function FamilyTabs() {
  // Spec 053: the focused tab's story, once, after it has settled.
  usePersonaTabStory("family");
  // Active tab: the link role (grass-volt on paper, volt on night); idle: muted.
  const [tint, idle] = useThemeColor(["link", "muted"]);
  const t = useT();
  const script = useScript();
  // The server decides who may compose (row 4.23 bottom accessory, iOS 26+).
  const canCompose = useMessageInbox().data?.canCompose ?? false;
  const invoicesOn = useModuleOn("invoices");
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
      <NativeTabs.Trigger hidden={!invoicesOn} name="(payments)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.payments} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.payments")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(family)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.person} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.family")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
