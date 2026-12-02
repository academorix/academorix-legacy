import { Stack } from "expo-router";

import { useTabHeaderOptions } from "@/src/components/tab-stack/tab-stack";
import { useI18n, useTabTitle } from "@/src/components/i18n/i18n";
import { sheetScreens } from "@/src/functions/sheet-routes.function";

export default function Layout() {
  const tabTitle = useTabTitle();
  const { t } = useI18n();
  return (
    <Stack screenOptions={useTabHeaderOptions()}>
      <Stack.Screen name="athletes" options={{ title: tabTitle("mobile.tab.athletes") }} />
      {sheetScreens(t, [["athlete/[id]", "mobile.staff.athlete.title", [0.6, 0.92]]])}
    </Stack>
  );
}
