import { Stack } from "expo-router";

import { HOME_SCREEN_OPTIONS, useTabHeaderOptions } from "@/components/tab-stack";

export default function Layout() {
  return (
    <Stack screenOptions={useTabHeaderOptions()}>
      <Stack.Screen name="index" options={HOME_SCREEN_OPTIONS} />
      <Stack.Screen name="schedule" options={{ title: "WEEK" }} />
    </Stack>
  );
}
