import { avatarRoleForAny } from "@academorix/domain";
import { router, type Stack } from "expo-router";
import type { ComponentProps } from "react";
import { useThemeColor } from "heroui-native";
import type { ReactNode } from "react";
import { Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useScript, useT } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { scriptFonts } from "@/lib/typography";

import { AssistantButton } from "./ai/assistant-button";
import { Avatar } from "./ui/avatar";

type StackOptions = NonNullable<ComponentProps<typeof Stack.Screen>["options"]>;

/**
 * Native header fonts (loaded in app/_layout.tsx). `title` is Barlow 600 for pushed detail
 * screens; tab pages use the brand page title — Barlow Condensed 800 italic, 28px at most.
 * In Arabic both are the brand's Arabic faces (Tajawal / Changa, lib/typography.ts): read at
 * render time, so a header re-rendered after a language change picks the right one.
 */
export const FONT = {
  get title(): string {
    return scriptFonts().title;
  },
  get pageTitle(): string {
    return scriptFonts().pageTitle;
  },
};

/**
 * Native iOS header for a tab page: large title (the brand page title, uppercase, ≤28px),
 * transparent so iOS 26 renders the liquid-glass scroll edge. Pass titles in uppercase.
 */
export function useTabHeaderOptions(): StackOptions {
  const [foreground, background] = useThemeColor(["foreground", "background"]);
  const ios = Platform.OS === "ios";
  const fonts = scriptFonts(useScript());
  const t = useT();
  return {
    headerLargeTitle: ios,
    headerTransparent: ios,
    headerShadowVisible: false,
    headerLargeTitleShadowVisible: false,
    headerBackButtonDisplayMode: "minimal",
    headerBackTitle: t("mobile.header.back"),
    headerTintColor: foreground,
    headerTitleStyle: { fontFamily: fonts.pageTitle, fontSize: 20 },
    headerLargeTitleStyle: { fontFamily: fonts.pageTitle, fontSize: 28 },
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
 * MOB-011: the home tabs hide the native header, so scrolled content ran under the clock. Pass as
 * the home stack's `screenLayout`: an opaque band the height of the status bar over the `index`
 * page only (other pages in the stack keep their native header).
 */
export function homeScreenLayout({
  route,
  children,
}: {
  route: { name: string };
  children: ReactNode;
}) {
  return route.name === "index" ? <StatusBarScrim>{children}</StatusBarScrim> : <>{children}</>;
}

function StatusBarScrim({ children }: { children: ReactNode }) {
  const { top } = useSafeAreaInsets();
  return (
    <View className="flex-1">
      {children}
      <View
        pointerEvents="none"
        accessible={false}
        className="absolute inset-x-0 top-0 bg-background"
        style={{ height: top }}
      />
    </View>
  );
}

/** Header avatar → profile switcher sheet (roles, academy, sign out). */
export function ProfileAvatarButton() {
  const { me } = useSession();
  const t = useT();
  if (!me) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("mobile.shell.switchProfile")}
      hitSlop={8}
      onPress={() => router.push("/switch-profile")}
    >
      <Avatar
        role={avatarRoleForAny(me.grants.map((g) => g.role))}
        firstName={me.user.firstName}
        lastName={me.user.lastName}
        photoUrl={me.user.avatarUrl}
        size="md"
        seed={me.user.id}
      />
    </Pressable>
  );
}

/**
 * The avatar led by the Academorix AI sparkle, for a header drawn in React (the home tabs'
 * academy lockup). Native headers use `useProfileToolbar()` from ./header-toolbar instead.
 */
export function ProfileButton() {
  const { me } = useSession();
  if (!me) return null;
  return (
    <View className="flex-row items-center gap-2">
      <AssistantButton />
      <ProfileAvatarButton />
    </View>
  );
}
