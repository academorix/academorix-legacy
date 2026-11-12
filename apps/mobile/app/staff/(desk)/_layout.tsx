import { Stack } from "expo-router";

import { useTabHeaderOptions } from "@/components/tab-stack";
import { useI18n, useTabTitle } from "@/lib/i18n";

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
      <Stack.Screen
        name="payment"
        options={{
          title: t("mobile.desk.payment.title"),
          presentation: "formSheet",
          sheetAllowedDetents: [0.7, 1],
          sheetGrabberVisible: true,
          headerLargeTitle: false,
        }}
      />
      <Stack.Screen
        name="register"
        options={{
          title: t("mobile.desk.register.title"),
          presentation: "formSheet",
          sheetAllowedDetents: [0.8, 1],
          sheetGrabberVisible: true,
          headerLargeTitle: false,
        }}
      />
    </Stack>
  );
}
