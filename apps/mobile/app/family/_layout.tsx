import { NativeTabs } from "expo-router/unstable-native-tabs";
import { useThemeColor } from "heroui-native";

import { TAB_ICON } from "@/components/brand/tab-icons";

/** Family tab set (Brand System mock d): Home · Schedule · Progress · Payments · Family. */
export default function FamilyTabs() {
  // Active tab: the link role (grass-volt on paper, volt on night); idle: muted.
  const [tint, idle] = useThemeColor(["link", "muted"]);
  return (
    <NativeTabs minimizeBehavior="never" tintColor={tint} iconColor={{ default: idle, selected: tint }}>
      <NativeTabs.Trigger name="(home)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.home} renderingMode="template" />
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(schedule)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.schedule} renderingMode="template" />
        <NativeTabs.Trigger.Label>Schedule</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(progress)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.progress} renderingMode="template" />
        <NativeTabs.Trigger.Label>Progress</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(payments)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.payments} renderingMode="template" />
        <NativeTabs.Trigger.Label>Payments</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(family)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.person} renderingMode="template" />
        <NativeTabs.Trigger.Label>Family</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
