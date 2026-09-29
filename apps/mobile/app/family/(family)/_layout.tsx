import { Stack } from "expo-router";

import { ProfileButton, useTabHeaderOptions } from "@/components/tab-stack";
import { useTabTitle } from "@/lib/i18n";

export default function Layout() {
  const tabTitle = useTabTitle();
  return (
    <Stack screenOptions={useTabHeaderOptions()}>
      <Stack.Screen
        name="family"
        options={{ title: tabTitle("mobile.tab.family"), headerRight: () => <ProfileButton /> }}
      />
    </Stack>
  );
}
