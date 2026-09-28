import { Stack } from "expo-router";

import { ProfileButton, useTabHeaderOptions } from "@/components/tab-stack";

export default function Layout() {
  return (
    <Stack screenOptions={useTabHeaderOptions()}>
      <Stack.Screen name="family" options={{ title: "FAMILY", headerRight: () => <ProfileButton /> }} />
    </Stack>
  );
}
