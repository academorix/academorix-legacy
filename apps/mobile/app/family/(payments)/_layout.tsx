import { Stack } from "expo-router";

import { ProfileButton, useTabHeaderOptions } from "@/components/tab-stack";

export default function Layout() {
  return (
    <Stack screenOptions={useTabHeaderOptions()}>
      <Stack.Screen name="payments" options={{ title: "PAYMENTS", headerRight: () => <ProfileButton /> }} />
    </Stack>
  );
}
