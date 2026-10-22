import { Stack } from "expo-router";

import { useTabHeaderOptions } from "@/components/tab-stack";
import { useI18n, useTabTitle } from "@/lib/i18n";

export default function Layout() {
  const tabTitle = useTabTitle();
  const { t } = useI18n();
  return (
    <Stack screenOptions={useTabHeaderOptions()}>
      <Stack.Screen name="athletes" options={{ title: tabTitle("mobile.tab.athletes") }} />
      <Stack.Screen
        name="athlete/[id]"
        options={{
          title: t("mobile.staff.athlete.title"),
          presentation: "formSheet",
          sheetAllowedDetents: [0.6, 0.92],
          sheetGrabberVisible: true,
          headerShown: false,
        }}
      />
    </Stack>
  );
}
