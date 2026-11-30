import { Stack } from "expo-router";

import { useProfileToolbar } from "@/src/components/header-toolbar/header-toolbar";
import { useTabHeaderOptions } from "@/src/components/tab-stack/tab-stack";
import { useT, useTabTitle } from "@/src/components/i18n/i18n";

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
