import { Stack } from "expo-router";

import { useTabHeaderOptions } from "@/src/components/tab-stack/tab-stack";
import { useI18n, useTabTitle } from "@/src/components/i18n/i18n";
import { sheetScreens } from "@/src/functions/sheet-routes.function";

/** Desk tab stack (spec 054 wave 2): the board, pickup, walk-in lookup, take payment, register. */
export default function Layout() {
  const tabTitle = useTabTitle();
  const { t } = useI18n();
  return (
    <Stack screenOptions={useTabHeaderOptions()}>
      <Stack.Screen name="index" options={{ title: tabTitle("mobile.tab.desk") }} />
      <Stack.Screen
        name="pickup"
        options={{ title: t("mobile.desk.pickup.title"), headerLargeTitle: false }}
      />
      <Stack.Screen
        name="walk-in"
        options={{ title: t("mobile.desk.walkIn.title"), headerLargeTitle: false }}
      />
      {sheetScreens(t, [
        ["payment", "mobile.desk.payment.title", [0.7, 1], "small"],
        ["register", "mobile.desk.register.title", [0.8, 1], "small"],
      ])}
    </Stack>
  );
}
