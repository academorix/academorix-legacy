import { useMessageInbox } from "@academorix/api/react";
import { useCan } from "@academorix/tenancy";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { useThemeColor } from "heroui-native";

import { TAB_ICON } from "@/src/components/brand/tab-icons";
import { composeAccessory } from "@/src/components/compose-accessory/compose-accessory";
import { useNeedsAction } from "@/src/components/staff/needs-action-list";
import { NATIVE_TABS_DIRECTION, useScript, useT } from "@/src/components/i18n/i18n";
import { useModuleOn } from "@/src/functions/modules.function";
import { needsActionBadge } from "@/src/functions/needs-action.function";
import { useQueueStatus } from "@/src/components/queue-runtime/queue-runtime";
import { useSignedIn } from "@/src/components/session/session";
import { staffTabs, workspaceProfiles } from "@/src/functions/staff.function";
import { nativeTabsLabelStyle } from "@/src/functions/typography.function";

/**
 * Staff mode tab set (spec 054 D3; Brand System board order): Today · Inbox · Athletes · Incidents · Me, each shown when
 * `staffTabs()` (src/functions/staff.function.ts) picks it for the caller's Workspace Profiles. Desk (spec 054 wave 2)
 * carries a badge with the desk check-ins the server refused; Inbox carries the one badge to watch (D6): the requests
 * waiting under Needs action. Presentation only: the server decides every action.
 */
export default function StaffTabs() {
  const [tint, idle] = useThemeColor(["link", "muted"]);
  const t = useT();
  const script = useScript();
  const { me } = useSignedIn();
  const canCompose = useMessageInbox().data?.canCompose ?? false;
  // Desk check-ins the server refused: the Desk tab's badge (spec 054 D8).
  const deskConflicts = useQueueStatus("desk.checkIn").conflicts;
  // Requests waiting for a decision (approvals + submitted expenses the server lists for this
  // member): the Inbox tab's badge (spec 054 D6). Same queries as the Inbox, so one cache entry.
  const needs = useNeedsAction();
  const waiting = needsActionBadge(needs.loading ? 0 : needs.items.length);
  // Hooks, not callbacks: `staffTabs` asks only these two, so both are read up front.
  const clearance = useCan("medical.clearance.manage");
  const modules = {
    frontDesk: useModuleOn("frontDesk"),
    athletes: useModuleOn("athletes"),
    incidents: useModuleOn("incidents"),
  };
  const tabs = staffTabs(
    workspaceProfiles(me),
    (permission) => permission === "medical.clearance.manage" && clearance,
    (key) => modules[key as keyof typeof modules] ?? false,
  );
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
        <NativeTabs.Trigger.Badge hidden={waiting === null}>
          {waiting ?? ""}
        </NativeTabs.Trigger.Badge>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger hidden={!tabs.includes("desk")} name="(desk)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.roster} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.desk")}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Badge hidden={deskConflicts === 0}>
          {String(deskConflicts)}
        </NativeTabs.Trigger.Badge>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger hidden={!tabs.includes("athletes")} name="(athletes)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.roster} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.athletes")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger hidden={!tabs.includes("incidents")} name="(incidents)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.notes} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.incidents")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(me)">
        <NativeTabs.Trigger.Icon src={TAB_ICON.person} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("mobile.tab.me")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      {composeAccessory(canCompose)}
    </NativeTabs>
  );
}
