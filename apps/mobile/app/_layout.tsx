import "../global.css";

import { ApiProvider } from "@academorix/api/react";
import {
  Barlow_400Regular,
  Barlow_500Medium,
  Barlow_600SemiBold,
  Barlow_700Bold,
} from "@expo-google-fonts/barlow";
import {
  BarlowCondensed_800ExtraBold,
  BarlowCondensed_800ExtraBold_Italic,
  BarlowCondensed_900Black,
  BarlowCondensed_900Black_Italic,
} from "@expo-google-fonts/barlow-condensed";
import { QueryClientProvider } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { HeroUINativeProvider, useThemeColor, type HeroUINativeConfig } from "heroui-native";
import { useEffect } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useUniwind } from "uniwind";

import { FONT } from "@/components/tab-stack";
import { api } from "@/lib/api";
import { applyStoredAppearance } from "@/lib/appearance";
import { queryClient } from "@/lib/query";
import { SessionProvider, useSession } from "@/lib/session";
import { AppTenancy } from "@/lib/tenancy";

void SplashScreen.preventAutoHideAsync();

// Night is the brand default; a saved Settings choice (system / light / dark) wins. Applied
// before the first render so the first frame is already in the right theme.
applyStoredAppearance();

const heroConfig: HeroUINativeConfig = {
  textProps: { maxFontSizeMultiplier: 1.4 },
  devInfo: { stylingPrinciples: false },
  toast: { defaultProps: { placement: "top", isSwipeable: true }, maxVisibleToasts: 2 },
};

function RootStack() {
  const { theme } = useUniwind();
  const dark = theme === "dark";
  const [foreground, background] = useThemeColor(["foreground", "background"]);
  const { status, me } = useSession();
  const [fontsLoaded, fontError] = useFonts({
    Barlow_400Regular,
    Barlow_500Medium,
    Barlow_600SemiBold,
    Barlow_700Bold,
    BarlowCondensed_800ExtraBold,
    BarlowCondensed_800ExtraBold_Italic,
    BarlowCondensed_900Black,
    BarlowCondensed_900Black_Italic,
  });
  const ready = (fontsLoaded || !!fontError) && status !== "loading";

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  const signedIn = status === "signedIn";
  const has = (p: "coach" | "family" | "athlete") => signedIn && !!me?.personas.includes(p);

  return (
    <>
      <StatusBar style={dark ? "light" : "dark"} />
      <Stack
        screenOptions={{
          headerShadowVisible: false,
          headerBackButtonDisplayMode: "minimal",
          headerTitleStyle: { fontFamily: FONT.title },
          headerTintColor: foreground,
          headerStyle: { backgroundColor: background },
          contentStyle: { backgroundColor: background },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="sign-in" options={{ headerShown: false, animation: "fade" }} />
        </Stack.Protected>
        <Stack.Protected guard={has("coach")}>
          <Stack.Screen name="coach" options={{ headerShown: false, animation: "fade" }} />
        </Stack.Protected>
        <Stack.Protected guard={has("family")}>
          <Stack.Screen name="family" options={{ headerShown: false, animation: "fade" }} />
        </Stack.Protected>
        <Stack.Protected guard={has("athlete")}>
          <Stack.Screen name="athlete" options={{ headerShown: false, animation: "fade" }} />
        </Stack.Protected>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="events/[id]" options={{ title: "" }} />
          <Stack.Screen name="teams/[id]" options={{ title: "" }} />
          <Stack.Screen name="players/[id]" options={{ title: "" }} />
          <Stack.Screen
            name="attendance/[eventId]"
            options={{ title: "Attendance", presentation: "modal" }}
          />
          <Stack.Screen name="invoices/[id]" options={{ title: "Invoice" }} />
          <Stack.Screen
            name="pay/[invoiceId]"
            options={{
              title: "Pay",
              presentation: "formSheet",
              sheetAllowedDetents: [0.55, 0.9],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="documents/new"
            options={{
              title: "Add document",
              presentation: "formSheet",
              sheetAllowedDetents: [0.75, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="contact-preferences/[athleteId]"
            options={{
              title: "Contact preferences",
              presentation: "formSheet",
              sheetAllowedDetents: [0.7, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen name="announcements" options={{ title: "Announcements" }} />
          {/* Coach Studio (viewer + light edit) and the athlete's read-only "My role". */}
          <Stack.Screen name="studio/board/[id]" options={{ title: "" }} />
          <Stack.Screen name="studio/lineup/[id]" options={{ title: "" }} />
          <Stack.Screen name="studio/plan/[id]" options={{ title: "" }} />
          <Stack.Screen name="my-role/index" options={{ title: "My role" }} />
          <Stack.Screen name="my-role/[id]" options={{ title: "" }} />
          <Stack.Screen name="notifications/index" options={{ title: "Notifications" }} />
          <Stack.Screen
            name="notifications/preferences"
            options={{ title: "Notification settings" }}
          />
          <Stack.Screen
            name="notifications/push"
            options={{
              title: "Push notifications",
              presentation: "formSheet",
              sheetAllowedDetents: [0.7, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="calendar-subscribe"
            options={{
              title: "Subscribe to calendar",
              presentation: "formSheet",
              sheetAllowedDetents: [0.75, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen name="settings" options={{ title: "Settings" }} />
          <Stack.Screen
            name="switch-academy"
            options={{
              title: "Academies",
              presentation: "formSheet",
              sheetAllowedDetents: [0.5, 0.9],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="switch-scope"
            options={{
              title: "Show",
              presentation: "formSheet",
              sheetAllowedDetents: [0.5, 0.9],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="switch-profile"
            options={{
              title: "Profiles",
              presentation: "formSheet",
              sheetAllowedDetents: [0.5, 0.9],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          {/* Family commerce: wallet, saved cards, orders, split pay, refunds, returns, cases. */}
          <Stack.Screen name="wallet" options={{ title: "Wallet", headerLargeTitle: true }} />
          <Stack.Screen
            name="payment-methods/index"
            options={{ title: "Payment methods", headerLargeTitle: true }}
          />
          <Stack.Screen
            name="payment-methods/new"
            options={{
              title: "Add a card",
              presentation: "formSheet",
              sheetAllowedDetents: [0.8, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen name="orders/index" options={{ title: "Orders", headerLargeTitle: true }} />
          <Stack.Screen name="orders/[id]" options={{ title: "Order" }} />
          <Stack.Screen
            name="pay-split"
            options={{
              title: "Pay",
              presentation: "formSheet",
              sheetAllowedDetents: [0.7, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="refund/[orderId]"
            options={{
              title: "Request a refund",
              presentation: "formSheet",
              sheetAllowedDetents: [0.85, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="return/[orderId]"
            options={{
              title: "Return or exchange",
              presentation: "formSheet",
              sheetAllowedDetents: [0.85, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="cases/index"
            options={{ title: "Get help", headerLargeTitle: true }}
          />
          <Stack.Screen
            name="cases/new"
            options={{
              title: "Get help",
              presentation: "formSheet",
              sheetAllowedDetents: [0.85, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen name="cases/[id]" options={{ title: "Request" }} />
          {/* Footbar (wearables): consent sheet, sessions list, session detail. */}
          <Stack.Screen
            name="footbar/connect/[athleteId]"
            options={{
              title: "Connect Footbar",
              presentation: "formSheet",
              sheetAllowedDetents: [0.85, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="footbar/sessions/[athleteId]"
            options={{ title: "Footbar sessions" }}
          />
          <Stack.Screen name="footbar/session/[id]" options={{ title: "" }} />
          {/* Guardian safety & compliance (family + coach). */}
          <Stack.Screen name="safety/index" options={{ title: "Safety" }} />
          <Stack.Screen name="safety/tracker/[athleteId]" options={{ title: "Tracker" }} />
          <Stack.Screen name="safety/pickup/[athleteId]" options={{ title: "Pickup" }} />
          <Stack.Screen name="safety/consents/[athleteId]" options={{ title: "Consents" }} />
          <Stack.Screen name="safety/access/[athleteId]" options={{ title: "Who viewed" }} />
          <Stack.Screen name="safety/medical/[athleteId]" options={{ title: "Medical card" }} />
          <Stack.Screen name="safety/alerts" options={{ title: "Emergency alerts" }} />
          <Stack.Screen name="safety/incidents" options={{ title: "Incidents" }} />
          <Stack.Screen name="safety/incident/[id]" options={{ title: "Incident" }} />
          <Stack.Screen name="safety/session/[eventId]" options={{ title: "Session safety" }} />
          <Stack.Screen name="safety/verify/[eventId]" options={{ title: "Verify pickup", presentation: "modal" }} />
          <Stack.Screen name="safety/roll-call/[id]" options={{ title: "Roll-call" }} />
          <Stack.Screen
            name="safety/pickup-person"
            options={{ title: "Pickup person", presentation: "formSheet", sheetAllowedDetents: [0.85, 1], sheetGrabberVisible: true, headerShown: false }}
          />
          <Stack.Screen
            name="safety/code"
            options={{ title: "Pickup code", presentation: "formSheet", sheetAllowedDetents: [0.7, 1], sheetGrabberVisible: true, headerShown: false }}
          />
          <Stack.Screen
            name="safety/medical-edit"
            options={{ title: "Edit medical card", presentation: "formSheet", sheetAllowedDetents: [1], sheetGrabberVisible: true, headerShown: false }}
          />
          <Stack.Screen
            name="safety/report-incident"
            options={{ title: "Report incident", presentation: "formSheet", sheetAllowedDetents: [1], sheetGrabberVisible: true, headerShown: false }}
          />
          <Stack.Screen
            name="safety/concern"
            options={{ title: "I'm concerned", presentation: "formSheet", sheetAllowedDetents: [0.9, 1], sheetGrabberVisible: true, headerShown: false }}
          />
        </Stack.Protected>
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <HeroUINativeProvider config={heroConfig}>
        <QueryClientProvider client={queryClient}>
          <ApiProvider client={api}>
            <SessionProvider>
              <AppTenancy>
                <RootStack />
              </AppTenancy>
            </SessionProvider>
          </ApiProvider>
        </QueryClientProvider>
      </HeroUINativeProvider>
    </GestureHandlerRootView>
  );
}
