import "../global.css";

import { OversightApiProvider } from "@academorix/oversight-api/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, type Theme } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { HeroUINativeProvider, useThemeColor, type HeroUINativeConfig } from "heroui-native";
import { useEffect, useMemo, type ReactNode } from "react";
import { I18nManager, useColorScheme } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";

import { StepUpHost } from "@/components/step-up-host";
import { api } from "@/lib/api";
import { DataLayerProvider } from "@/lib/data/provider";
import { AppI18n, applyStoredDirection, useI18n } from "@/lib/i18n";
import { queryClient } from "@/lib/query";
import { APP_FONTS, scriptFonts } from "@/lib/typography";
import { scriptOf } from "@/lib/locales";

void SplashScreen.preventAutoHideAsync();

// React Native fixes left-to-right or right-to-left at launch: match the saved language before
// the first render (it reloads at once, behind the splash screen, when they differ).
applyStoredDirection();

const heroConfig: HeroUINativeConfig = {
  // HeroUI's own parts (a chevron, a switch's travel) follow the running layout direction.
  isRTL: I18nManager.isRTL,
  textProps: { maxFontSizeMultiplier: 2 },
  devInfo: { stylingPrinciples: false },
};

function RootStack() {
  const { t, locale } = useI18n();
  const dark = useColorScheme() === "dark";
  const [foreground, background, border, accent, danger] = useThemeColor([
    "foreground",
    "background",
    "border",
    "accent",
    "danger",
  ]);
  // The native stacks and tabs paint their containers from the navigation theme: without one it is
  // React Navigation's light default, which shows behind transitions and sheets in dark mode.
  const navTheme = useMemo<Theme>(
    () => ({
      ...(dark ? DarkTheme : DefaultTheme),
      dark,
      colors: {
        primary: accent,
        background,
        card: background,
        text: foreground,
        border,
        notification: danger,
      },
    }),
    [dark, accent, background, foreground, border, danger],
  );
  const fonts = scriptFonts(scriptOf(locale));
  return (
    <ThemeProvider value={navTheme}>
      {/* expo-status-bar: `style` is the bar's scheme, not a style object. */}
      {/* oxlint-disable-next-line react/style-prop-object */}
      <StatusBar style="auto" />
      <Stack
        screenOptions={{
          headerTitleStyle: { fontFamily: fonts.title },
          headerBackButtonDisplayMode: "minimal",
          contentStyle: { backgroundColor: background },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="sign-in" options={{ headerShown: false, animation: "fade" }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false, animation: "fade" }} />
        <Stack.Screen
          name="academy/[id]"
          options={{ title: t("oversight.mobile.record.academyTitle") }}
        />
        <Stack.Screen
          name="visit/[id]"
          options={{ title: t("oversight.mobile.record.visitTitle") }}
        />
        <Stack.Screen name="work/[id]" options={{ title: t("oversight.mobile.work.title") }} />
        {(["work/item", "work/finding", "work/note", "work/close"] as const).map((name) => (
          <Stack.Screen
            key={name}
            name={name}
            options={{
              presentation: "formSheet",
              sheetAllowedDetents: [1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
        ))}
        <Stack.Screen name="outbox" options={{ title: t("oversight.mobile.outbox.title") }} />
        <Stack.Screen name="approvals" options={{ title: t("oversight.approvals.title") }} />
        <Stack.Screen
          name="approval/[id]"
          options={{ title: t("oversight.mobile.approvals.recordTitle") }}
        />
        <Stack.Screen name="alerts" options={{ title: t("oversight.mobile.alerts.title") }} />
        <Stack.Screen
          name="alert/[id]"
          options={{ title: t("oversight.mobile.alerts.recordTitle") }}
        />
        {(["approval/decide", "alert/dismiss", "step-up"] as const).map((name) => (
          <Stack.Screen
            key={name}
            name={name}
            options={{
              presentation: "formSheet",
              sheetAllowedDetents: [1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
        ))}
        <Stack.Screen
          name="language"
          options={{
            presentation: "formSheet",
            sheetAllowedDetents: [1],
            sheetGrabberVisible: true,
            headerShown: false,
          }}
        />
      </Stack>
      <StepUpHost />
    </ThemeProvider>
  );
}

/** The data layer of the signed-in official, in the app's language (the words of a push). */
function PhoneData({ children }: { children: ReactNode }) {
  const { locale } = useI18n();
  return <DataLayerProvider locale={locale}>{children}</DataLayerProvider>;
}

export default function RootLayout() {
  // Barlow for Latin, Tajawal and Changa for Arabic, Roboto for Cyrillic (lib/typography.ts).
  const [fontsLoaded, fontError] = useFonts(APP_FONTS);
  const ready = fontsLoaded || Boolean(fontError);
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);
  if (!ready) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <HeroUINativeProvider config={heroConfig}>
        <QueryClientProvider client={queryClient}>
          <OversightApiProvider client={api}>
            <AppI18n>
              <PhoneData>
                <RootStack />
              </PhoneData>
            </AppI18n>
          </OversightApiProvider>
        </QueryClientProvider>
      </HeroUINativeProvider>
    </GestureHandlerRootView>
  );
}
