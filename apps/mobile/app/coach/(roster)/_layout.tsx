import { Stack } from "expo-router";

import { ProfileButton, useTabHeaderOptions } from "@/components/tab-stack";

export default function Layout() {
  return (
    <Stack screenOptions={useTabHeaderOptions()}>
      <Stack.Screen name="roster" options={{ title: "ROSTER", headerRight: () => <ProfileButton /> }} />
    </Stack>
  );
}
