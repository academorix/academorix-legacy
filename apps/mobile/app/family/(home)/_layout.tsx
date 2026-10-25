import { Stack } from "expo-router";

import { HOME_SCREEN_OPTIONS, homeScreenLayout, useTabHeaderOptions } from "@/components/tab-stack";

export default function Layout() {
  return (
    <Stack screenOptions={useTabHeaderOptions()} screenLayout={homeScreenLayout}>
      <Stack.Screen name="index" options={HOME_SCREEN_OPTIONS} />
    </Stack>
  );
}
