import { Stack } from "expo-router";

import { useProfileToolbar } from "@/components/header-toolbar";
import { useTabHeaderOptions } from "@/components/tab-stack";
import { useTabTitle } from "@/lib/i18n";

export default function Layout() {
  const tabTitle = useTabTitle();
  const profileToolbar = useProfileToolbar();
  return (
    <Stack screenOptions={useTabHeaderOptions()}>
      <Stack.Screen name="schedule" options={{ title: tabTitle("mobile.tab.schedule") }}>
        {profileToolbar}
      </Stack.Screen>
    </Stack>
  );
}
