import { router, type Stack } from "expo-router";
import type { ComponentProps } from "react";
import { useThemeColor } from "heroui-native";
import { Platform, Pressable, View } from "react-native";

import { useT } from "@/lib/i18n";
import { useSession } from "@/lib/session";

import { AssistantButton } from "./ai/assistant-button";
import { Avatar } from "./ui/avatar";

type StackOptions = NonNullable<ComponentProps<typeof Stack.Screen>["options"]>;

/**
 * Native header fonts (loaded in app/_layout.tsx). `title` is Barlow 600 for pushed detail
 * screens; tab pages use the brand page title — Barlow Condensed 800 italic, 28px at most.
 */
export const FONT = {
  title: "Barlow_600SemiBold", // i18n-ignore: font family name
  pageTitle: "BarlowCondensed_800ExtraBold_Italic",
} as const;

/**
 * Native iOS header for a tab page: large title (the brand page title, uppercase, ≤28px),
 * transparent so iOS 26 renders the liquid-glass scroll edge. Pass titles in uppercase.
 */
export function useTabHeaderOptions(): StackOptions {
  const [foreground, background] = useThemeColor(["foreground", "background"]);
  const ios = Platform.OS === "ios";
  return {
    headerLargeTitle: ios,
    headerTransparent: ios,
    headerShadowVisible: false,
    headerLargeTitleShadowVisible: false,
    headerBackButtonDisplayMode: "minimal",
    headerTintColor: foreground,
    headerTitleStyle: { fontFamily: FONT.pageTitle, fontSize: 20 },
    headerLargeTitleStyle: { fontFamily: FONT.pageTitle, fontSize: 28 },
    headerStyle: ios ? undefined : { backgroundColor: background },
    contentStyle: { backgroundColor: background },
  };
}

/**
 * Home tabs draw their own header — the academy lockup (components/brand/academy-header) —
 * so the native bar is hidden rather than left as an empty large title.
 */
export const HOME_SCREEN_OPTIONS: StackOptions = { headerShown: false };

/**
 * Header avatar → profile switcher sheet (roles, academy, sign out), led by the Academorix AI
 * ✨ (coming soon). Every persona header renders this, so the assistant lives in one place.
 */
export function ProfileButton() {
  const { me } = useSession();
  const t = useT();
  if (!me) return null;
  return (
    <View className="flex-row items-center gap-2">
      <AssistantButton />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("mobile.shell.switchProfile")}
        hitSlop={8}
        onPress={() => router.push("/switch-profile")}
      >
        <Avatar
          firstName={me.user.firstName}
          lastName={me.user.lastName}
          photoUrl={me.user.avatarUrl}
          size="md"
          seed={me.user.id}
        />
      </Pressable>
    </View>
  );
}
