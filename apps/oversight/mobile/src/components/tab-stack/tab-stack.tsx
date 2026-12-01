import { Stack } from "expo-router";
import { useThemeColor } from "heroui-native";

import { useI18n } from "@/src/components/i18n/i18n";
import { scriptOf } from "@/src/functions/locales.function";
import { scriptFonts } from "@/src/functions/typography.function";

export type Board = "today" | "academies" | "map" | "settings";

const TITLE = {
  today: "oversight.mobile.tab.today",
  academies: "oversight.mobile.tab.academies",
  map: "oversight.mobile.tab.map",
  settings: "oversight.mobile.tab.settings",
} as const;

/**
 * A board's stack: the native large title (AGENTS.md rule 7) in the brand's title face for the
 * script, collapsing as the list scrolls. The map has no large title: the map is the screen.
 */
export function TabStack({ board }: { board: Board }) {
  const { t, locale } = useI18n();
  const background = useThemeColor("background");
  const fonts = scriptFonts(scriptOf(locale));
  // Page titles are upper case in the brand; Arabic has no case.
  const title = t(TITLE[board]).toLocaleUpperCase(locale);
  return (
    <Stack
      screenOptions={{
        // The map is the screen: no header over it (its controls float under the status bar).
        headerShown: board !== "map",
        headerLargeTitle: true,
        headerLargeTitleShadowVisible: false,
        headerShadowVisible: false,
        headerLargeTitleStyle: { fontFamily: fonts.largeTitle },
        headerTitleStyle: { fontFamily: fonts.title },
        headerStyle: { backgroundColor: background },
        contentStyle: { backgroundColor: background },
      }}
    >
      <Stack.Screen name="index" options={{ title }} />
    </Stack>
  );
}
