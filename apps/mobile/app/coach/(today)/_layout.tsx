import { Stack } from "expo-router";

import { HOME_SCREEN_OPTIONS, useTabHeaderOptions } from "@/components/tab-stack";
import { useTabTitle } from "@/lib/i18n";

export default function Layout() {
  const tabTitle = useTabTitle();
  return (
    <Stack screenOptions={useTabHeaderOptions()}>
      <Stack.Screen name="index" options={HOME_SCREEN_OPTIONS} />
      <Stack.Screen name="schedule" options={{ title: tabTitle("mobile.tab.week") }} />
    </Stack>
  );
}
