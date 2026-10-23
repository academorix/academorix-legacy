import { Stack } from "expo-router";

import { useTabHeaderOptions } from "@/components/tab-stack";
import { useTabTitle } from "@/lib/i18n";

export default function Layout() {
  const tabTitle = useTabTitle();
  return (
    <Stack screenOptions={useTabHeaderOptions()}>
      <Stack.Screen name="incidents" options={{ title: tabTitle("mobile.tab.incidents") }} />
    </Stack>
  );
}
