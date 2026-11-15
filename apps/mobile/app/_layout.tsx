import "../global.css";

import { ApiProvider, ConfigEnvironment, RealtimeProvider } from "@academorix/api/react";
import type { Persona } from "@academorix/domain";
import { QueryClientProvider } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import {
  DarkTheme,
  DefaultTheme,
  Stack,
  ThemeProvider,
  usePathname,
  useRouter,
  type Theme,
} from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useThemeColor } from "heroui-native";
import { PortalHost } from "heroui-native/portal";
import { HeroUINativeProviderRaw, type HeroUINativeConfigRaw } from "heroui-native/provider-raw";
import { ToastProvider } from "heroui-native/toast";
import { useEffect, useMemo, type ReactNode } from "react";
import { Text, useColorScheme, View } from "react-native";

import { AssistantProvider } from "@/components/ai/assistant";
import { KeyboardBarHost, KeyboardRoot } from "@/components/keyboard-format-bar";
import {
  LimitedModeNotice,
  MaintenanceScreen,
  MemberConfigSync,
  UpdateScreen,
  useConfigGate,
} from "@/components/config-gate";
import { SupportFrame } from "@/components/impersonation-banner";
import { FactorGraceBanner } from "@/components/security/factor-grace-banner";
import { SandboxBanner } from "@/components/settings/sandbox-banner";
import { PasskeyNudge } from "@/components/auth/passkey-nudge";
import { AppIconOfferWatcher } from "@/components/appearance/app-icon-offer";
import { FirstRunPrompts } from "@/components/onboarding/first-run-prompts";
import { useAssistantToolbar } from "@/components/header-toolbar";
import { FONT } from "@/components/tab-stack";
import { AppActivityPing } from "@/lib/activity-ping";
import { AppAnalytics } from "@/lib/analytics";
import { BiometricLock } from "@/lib/biometrics";
import { NotificationTaps, PrivacyCover, useSettlePendingLink } from "@/lib/deep-link-runtime";
import { MessageDeliveryAcks } from "@/lib/message-delivery";
import { api } from "@/lib/api";
import { withErrorReporting } from "@/lib/error-reporting";
import { applyStoredAppearance } from "@/lib/appearance";
import { MotionConfig } from "@/lib/motion";
import { CommunitySoundSync } from "@/components/community/sound-sync";
import { PreferencesSync } from "@/lib/preferences-sync";
import { APP_ENV, CONFIG_ERROR } from "@/lib/config";
import { backend } from "@/lib/live";
import { hiddenModuleAt } from "@/lib/modules";
import { queryClient } from "@/lib/query";
import { useLiveModulesVersion } from "@/lib/remote-config";
import { CardPaymentsProvider } from "@/lib/stripe-provider";
import { SessionProvider, useSession } from "@/lib/session";
import { SupportChatRuntime } from "@/lib/support-chat-runtime";
import { SharedDeskIdleSignOut, SharedDeskShiftEnd, useSharedDesk } from "@/lib/shared-desk";
import { staffLockRequired } from "@/lib/staff";
import { AppI18n, applyStoredDirection, NavigationDirection, TenantLabels, useT } from "@/lib/i18n";
import { AppTenancy } from "@/lib/tenancy";
import { ThemeRuntime } from "@/lib/theme-runtime";
import { BODY_MAX_FONT_SCALE } from "@/components/ui/typography";
import { APP_FONTS } from "@/lib/typography";
import { MutationQueueProvider } from "@/lib/queue-runtime";
import { GuideHost } from "@/components/guides/guide-host";

void SplashScreen.preventAutoHideAsync();

// Night is the brand default; the stored academy theme and the member's appearance (mode,
// colour preset, text size — spec 043) are applied before the first render, so the first
// frame is already themed.
applyStoredAppearance();
// React Native fixes LTR/RTL at launch: align it with the stored language before rendering.
applyStoredDirection();

const heroConfig: HeroUINativeConfigRaw = {
  // HeroUI body text follows components/ui/typography.tsx: up to 2× at accessibility sizes.
  textProps: { maxFontSizeMultiplier: BODY_MAX_FONT_SCALE },
  devInfo: { stylingPrinciples: false },
};

function RootStack() {
  const t = useT();
  const assistantToolbar = useAssistantToolbar();
  const [foreground, background, border, accent, danger] = useThemeColor([
    "foreground",
    "background",
    "border",
    "accent",
    "danger",
  ]);
  // lib/appearance.ts keeps Appearance on the app's mode, so this is the app's, not the device's.
  const dark = useColorScheme() === "dark";
  // Every native stack and NativeTabs paints its container from the navigation theme; without
  // one it is React Navigation's light DefaultTheme, which shows behind back transitions, sheets
  // and headers in dark mode.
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
  const { status, me, persona, signOut } = useSession();
  // Shared-desk mode (row 4.40): off unless the academy registered this device.
  const desk = useSharedDesk();
  // Barlow / Barlow Condensed and the Arabic faces (Tajawal, Changa) — lib/typography.ts.
  const [fontsLoaded, fontError] = useFonts(APP_FONTS);
  const ready = (fontsLoaded || !!fontError) && status !== "loading";
  const router = useRouter();
  const pathname = usePathname();
  // A route whose module is off in this environment (deep link, stale push) → "Coming soon".
  const hidden = hiddenModuleAt(pathname);
  // Remote config (spec 042): force update / maintenance / limited mode, and a live module set
  // from the Member Config re-renders this stack (and its coming-soon redirect) without a reload.
  useLiveModulesVersion();
  const gate = useConfigGate();
  useSettlePendingLink(status === "signedIn");

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  useEffect(() => {
    if (ready && status === "signedIn" && hidden)
      router.replace({ pathname: "/coming-soon", params: { module: hidden } });
  }, [ready, status, hidden, router]);

  // A staging / production build with no backend: say so, never fall back to demo data.
  if (CONFIG_ERROR && ready)
    return (
      <View className="flex-1 items-center justify-center gap-3 bg-background px-8">
        <Text className="text-center text-xl font-bold text-foreground">
          {t("mobile.shell.notConfigured.title")}
        </Text>
        <Text className="text-center text-base text-muted">
          {t("mobile.shell.notConfigured.body")}
        </Text>
        <Text className="text-center text-xs text-muted">{CONFIG_ERROR}</Text>
      </View>
    );

  if (!ready) return null;
  // A build below the force-update version renders no signed-in screen (Requirement 1.4).
  if (gate.decision === "force") return <UpdateScreen url={gate.updateUrl} />;
  if (gate.maintenance) return <MaintenanceScreen {...gate.maintenance} />;

  const signedIn = status === "signedIn";
  const has = (p: Persona) => signedIn && !!me?.personas.includes(p);

  const stack = (
    <>
      {/* The default style ("auto") follows the app's colour scheme, which lib/appearance.ts sets
          through Appearance. Reading useUniwind() here instead re-rendered the whole tree on a
          theme change, and Uniwind cancelled the transition ("Theme transition was cancelled"). */}
      <StatusBar />
      {signedIn ? <MemberConfigSync /> : null}
      {signedIn ? <FirstRunPrompts /> : null}
      {signedIn ? <AppIconOfferWatcher /> : null}
      {signedIn ? <PasskeyNudge /> : null}
      {gate.limited ? <LimitedModeNotice /> : null}
      {signedIn ? <FactorGraceBanner /> : null}
      {signedIn ? <SandboxBanner /> : null}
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
        {/* A public share link (universal link): the snapshot only, signed in or not. */}
        <Stack.Screen name="s/[token]" options={{ title: t("mobile.share.page.title") }} />
        {/* A family invite (universal link): public preview; accepting needs the invited account. */}
        <Stack.Screen name="join/[token]" options={{ title: t("mobile.join.title") }} />
        {/* Operator-signed support deep link (spec 046, 3.8): signed in or not. */}
        <Stack.Screen name="support/enter" options={{ headerShown: false, animation: "fade" }} />
        {/* Welcome carousel: first run before sign-in, and replayed from Settings → Tours. */}
        <Stack.Screen name="welcome" options={{ headerShown: false, animation: "fade" }} />
        {/* The emailed sign-in link (universal link); signed in, it just goes home. */}
        <Stack.Screen name="magic-link" options={{ headerShown: false, animation: "fade" }} />
        <Stack.Screen name="phone-sign-in" options={{ headerShown: false }} />
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="sign-in" options={{ headerShown: false, animation: "fade" }} />
          <Stack.Screen
            name="forgot-password"
            options={{
              title: t("mobile.forgotPassword.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.6, 0.9],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          {/* Welcome's "I have an invite" and "Find my academy" (spec 057 V.32). */}
          <Stack.Screen
            name="have-invite"
            options={{
              title: t("mobile.haveInvite.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.6, 0.9],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="find-academy"
            options={{
              title: t("mobile.findAcademy.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.7, 0.9],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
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
        {/* Staff mode (spec 054): a persona the server derives from staff roles. */}
        <Stack.Protected guard={has("staff")}>
          <Stack.Screen name="staff" options={{ headerShown: false, animation: "fade" }} />
        </Stack.Protected>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="events/[id]" options={{ title: "" }}>
            {assistantToolbar}
          </Stack.Screen>
          <Stack.Screen name="teams/[id]" options={{ title: "" }}>
            {assistantToolbar}
          </Stack.Screen>
          <Stack.Screen name="players/[id]" options={{ title: "" }}>
            {assistantToolbar}
          </Stack.Screen>
          <Stack.Screen name="goals/[id]" options={{ title: "" }}>
            {assistantToolbar}
          </Stack.Screen>
          <Stack.Screen name="goals/team" options={{ title: t("mobile.goals.team.title") }} />
          {/* Me: the member's own character avatar (docs/standards/ui.md, "Avatars"). */}
          <Stack.Screen
            name="avatar"
            options={{
              title: t("avatar.picker.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.75, 0.95],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          {/* Me › "Official photo": a staff member's photo for approval (ui.md "Staff official photos"). */}
          <Stack.Screen
            name="official-photo"
            options={{
              title: t("mobile.staffPhoto.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.75, 0.95],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          {/* Goal sheets open over pushed screens, so they are routes, not HeroUI portals. */}
          <Stack.Screen
            name="goals/new"
            options={{
              title: t("mobile.goals.propose"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.92],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="goals/action"
            options={{
              title: t("mobile.goals.section.goals"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.55, 0.9],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="attendance/[eventId]"
            options={{ title: t("mobile.header.attendance"), presentation: "modal" }}
          />
          <Stack.Screen
            name="sync-conflicts"
            options={{ title: t("mobile.sync.conflicts.title") }}
          />
          <Stack.Screen name="invoices/[id]" options={{ title: t("mobile.header.invoice") }} />
          <Stack.Screen
            name="pay/[invoiceId]"
            options={{
              title: t("mobile.header.pay"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.55, 0.9],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="assess"
            options={{
              title: t("mobile.coach.assess.closeLabel"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.7, 0.95],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="player-card/award-special"
            options={{
              title: t("mobile.ui.award.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.55, 0.9],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="rsvp-reason"
            options={{
              title: t("mobile.family.rsvp.cancelRsvp"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.55, 0.9],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="documents/new"
            options={{
              title: t("mobile.header.addDocument"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.75, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="contact-preferences/[athleteId]"
            options={{
              title: t("mobile.header.contactPreferences"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.7, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="announcements"
            options={{ title: t("mobile.header.announcements") }}
          />
          {/* Messages (M10), documents & e-signature, medical (M11) — agent-care. */}
          <Stack.Screen
            name="messages/index"
            options={{ title: t("mobile.header.messages"), headerLargeTitle: true }}
          />
          <Stack.Screen name="messages/[id]" options={{ title: "" }} />
          <Stack.Screen
            name="messages/new"
            options={{
              title: t("mobile.header.newMessage"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.9, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          {/* Academy community (spec 055): module flag `community`; hidden routes land on Coming soon. */}
          <Stack.Screen
            name="community/index"
            options={{
              title: t("mobile.community.title"),
              headerLargeTitle: false,
              headerTransparent: false,
            }}
          />
          <Stack.Screen
            name="community/[id]"
            options={{ title: t("mobile.community.post.title") }}
          />
          <Stack.Screen
            name="community/comments"
            options={{
              title: t("mobile.community.comments.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.55, 0.92],
              sheetGrabberVisible: true,
              headerShown: false,
              sheetLargestUndimmedDetentIndex: 0,
            }}
          />
          <Stack.Screen
            name="community/reactions"
            options={{
              title: t("mobile.community.reactions.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.4, 0.7],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="community/compose"
            options={{
              title: t("mobile.community.compose.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.92],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="community/share"
            options={{
              title: t("mobile.community.share.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.6, 0.92],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="community/emoji"
            options={{
              title: t("mobile.community.emoji.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.55, 0.9],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="community/report"
            options={{
              title: t("mobile.community.report.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.7, 0.95],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="community/rules"
            options={{
              title: t("mobile.community.rules.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.8, 0.95],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="community/decide"
            options={{
              title: t("mobile.community.moderation.decide"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.6, 0.9],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="community/story"
            options={{ headerShown: false, presentation: "fullScreenModal", animation: "fade" }}
          />
          <Stack.Screen
            name="community/player"
            options={{
              headerShown: false,
              presentation: "fullScreenModal",
              animation: "fade",
              statusBarHidden: true,
            }}
          />
          <Stack.Screen
            name="community/blocked"
            options={{ title: t("mobile.community.blocked.title") }}
          />
          <Stack.Screen
            name="community/moderation"
            options={{ title: t("mobile.community.moderation.title") }}
          />
          <Stack.Screen
            name="community/live/index"
            options={{ title: t("mobile.community.live.title") }}
          />
          <Stack.Screen
            name="community/live/[id]"
            options={{ title: "", headerTransparent: true }}
          />
          <Stack.Screen
            name="community/live/go"
            options={{
              title: t("mobile.community.live.goLive"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.7, 0.95],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen name="documents/index" options={{ title: t("mobile.header.documents") }} />
          <Stack.Screen
            name="documents/sign/[id]"
            options={{ title: t("mobile.header.signForm") }}
          />
          <Stack.Screen
            name="medical/[athleteId]"
            options={{ title: t("mobile.header.medical") }}
          />
          <Stack.Screen name="medical/team" options={{ title: t("mobile.header.medical") }} />
          {/* Coach Studio (viewer + light edit) and the athlete's read-only "My role". */}
          <Stack.Screen name="studio/board/[id]" options={{ title: "" }} />
          <Stack.Screen
            name="studio/event-map/[eventId]"
            options={{ title: t("console.studio.eventMap.tagTitle") }}
          />
          <Stack.Screen name="studio/lineup/[id]" options={{ title: "" }} />
          <Stack.Screen name="studio/plan/[id]" options={{ title: "" }} />
          <Stack.Screen name="my-role/index" options={{ title: t("mobile.header.myRole") }} />
          <Stack.Screen name="front-desk/index" options={{ title: t("mobile.header.frontDesk") }} />
          <Stack.Screen
            name="front-desk/gate"
            options={{ title: t("mobile.header.gateCheckIn") }}
          />
          <Stack.Screen
            name="front-desk/visitors"
            options={{ title: t("mobile.header.visitors") }}
          />
          <Stack.Screen
            name="front-desk/credentials"
            options={{ title: t("mobile.header.credentials") }}
          />
          <Stack.Screen
            name="enrollment/index"
            options={{ title: t("mobile.header.enrollment") }}
          />
          <Stack.Screen name="forms/[key]" options={{ title: t("mobile.header.form") }} />
          <Stack.Screen
            name="enrollment/register"
            options={{
              title: t("mobile.header.requestPlace"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.9],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="enrollment/offer/[id]"
            options={{
              title: t("mobile.header.placeOffer"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.7, 0.95],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen name="my-role/[id]" options={{ title: "" }} />
          <Stack.Screen
            name="notifications/index"
            options={{ title: t("mobile.header.notifications") }}
          />
          <Stack.Screen
            name="notifications/preferences"
            options={{ title: t("mobile.header.notificationSettings") }}
          />
          {/* Spec 045: the personal journey, full screen, before the home screen. */}
          <Stack.Screen
            name="onboarding"
            options={{
              title: t("mobile.header.onboarding"),
              presentation: "fullScreenModal",
              headerShown: false,
              gestureEnabled: false,
            }}
          />
          {/* Spec 053: the full-screen story player; swipe-down is handled inside so it records "skipped". */}
          <Stack.Screen
            name="story/[id]"
            options={{
              presentation: "fullScreenModal",
              animation: "fade",
              gestureEnabled: false,
              headerShown: false,
            }}
          />
          <Stack.Screen name="tours" options={{ title: t("mobile.header.tours") }} />
          {/* Row 15.49: once per release, when no tab story is due. */}
          <Stack.Screen
            name="whats-new"
            options={{
              title: t("whatsNew.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.7, 0.95],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="verify-email"
            options={{
              title: t("mobile.verify.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.5, 0.8],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="invite-friend"
            options={{
              title: t("mobile.referral.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.6, 0.9],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="share-academy"
            options={{
              title: t("mobile.shareAcademy.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.5, 0.8],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="app-icon-offer"
            options={{
              title: t("setting.appearance.appIcon"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.45],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="notifications/push"
            options={{
              title: t("mobile.header.pushNotifications"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.7, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="calendar-subscribe"
            options={{
              title: t("mobile.header.subscribeCalendar"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.75, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen name="settings" options={{ title: t("mobile.header.settings") }} />
          <Stack.Screen name="security/passkeys" options={{ title: t("auth.security.passkeys") }} />
          <Stack.Screen
            name="security/identity-checks"
            options={{ title: t("console.verification.mine.title") }}
          />
          {/* The academy's factor rule is overdue: enrol before the app opens (spec 044, 7.4). */}
          <Stack.Screen
            name="security/required"
            options={{ headerShown: false, gestureEnabled: false, animation: "fade" }}
          />
          {/* A platform operator suspended the academy (row 2.41): nothing else opens. */}
          <Stack.Screen
            name="suspended"
            options={{ headerShown: false, gestureEnabled: false, animation: "fade" }}
          />
          {/* After a password sign-in: offer a passkey once (dismissible for good). */}
          <Stack.Screen
            name="security/add-passkey"
            options={{
              presentation: "formSheet",
              sheetAllowedDetents: [0.6, 0.9],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="security/two-factor"
            options={{ title: t("auth.security.twoFactor") }}
          />
          <Stack.Screen
            name="account-deletion"
            options={{
              title: t("accountDeletion.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.85, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="switch-academy"
            options={{
              title: t("mobile.header.academies"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.5, 0.9],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="switch-scope"
            options={{
              title: t("mobile.header.show"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.5, 0.9],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="switch-profile"
            options={{
              title: t("mobile.header.profiles"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.5, 0.9],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          {/* Facilities (M11): book a court / lane. Academorix ID: link requests + approval sheet. */}
          <Stack.Screen
            name="facilities/index"
            options={{ title: t("mobile.header.facilities"), headerLargeTitle: true }}
          />
          <Stack.Screen
            name="private-sessions/index"
            options={{ title: t("mobile.header.privateSessions"), headerLargeTitle: true }}
          />
          <Stack.Screen
            name="private-sessions/new"
            options={{
              title: t("mobile.header.privateSessionRequest"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.9, 1],
              sheetGrabberVisible: true,
            }}
          />
          <Stack.Screen
            name="private-sessions/availability"
            options={{ title: t("mobile.header.myAvailability"), headerLargeTitle: true }}
          />
          <Stack.Screen
            name="private-sessions/[id]"
            options={{ title: t("mobile.header.privateSession") }}
          />
          <Stack.Screen
            name="academorix-id/index"
            options={{ title: t("mobile.header.academorixId"), headerLargeTitle: true }}
          />
          <Stack.Screen
            name="academorix-id/[linkId]"
            options={{
              title: t("mobile.header.linkRequest"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.85, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          {/* Board QuotePermission: the academy asks a guardian to quote them; their answers. */}
          <Stack.Screen
            name="website-quote/[askId]"
            options={{ title: t("mobile.websiteQuote.title"), headerLargeTitle: false }}
          />
          <Stack.Screen
            name="website-quotes"
            options={{ title: t("mobile.websiteQuote.listTitle"), headerLargeTitle: true }}
          />
          {/* Board CoachConsent: the academy asks a staff member to show their website profile. */}
          <Stack.Screen
            name="website-profile"
            options={{ title: t("mobile.websiteProfile.title"), headerLargeTitle: true }}
          />
          {/* Family commerce: wallet, saved cards, orders, split pay, refunds, returns, cases. */}
          <Stack.Screen
            name="wallet"
            options={{ title: t("mobile.header.wallet"), headerLargeTitle: true }}
          />
          <Stack.Screen
            name="payment-methods/index"
            options={{ title: t("mobile.header.paymentMethods"), headerLargeTitle: true }}
          />
          <Stack.Screen
            name="payment-methods/new"
            options={{
              title: t("mobile.header.addCard"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.8, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="orders/index"
            options={{ title: t("mobile.header.orders"), headerLargeTitle: true }}
          />
          <Stack.Screen name="orders/[id]" options={{ title: t("mobile.header.order") }} />
          {/* Spec 058 E.25: Plans & packs, and the extra-session authorization sheet. */}
          <Stack.Screen
            name="packs"
            options={{ title: t("mobile.packs.title"), headerLargeTitle: true }}
          />
          <Stack.Screen
            name="extras/[id]"
            options={{
              title: t("mobile.extras.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.75, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="pay-split"
            options={{
              title: t("mobile.header.pay"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.7, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="refund/[orderId]"
            options={{
              title: t("mobile.header.requestRefund"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.85, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="return/[orderId]"
            options={{
              title: t("mobile.header.returnExchange"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.85, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="cases/index"
            options={{ title: t("mobile.header.getHelp"), headerLargeTitle: true }}
          />
          <Stack.Screen
            name="cases/new"
            options={{
              title: t("mobile.header.getHelp"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.85, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen name="cases/[id]" options={{ title: t("mobile.header.request") }} />
          {/* Help & support (spec 046): help for the screen, contact, support access. */}
          <Stack.Screen
            name="help/index"
            options={{ title: t("support.help.title"), headerLargeTitle: true }}
          />
          <Stack.Screen
            name="help/access"
            options={{ title: t("support.grants.title"), headerLargeTitle: true }}
          />
          <Stack.Screen
            name="help/contact"
            options={{
              title: t("support.ticket.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.85, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="help/chat"
            options={{
              title: t("support.mobile.chat.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.9, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="help/grant"
            options={{
              title: t("support.grant.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.9, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          {/* Footbar (wearables): consent sheet, sessions list, session detail. */}
          <Stack.Screen
            name="footbar/connect/[athleteId]"
            options={{
              title: t("mobile.header.connectFootbar"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.85, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="footbar/sessions/[athleteId]"
            options={{ title: t("mobile.header.footbarSessions") }}
          />
          <Stack.Screen name="footbar/session/[id]" options={{ title: "" }} />
          {/* Video analysis (phase 5a, behind `video.analysis`): a match's approved numbers. */}
          <Stack.Screen
            name="match/[fixtureId]/video-summary"
            options={{ title: t("mobile.video.title") }}
          />
          {/* Player stats from the match video (behind `video.analysis.playerStats`): the coach's view. */}
          <Stack.Screen
            name="match/[fixtureId]/video-results"
            options={{ title: t("mobile.video.stats.title") }}
          />
          {/* Player highlight reels (behind `video.highlights`): the family's reels, the coach's queue. */}
          <Stack.Screen
            name="match/[fixtureId]/highlights"
            options={{ title: t("mobile.video.highlights.title") }}
          />
          <Stack.Screen
            name="match/highlights-queue"
            options={{ title: t("mobile.video.highlights.queueTitle") }}
          />
          {/* Guardian safety & compliance (family + coach). */}
          <Stack.Screen name="safety/index" options={{ title: t("mobile.header.safety") }} />
          <Stack.Screen
            name="safety/tracker/[athleteId]"
            options={{ title: t("mobile.header.tracker") }}
          />
          <Stack.Screen
            name="safety/pickup/[athleteId]"
            options={{ title: t("mobile.header.pickup") }}
          />
          <Stack.Screen
            name="safety/consents/[athleteId]"
            options={{ title: t("mobile.header.consents") }}
          />
          <Stack.Screen
            name="safety/access/[athleteId]"
            options={{ title: t("mobile.header.whoViewed") }}
          />
          <Stack.Screen
            name="safety/medical/[athleteId]"
            options={{ title: t("mobile.header.medicalCard") }}
          />
          <Stack.Screen
            name="safety/alerts"
            options={{ title: t("mobile.header.emergencyAlerts") }}
          />
          <Stack.Screen name="safety/incidents" options={{ title: t("mobile.header.incidents") }} />
          <Stack.Screen
            name="safety/incident/[id]"
            options={{ title: t("mobile.header.incident") }}
          />
          <Stack.Screen
            name="safety/session/[eventId]"
            options={{ title: t("mobile.header.sessionSafety") }}
          />
          <Stack.Screen
            name="safety/verify/[eventId]"
            options={{ title: t("mobile.header.verifyPickup"), presentation: "modal" }}
          />
          <Stack.Screen
            name="safety/roll-call/[id]"
            options={{ title: t("mobile.header.rollCall") }}
          />
          <Stack.Screen
            name="safety/pickup-person"
            options={{
              title: t("mobile.header.pickupPerson"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.85, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="safety/code"
            options={{
              title: t("mobile.header.pickupCode"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.7, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="safety/medical-edit"
            options={{
              title: t("mobile.header.editMedicalCard"),
              presentation: "formSheet",
              sheetAllowedDetents: [1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="safety/report-incident"
            options={{
              title: t("mobile.header.reportIncident"),
              presentation: "formSheet",
              sheetAllowedDetents: [1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="safety/concern"
            options={{
              title: t("mobile.header.concern"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.9, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          {/* The Sidekick settings and AI usage (plan ai-full-scope §4, §8; `ai.sidekick.settings`). */}
          <Stack.Screen
            name="ai/settings"
            options={{
              title: t("mobile.ai.settings.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.75, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="ai/usage"
            options={{
              title: t("mobile.ai.usage.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.75, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          {/* AI permissions and outside assistants (plan ai-full-scope §14). */}
          <Stack.Screen
            name="ai/permissions"
            options={{
              title: t("mobile.ai.permissions.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.9, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="ai/connect"
            options={{
              title: t("mobile.ai.connectors.title"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.9, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="ai/connected-apps"
            options={{
              title: t("mobile.ai.connectors.appsTitle"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.75, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          {/* Native consent sheet for analytics (PostHog) — nothing leaves the phone before a choice. */}
          <Stack.Screen
            name="consent"
            options={{
              title: t("mobile.header.privacyChoices"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.75, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
        </Stack.Protected>
      </Stack>
      {/* Plan §15: the one guide player (tours, AI and saved guides), over every screen. */}
      {signedIn ? <GuideHost /> : null}
    </>
  );
  // Face ID unlock (opt-in in Settings; always on in staff mode) covers the app after time away.
  return (
    <BiometricLock
      enabled={signedIn}
      onSignOut={signOut}
      desk={desk}
      required={staffLockRequired(persona)}
    >
      {/* Support session (spec 046): the non-dismissible banner above every screen. */}
      <SupportFrame>
        <ThemeProvider value={navTheme}>
          <NavigationDirection>{stack}</NavigationDirection>
        </ThemeProvider>
      </SupportFrame>
      {/* HeroUI sheets / dialogs render here: inside every app provider, under the lock cover. */}
      <PortalHost />
      {/* Push taps open their screen (or Coming soon); signed out, they wait for sign-in. */}
      <NotificationTaps status={status} />
      {/* A message push that reaches this phone marks the thread delivered (row 2.70). */}
      {signedIn ? <MessageDeliveryAcks /> : null}
      {/* Hides medical / pickup / safeguarding screens (all, with the lock on) in the app switcher. */}
      <PrivacyCover signedIn={signedIn} coverAll={desk.active && desk.privacyCover} />
      {/* Shared desk: the academy's end-of-shift sign-out. */}
      {signedIn ? <SharedDeskShiftEnd /> : null}
      {/* Shared desk: signs out after the academy's idle time (also forgets it on sign-out). */}
      <SharedDeskIdleSignOut />
    </BiometricLock>
  );
}

function SessionThemeRuntime({ children }: { children: ReactNode }) {
  const { status } = useSession();
  const signedIn = status === "signedIn";
  return (
    <ThemeRuntime signedIn={signedIn}>
      {/* Language, digits and analytics consent follow the member across devices. */}
      {signedIn ? <PreferencesSync /> : null}
      {signedIn ? <CommunitySoundSync /> : null}
      {signedIn ? <SupportChatRuntime /> : null}
      {signedIn ? <AppActivityPing /> : null}
      <MotionConfig />
      {children}
    </ThemeRuntime>
  );
}

export default withErrorReporting(RootLayout);

function RootLayout() {
  return (
    <KeyboardRoot>
      <AppI18n>
        {/* Raw provider: no built-in PortalHost / toasts. Sheets, dialogs and toasts read
            session, tenant, query and assistant context, so both mount inside every app
            provider (ToastProvider below, PortalHost in RootStack). */}
        <HeroUINativeProviderRaw config={heroConfig}>
          <QueryClientProvider client={queryClient}>
            <ApiProvider client={api}>
              <RealtimeProvider realtime={backend?.realtime ?? null}>
                <ConfigEnvironment env={APP_ENV}>
                  <CardPaymentsProvider>
                    <SessionProvider>
                      <AppTenancy>
                        <TenantLabels>
                          <AppAnalytics>
                            {/* Spec 043: the academy theme + the member's appearance. */}
                            <SessionThemeRuntime>
                              {/* Academorix AI: one assistant sheet for the whole app. */}
                              <AssistantProvider>
                                <ToastProvider
                                  defaultProps={{ placement: "top", isSwipeable: true }}
                                  maxVisibleToasts={2}
                                >
                                  <MutationQueueProvider>
                                    <RootStack />
                                    {/* Formatting bar pinned above the keyboard (row 4.23). */}
                                    <KeyboardBarHost />
                                  </MutationQueueProvider>
                                </ToastProvider>
                              </AssistantProvider>
                            </SessionThemeRuntime>
                          </AppAnalytics>
                        </TenantLabels>
                      </AppTenancy>
                    </SessionProvider>
                  </CardPaymentsProvider>
                </ConfigEnvironment>
              </RealtimeProvider>
            </ApiProvider>
          </QueryClientProvider>
        </HeroUINativeProviderRaw>
      </AppI18n>
    </KeyboardRoot>
  );
}
