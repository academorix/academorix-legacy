import { Stack } from "expo-router";

import { useProfileToolbar } from "@/components/header-toolbar";
import { useTabHeaderOptions } from "@/components/tab-stack";
import { useT, useTabTitle } from "@/lib/i18n";

export default function Layout() {
  const tabTitle = useTabTitle();
  const t = useT();
  const profileToolbar = useProfileToolbar();
  return (
    <Stack screenOptions={useTabHeaderOptions()}>
      <Stack.Screen name="me" options={{ title: tabTitle("mobile.tab.me") }}>
        {profileToolbar}
      </Stack.Screen>
      {/* Me › Website profile (board CoachConsent): the member's own answer, and the academy's ask. */}
      <Stack.Screen
        name="website-profile"
        options={{ title: t("mobile.websiteProfile.title"), headerLargeTitle: true }}
      />
    </Stack>
  );
}
