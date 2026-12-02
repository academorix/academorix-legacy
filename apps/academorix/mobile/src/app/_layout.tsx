import "../styles/global.css";

import { ApiProvider, ConfigEnvironment, RealtimeProvider } from "@academorix/api/react";
import { FEEDBACK_MAX_VISIBLE } from "@academorix/ui/feedback";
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
  type ErrorBoundaryProps,
  type Theme,
} from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useThemeColor } from "heroui-native";
import { PortalHost } from "heroui-native/portal";
import { HeroUINativeProviderRaw, type HeroUINativeConfigRaw } from "heroui-native/provider-raw";
import { ToastProvider } from "heroui-native/toast";
import { useEffect, useMemo, type ReactNode } from "react";
import { Text, useColorScheme } from "react-native";

import { AssistantProvider, AssistantSheetHost } from "@/src/components/ai/assistant";
import { AppErrorScreen } from "@/src/components/app-error-screen/app-error-screen";
import {
  KeyboardBarHost,
  KeyboardRoot,
} from "@/src/components/keyboard-format-bar/keyboard-format-bar";
import {
  LimitedModeNotice,
  MaintenanceScreen,
  MemberConfigSync,
  UpdateScreen,
  useConfigGate,
} from "@/src/components/config-gate/config-gate";
import { SupportFrame } from "@/src/components/impersonation-banner/impersonation-banner";
import {
  StatusFileBanner,
  useStatusFile,
} from "@/src/components/app-error-screen/status-file-banner";
import { FactorGraceBanner } from "@/src/components/security/factor-grace-banner";
import { SandboxBanner } from "@/src/components/settings/sandbox-banner";
import { PasskeyNudge } from "@/src/components/auth/passkey-nudge";
import { AppIconOfferWatcher } from "@/src/components/appearance/app-icon-offer";
import { FeedbackSettingsBridge } from "@/src/components/feedback-settings/feedback-settings";
import { FirstRunPrompts } from "@/src/components/onboarding/first-run-prompts";
import { FamilyConsentGuard } from "@/src/components/family-consent/family-consent-guard";
import { useAssistantToolbar } from "@/src/components/header-toolbar/header-toolbar";
import { FONT } from "@/src/components/tab-stack/tab-stack";
import { MessageScreen } from "@/src/components/ui/message-screen";
import { SessionUnreachable } from "@/src/components/session/session-unreachable";
import { AppActivityPing } from "@/src/components/activity-ping/activity-ping";
import { AppAnalytics } from "@/src/components/analytics/analytics";
import { BiometricLock } from "@/src/components/biometrics/biometrics";
import {
  NotificationTaps,
  PrivacyCover,
  useSettlePendingLink,
} from "@/src/components/deep-link-runtime/deep-link-runtime";
import { MessageDeliveryAcks } from "@/src/components/message-delivery/message-delivery";
import { PushRepeatGuard } from "@/src/components/push-repeat-guard/push-repeat-guard";
import { api } from "@/src/functions/api.function";
import { reportError, withErrorReporting } from "@/src/functions/error-reporting.function";
import { applyStoredAppearance } from "@/src/functions/appearance.function";
import { MotionConfig } from "@/src/components/motion/motion";
import { CommunitySoundSync } from "@/src/components/community/sound-sync";
import { PreferencesSync } from "@/src/components/preferences-sync/preferences-sync";
import { APP_ENV, CONFIG_ERROR } from "@/src/functions/config.function";
import { backend } from "@/src/functions/live.function";
import { hiddenModuleAt } from "@/src/functions/modules.function";
import { rootScreen } from "@/src/functions/root-screen.function";
import { queryClient } from "@/src/functions/query.function";
import { useLiveModulesVersion } from "@/src/functions/remote-config.function";
import { CardPaymentsProvider } from "@/src/components/stripe-provider/stripe-provider";
import { FormatPreferences } from "@/src/components/settings/format-preferences";
import { SessionProvider, useSession } from "@/src/components/session/session";
import {
  SharedDeskIdleSignOut,
  SharedDeskShiftEnd,
  useSharedDesk,
} from "@/src/components/shared-desk/shared-desk";
import { staffLockRequired } from "@/src/functions/staff.function";
import {
  AppI18n,
  applyStoredDirection,
  NavigationDirection,
  TenantLabels,
  useT,
} from "@/src/components/i18n/i18n";
import { AppTenancy } from "@/src/components/tenancy/tenancy";
import { ThemeRuntime } from "@/src/components/theme-runtime/theme-runtime";
import { BODY_MAX_FONT_SCALE } from "@/src/components/ui/typography";
import { startupFonts } from "@/src/functions/typography.function";
import { MutationQueueProvider } from "@/src/components/queue-runtime/queue-runtime";
import { hideLaunchScreen } from "@/src/functions/launch-screen.function";
import { expoNetworkSource } from "@/src/functions/network-source.function";
import { connectOnlineManager } from "@/src/functions/network-wiring.function";
import { sheetScreens } from "@/src/functions/sheet-routes.function";
import { GuideHost } from "@/src/components/guides/guide-host";

void SplashScreen.preventAutoHideAsync();

// Night is the brand default; the stored academy theme and the member's appearance (mode,
// colour preset, text size — spec 043) are applied before the first render, so the first
// frame is already themed.
applyStoredAppearance();
// React Native fixes LTR/RTL at launch: align it with the stored language before rendering.
applyStoredDirection();

const heroConfig: HeroUINativeConfigRaw = {
  // HeroUI body text follows src/components/ui/typography.tsx: up to 2× at accessibility sizes.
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
  // src/functions/appearance.function.ts keeps Appearance on the app's mode, so this is the app's, not the device's.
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
  // Barlow / Barlow Condensed, the Arabic faces (Tajawal, Changa) and the stored language's script
  // faces (Noto Sans Devanagari / Bengali / Malayalam) — src/functions/typography.function.ts.
  const [fontsLoaded, fontError] = useFonts(startupFonts());
  const ready = (fontsLoaded || !!fontError) && status !== "loading";
  const router = useRouter();
  const pathname = usePathname();
  // A route whose module is off in this environment (deep link, stale push) → "Coming soon".
  const hidden = hiddenModuleAt(pathname);
  // Remote config (spec 042): force update / maintenance / limited mode, and a live module set
  // from the Member Config re-renders this stack (and its coming-soon redirect) without a reload.
  useLiveModulesVersion();
  const gate = useConfigGate();
  // System status (ACA-2938): the edge's status file, foreground only, at most once a minute.
  // Unreadable is nothing: the app behaves as it did before.
  const systemStatus = useStatusFile();
  useSettlePendingLink(status === "signedIn");

  useEffect(() => {
    // No fade (ACA-2835): the first-open opening takes over the launch screen's symbol in place.
    if (ready) void hideLaunchScreen();
  }, [ready]);

  // The app still starts without its fonts (system type), so a failed load is never visible:
  // report it (vc38 shipped Android with no brand font and nothing in the logs).
  useEffect(() => {
    if (fontError) reportError(fontError, { area: "fonts" });
  }, [fontError]);

  useEffect(() => {
    if (ready && status === "signedIn" && hidden)
      router.replace({ pathname: "/coming-soon", params: { module: hidden } });
  }, [ready, status, hidden, router]);

  // What renders in place of the stack (src/functions/root-screen.function.ts, ACA-2928): a build
  // with no backend (say so, never fall back to demo data), nothing while loading, can't-reach when
  // the cold-start session read got no answer (ACA-2949: never the sign-in screen; only a real
  // refusal signs the member out, session.tsx), force update (Requirement 1.4), maintenance (the
  // remote config, or maintenance under way on the status page, with the window's end).
  const screen = rootScreen({
    ready,
    configError: !!CONFIG_ERROR,
    session: status,
    gate,
    statusView: systemStatus.view,
  });
  if (screen.kind === "notConfigured")
    return (
      <MessageScreen
        shell="plain"
        illustration="error"
        testID="state.notConfigured"
        title={t("mobile.shell.notConfigured.title")}
        description={t("mobile.shell.notConfigured.body")}
      >
        <Text className="px-8 pb-10 text-center text-xs text-muted">{CONFIG_ERROR}</Text>
      </MessageScreen>
    );
  if (screen.kind === "launch") return null;
  if (screen.kind === "unreachable") return <SessionUnreachable />;
  if (screen.kind === "update") return <UpdateScreen url={gate.updateUrl} />;
  if (screen.kind === "maintenance")
    return <MaintenanceScreen message={screen.message} until={screen.until} />;

  const signedIn = status === "signedIn";
  const has = (p: Persona) => signedIn && !!me?.personas.includes(p);

  const stack = (
    <>
      {/* The default style ("auto") follows the app's colour scheme, which src/functions/appearance.function.ts sets
          through Appearance. Reading useUniwind() here instead re-rendered the whole tree on a
          theme change, and Uniwind cancelled the transition ("Theme transition was cancelled"). */}
      <StatusBar />
      {signedIn ? <MemberConfigSync /> : null}
      {signedIn ? <FirstRunPrompts /> : null}
      {signedIn ? <FamilyConsentGuard /> : null}
      {signedIn ? <AppIconOfferWatcher /> : null}
      {signedIn ? <FeedbackSettingsBridge /> : null}
      {signedIn ? <PasskeyNudge /> : null}
      {gate.limited ? <LimitedModeNotice /> : null}
      <StatusFileBanner view={systemStatus.view} onDismiss={systemStatus.dismiss} />
      {signedIn ? <FactorGraceBanner /> : null}
      {signedIn ? <SandboxBanner /> : null}
      <Stack
        screenOptions={{
          headerShadowVisible: false,
          headerBackButtonDisplayMode: "minimal",
          headerTitleStyle: { fontFamily: FONT.title },
          // A pushed list screen's large title is the brand title face too, never the system font
          // (ACA-314: one typography for every native header, tab pages use FONT.pageTitle).
          headerLargeTitleStyle: { fontFamily: FONT.title },
          headerLargeTitleShadowVisible: false,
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
        {/* Signed out: "Forgot password". Signed in: a passkey-only member's "Set a password" (it mails the
            same reset link), so this sheet is not behind the signed-out guard. */}
        {sheetScreens(t, [["forgot-password", "mobile.forgotPassword.title", [0.6, 0.9]]])}
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="sign-in" options={{ headerShown: false, animation: "fade" }} />
          {/* Welcome's "I have an invite" and "Find my academy" (spec 057 V.32). */}
          {sheetScreens(t, [
            ["have-invite", "mobile.haveInvite.title", [0.6, 0.9]],
            ["find-academy", "mobile.findAcademy.title", [0.7, 0.9]],
          ])}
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
          <Stack.Screen
            name="goals/team"
            options={{ title: t("mobile.goals.team.title"), headerLargeTitle: true }}
          />
          {/* Me: the member's own character avatar (apps/academorix/docs/src/internal/standards/ui.md, "Avatars"). */}
          {sheetScreens(t, [["avatar", "avatar.picker.title", [0.75, 0.95]]])}
          {/* Me › "Official photo": a staff member's photo for approval (ui.md "Staff official photos"). */}
          {sheetScreens(t, [["official-photo", "mobile.staffPhoto.title", [0.75, 0.95]]])}
          {/* Goal sheets open over pushed screens, so they are routes, not HeroUI portals. */}
          {sheetScreens(t, [
            ["goals/new", "mobile.goals.propose", [0.92]],
            ["goals/action", "mobile.goals.section.goals", [0.55, 0.9]],
          ])}
          <Stack.Screen
            name="attendance/[eventId]"
            options={{ title: t("mobile.header.attendance"), presentation: "modal" }}
          />
          <Stack.Screen
            name="sync-conflicts"
            options={{ title: t("mobile.sync.conflicts.title"), headerLargeTitle: true }}
          />
          <Stack.Screen name="invoices/[id]" options={{ title: t("mobile.header.invoice") }} />
          {sheetScreens(t, [
            ["pay/[invoiceId]", "mobile.header.pay", [0.55, 0.9]],
            ["assess", "mobile.coach.assess.closeLabel", [0.7, 0.95]],
            ["player-card/award-special", "mobile.ui.award.title", [0.55, 0.9]],
          ])}
          {/* The Wallet pass sheet for one child (C-wallet-pass). */}
          {sheetScreens(t, [
            ["wallet-pass/[athleteId]", "mobile.walletPass.header", [0.9, 1]],
            ["rsvp-reason", "mobile.family.rsvp.cancelRsvp", [0.55, 0.9]],
            ["documents/new", "mobile.header.addDocument", [0.75, 1]],
            ["contact-preferences/[athleteId]", "mobile.header.contactPreferences", [0.7, 1]],
          ])}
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
          {sheetScreens(t, [["messages/new", "mobile.header.newMessage", [0.9, 1]]])}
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
          {sheetScreens(t, [
            [
              "community/comments",
              "mobile.community.comments.title",
              [0.55, 0.92],
              "none",
              { sheetLargestUndimmedDetentIndex: 0 },
            ],
            ["community/reactions", "mobile.community.reactions.title", [0.4, 0.7]],
            ["community/compose", "mobile.community.compose.title", [0.92]],
            ["community/share", "mobile.community.share.title", [0.6, 0.92]],
            ["community/emoji", "mobile.community.emoji.title", [0.55, 0.9]],
            ["community/report", "mobile.community.report.title", [0.7, 0.95]],
            ["community/rules", "mobile.community.rules.title", [0.8, 0.95]],
            ["community/decide", "mobile.community.moderation.decide", [0.6, 0.9]],
          ])}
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
          {sheetScreens(t, [["community/live/go", "mobile.community.live.goLive", [0.7, 0.95]]])}
          <Stack.Screen
            name="documents/index"
            options={{ title: t("mobile.header.documents"), headerLargeTitle: true }}
          />
          <Stack.Screen
            name="documents/sign/[id]"
            options={{ title: t("mobile.header.signForm") }}
          />
          <Stack.Screen
            name="medical/[athleteId]"
            options={{ title: t("mobile.header.medical") }}
          />
          <Stack.Screen
            name="medical/team"
            options={{ title: t("mobile.header.medical"), headerLargeTitle: true }}
          />
          {/* Coach Studio (viewer + light edit) and the athlete's read-only "My role". */}
          <Stack.Screen name="studio/board/[id]" options={{ title: "" }} />
          <Stack.Screen
            name="studio/event-map/[eventId]"
            options={{ title: t("console.studio.eventMap.tagTitle") }}
          />
          <Stack.Screen name="studio/lineup/[id]" options={{ title: "" }} />
          <Stack.Screen name="studio/plan/[id]" options={{ title: "" }} />
          <Stack.Screen
            name="my-role/index"
            options={{ title: t("mobile.header.myRole"), headerLargeTitle: true }}
          />
          <Stack.Screen
            name="front-desk/index"
            options={{ title: t("mobile.header.frontDesk"), headerLargeTitle: true }}
          />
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
            options={{ title: t("mobile.header.enrollment"), headerLargeTitle: true }}
          />
          <Stack.Screen name="forms/[key]" options={{ title: t("mobile.header.form") }} />
          {sheetScreens(t, [
            ["enrollment/register", "mobile.header.requestPlace", [0.9]],
            ["enrollment/offer/[id]", "mobile.header.placeOffer", [0.7, 0.95]],
          ])}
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
          <Stack.Screen
            name="tours"
            options={{ title: t("mobile.header.tours"), headerLargeTitle: true }}
          />
          {/* Row 15.49: once per release, when no tab story is due. */}
          {sheetScreens(t, [
            ["whats-new", "whatsNew.title", [0.7, 0.95]],
            ["verify-email", "mobile.verify.title", [0.5, 0.8]],
            ["invite-friend", "mobile.referral.title", [0.6, 0.9]],
            ["share-academy", "mobile.shareAcademy.title", [0.5, 0.8]],
            ["app-icon-offer", "setting.appearance.appIcon", [0.45]],
            ["notifications/push", "mobile.header.pushNotifications", [0.7, 1]],
            ["calendar-subscribe", "mobile.header.subscribeCalendar", [0.75, 1]],
          ])}
          <Stack.Screen
            name="settings"
            options={{ title: t("mobile.header.settings"), headerLargeTitle: true }}
          />
          <Stack.Screen
            name="security/index"
            options={{ title: t("auth.security.link"), headerLargeTitle: true }}
          />
          <Stack.Screen name="security/passkeys" options={{ title: t("auth.security.passkeys") }} />
          <Stack.Screen
            name="security/backup-codes"
            options={{ title: t("auth.security.backupCodes") }}
          />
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
          {/* First-use family consent (owner decision 27 Nov 2026): a guardian answers before the
              app opens. The screen shows its header and allows back only when opened from Settings. */}
          <Stack.Screen
            name="family-consent"
            options={{ headerShown: false, gestureEnabled: false, animation: "fade" }}
          />
          {/* After a password sign-in: offer a passkey once (dismissible for good). */}
          {sheetScreens(t, [["security/add-passkey", null, [0.6, 0.9]]])}
          <Stack.Screen
            name="security/two-factor"
            options={{ title: t("auth.security.twoFactor") }}
          />
          {sheetScreens(t, [
            ["account-deletion", "accountDeletion.title", [0.85, 1]],
            ["switch-academy", "mobile.header.academies", [0.5, 0.9]],
            ["switch-scope", "mobile.header.show", [0.5, 0.9]],
            ["switch-profile", "mobile.header.profiles", [0.5, 0.9]],
          ])}
          {/* Facilities (M11): book a court / lane. Academorix ID: link requests + approval sheet. */}
          <Stack.Screen
            name="facilities/index"
            options={{ title: t("mobile.header.facilities"), headerLargeTitle: true }}
          />
          <Stack.Screen
            name="private-sessions/index"
            options={{ title: t("mobile.header.privateSessions"), headerLargeTitle: true }}
          />
          {sheetScreens(t, [
            ["private-sessions/new", "mobile.header.privateSessionRequest", [0.9, 1], "native"],
          ])}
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
          {sheetScreens(t, [["academorix-id/[linkId]", "mobile.header.linkRequest", [0.85, 1]]])}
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
          {sheetScreens(t, [["payment-methods/new", "mobile.header.addCard", [0.8, 1]]])}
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
          {sheetScreens(t, [
            ["extras/[id]", "mobile.extras.title", [0.75, 1]],
            ["pay-split", "mobile.header.pay", [0.7, 1]],
            ["refund/[orderId]", "mobile.header.requestRefund", [0.85, 1]],
            ["return/[orderId]", "mobile.header.returnExchange", [0.85, 1]],
          ])}
          <Stack.Screen
            name="cases/index"
            options={{ title: t("mobile.header.getHelp"), headerLargeTitle: true }}
          />
          {sheetScreens(t, [["cases/new", "mobile.header.getHelp", [0.85, 1]]])}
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
          {sheetScreens(t, [
            ["help/contact", "support.ticket.title", [0.85, 1]],
            ["help/grant", "support.grant.title", [0.9, 1]],
          ])}
          {/* Footbar (wearables): consent sheet, sessions list, session detail. */}
          {sheetScreens(t, [
            ["footbar/connect/[athleteId]", "mobile.header.connectFootbar", [0.85, 1]],
          ])}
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
          {/* "Who wears #14?": a form sheet over the coach's match video screen (behind `video.analysis`). */}
          <Stack.Screen
            name="match/[fixtureId]/video-who"
            options={{
              title: t("mobile.video.review.sheetTitleNoNumber"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.7, 0.95],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          {/* Player highlight reels (behind `video.highlights`): the family's reels, the coach's queue. */}
          <Stack.Screen
            name="match/[fixtureId]/highlights"
            options={{ title: t("mobile.video.highlights.title") }}
          />
          <Stack.Screen
            name="match/highlights-queue"
            options={{ title: t("mobile.video.highlights.queueTitle"), headerLargeTitle: true }}
          />
          {/* The season in review reel (L-C1, behind `video.seasonReel`): the family's own child. */}
          <Stack.Screen
            name="season-reel/[athleteId]/index"
            options={{ title: t("mobile.seasonReel.title") }}
          />
          <Stack.Screen
            name="season-reel/[athleteId]/consent"
            options={{
              title: t("mobile.seasonReel.consent.sheetTitle"),
              presentation: "formSheet",
              sheetAllowedDetents: [0.9],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="season-reel/[athleteId]/watch"
            options={{ title: t("mobile.seasonReel.title") }}
          />
          {/* Guardian safety & compliance (family + coach). */}
          <Stack.Screen
            name="safety/index"
            options={{ title: t("mobile.header.safety"), headerLargeTitle: true }}
          />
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
          {sheetScreens(t, [
            ["safety/pickup-person", "mobile.header.pickupPerson", [0.85, 1]],
            ["safety/code", "mobile.header.pickupCode", [0.7, 1]],
            ["safety/medical-edit", "mobile.header.editMedicalCard", [1]],
            ["safety/report-incident", "mobile.header.reportIncident", [1]],
            ["safety/concern", "mobile.header.concern", [0.9, 1]],
          ])}
          {/* The Sidekick settings and AI usage (plan ai-full-scope §4, §8; `ai.sidekick.settings`). */}
          {sheetScreens(t, [
            ["ai/settings", "mobile.ai.settings.title", [0.75, 1]],
            ["ai/usage", "mobile.ai.usage.title", [0.75, 1]],
          ])}
          {/* AI permissions and outside assistants (plan ai-full-scope §14). */}
          {sheetScreens(t, [
            ["ai/permissions", "mobile.ai.permissions.title", [0.9, 1]],
            ["ai/connect", "mobile.ai.connectors.title", [0.9, 1]],
            ["ai/connected-apps", "mobile.ai.connectors.appsTitle", [0.75, 1]],
            // Approving a change an outside assistant asked for (ACA-2723); the push opens it.
            ["ai/approvals", "assistant.outsideApprovals.title", [0.9, 1]],
          ])}
          {/* Native consent sheet for analytics (PostHog) — nothing leaves the phone before a choice. */}
          {sheetScreens(t, [["consent", "mobile.header.privacyChoices", [0.75, 1]]])}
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
      {/* A resent push (same delivery id) is shown once: repeats leave the tray (ACA-2252). */}
      <PushRepeatGuard />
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
      {signedIn ? <AppActivityPing /> : null}
      <MotionConfig />
      {children}
    </ThemeRuntime>
  );
}

export default withErrorReporting(RootLayout);

/**
 * The app's last boundary: a screen that throws with no route boundary below it shows the brand's
 * error state with "Try again" (src/components/app-error-screen/app-error-screen.tsx), never a blank or developer screen.
 * The root layout's providers are gone when it renders, so it brings the two the message needs.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <AppI18n>
      <HeroUINativeProviderRaw config={heroConfig}>
        <AppErrorScreen error={error} retry={retry} />
      </HeroUINativeProviderRaw>
    </AppI18n>
  );
}

function RootLayout() {
  // FA-14: React Query's onlineManager follows the phone's real connection, so the app's offline
  // gates (`useIsOnline`) and the mutation queue's replay-on-reconnect fire. Connected once.
  useEffect(() => connectOnlineManager(expoNetworkSource), []);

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
                          <FormatPreferences>
                            <AppAnalytics>
                              {/* Spec 043: the academy theme + the member's appearance. */}
                              <SessionThemeRuntime>
                                {/* Academorix AI: one assistant sheet for the whole app. */}
                                <AssistantProvider>
                                  <ToastProvider
                                    defaultProps={{ placement: "top", isSwipeable: true }}
                                    maxVisibleToasts={FEEDBACK_MAX_VISIBLE.phone}
                                  >
                                    <MutationQueueProvider>
                                      <RootStack />
                                      {/* The assistant sheet: inside ToastProvider (its chat uses toasts). */}
                                      <AssistantSheetHost />
                                      {/* Formatting bar pinned above the keyboard (row 4.23). */}
                                      <KeyboardBarHost />
                                    </MutationQueueProvider>
                                  </ToastProvider>
                                </AssistantProvider>
                              </SessionThemeRuntime>
                            </AppAnalytics>
                          </FormatPreferences>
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
