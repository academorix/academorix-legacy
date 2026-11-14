import { avatarRoleForAny } from "@academorix/domain";
import { router, type Stack } from "expo-router";
import type { ComponentProps } from "react";
import { useThemeColor } from "heroui-native";
import { Platform, Pressable, View } from "react-native";

import { useScript, useT } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { isStaffPersona } from "@/lib/staff-photo";
import { scriptFonts } from "@/lib/typography";

import { AssistantButton } from "./ai/assistant-button";
import { Avatar } from "./ui/avatar";
import { StaffAvatar } from "./ui/staff-avatar";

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
  return {
    headerLargeTitle: ios,
    headerTransparent: ios,
    headerShadowVisible: false,
    headerLargeTitleShadowVisible: false,
    headerBackButtonDisplayMode: "minimal",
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
 * Header avatar → profile switcher sheet (roles, academy, sign out). In a staff persona it shows
 * the member's own approved official photo in this academy, else their character (never the
 * sign-in picture); in the family or athlete app, never an official photo.
 */
export function ProfileAvatarButton() {
  const { me, persona } = useSession();
  const t = useT();
  if (!me) return null;
  const person = {
    role: avatarRoleForAny(me.grants.map((g) => g.role)),
    firstName: me.user.firstName,
    lastName: me.user.lastName,
    size: "md" as const,
    seed: me.user.id,
    avatar: me.user.avatar,
  };
  return (
    <Pressable
      testID="header.profile"
      accessibilityRole="button"
      accessibilityLabel={t("mobile.shell.switchProfile")}
      hitSlop={8}
      onPress={() => router.push("/switch-profile")}
    >
      {isStaffPersona(persona) ? (
        <StaffAvatar {...person} userId={me.user.id} />
      ) : (
        <Avatar {...person} photoUrl={me.user.avatarUrl} />
      )}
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
