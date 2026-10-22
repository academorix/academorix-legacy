import { Stack } from "expo-router";

import { useProfileToolbar } from "@/components/header-toolbar";
import { useTabHeaderOptions } from "@/components/tab-stack";
import { useTabTitle } from "@/lib/i18n";

export default function Layout() {
  const tabTitle = useTabTitle();
  const profileToolbar = useProfileToolbar();
  return (
    <Stack screenOptions={useTabHeaderOptions()}>
      <Stack.Screen name="plans" options={{ title: tabTitle("mobile.tab.plans") }}>
        {profileToolbar}
      </Stack.Screen>
    </Stack>
  );
}
