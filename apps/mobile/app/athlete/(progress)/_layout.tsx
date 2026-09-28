import { Stack } from "expo-router";

import { ProfileButton, useTabHeaderOptions } from "@/components/tab-stack";

export default function Layout() {
  return (
    <Stack screenOptions={useTabHeaderOptions()}>
      <Stack.Screen name="progress" options={{ title: "PROGRESS", headerRight: () => <ProfileButton /> }} />
    </Stack>
  );
}
