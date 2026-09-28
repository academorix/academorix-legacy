import { Stack } from "expo-router";

import { ProfileButton, useTabHeaderOptions } from "@/components/tab-stack";

export default function Layout() {
  return (
    <Stack screenOptions={useTabHeaderOptions()}>
      <Stack.Screen name="plans" options={{ title: "PLANS", headerRight: () => <ProfileButton /> }} />
    </Stack>
  );
}
