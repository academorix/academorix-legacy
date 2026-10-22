import { Stack } from "expo-router";

import { useProfileToolbar } from "@/components/header-toolbar";
import { FONT, useTabHeaderOptions } from "@/components/tab-stack";
import { useTabTitle } from "@/lib/i18n";

export default function Layout() {
  const tabTitle = useTabTitle();
  const profileToolbar = useProfileToolbar();
  return (
    <Stack screenOptions={useTabHeaderOptions()}>
      <Stack.Screen name="goals" options={{ title: tabTitle("mobile.tab.goals") }}>
        {profileToolbar}
      </Stack.Screen>
      {/* A pushed goal: a plain title, not the large brand one. */}
      <Stack.Screen
        name="goal/[id]"
        options={{
          title: "",
          headerLargeTitle: false,
          headerTitleStyle: { fontFamily: FONT.title },
        }}
      />
    </Stack>
  );
}
