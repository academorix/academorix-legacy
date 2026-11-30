import { Stack } from "expo-router";

import { NeedsActionList, useNeedsAction } from "@/src/components/staff/needs-action-list";
import { Screen } from "@/src/components/ui/screen";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useI18n } from "@/src/components/i18n/i18n";

/** Inbox · Needs action (spec 054 D6): approvals + submitted expenses waiting on the caller. */
export default function NeedsActionScreen() {
  const { t } = useI18n();
  const data = useNeedsAction();
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.staff.needsAction.title") }} />
      <Screen onRefresh={() => data.refetch()} testID="staffNeedsAction.screen">
        <ToneGlow testID="staffNeedsAction.glow" />
        <NeedsActionList data={data} />
      </Screen>
    </>
  );
}
