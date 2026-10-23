import * as Notifications from "expo-notifications";
import { Redirect, usePathname, useRouter, type Href } from "expo-router";
import { LockKeyhole } from "lucide-react-native";
import { useEffect, useState } from "react";
import { AppState, Platform, View } from "react-native";

import { Icon } from "@/components/ui/icon";

import { useBiometrics } from "./biometrics";
import {
  clearPendingLink,
  needsPrivacyCover,
  notificationPath,
  peekPendingLink,
  rememberLink,
  routeFor,
} from "./deep-link";
import { hiddenModuleAt } from "./modules";
import type { Status } from "./session";

/**
 * Notification taps (spec 050, 16.4): opens the push's `data.deepLink`, or "Coming soon" when its
 * module is off. A tap that starts the app from closed arrives as the last response once JS
 * runs; a tap while signed out is kept and resumed after sign-in (see `HomeRedirect`).
 */
export function NotificationTaps({ status }: { status: Status }) {
  if (Platform.OS === "web") return null;
  return <NotificationTapsNative status={status} />;
}

function NotificationTapsNative({ status }: { status: Status }) {
  const router = useRouter();
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!response || status === "loading") return;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    Notifications.clearLastNotificationResponse();
    const path = notificationPath(response.notification.request.content.data);
    if (status === "signedIn") router.push(routeFor(path, hiddenModuleAt));
    else rememberLink(path);
  }, [response, status, router]);
  return null;
}

/**
 * Drops a remembered link once it has opened by itself (an already signed-in cold start lets
 * expo-router route it directly), so it can't resurface on a later sign-in.
 */
export function useSettlePendingLink(signedIn: boolean): void {
  const pathname = usePathname();
  useEffect(() => {
    if (signedIn && peekPendingLink()?.split("?")[0] === pathname) clearPendingLink();
  }, [signedIn, pathname]);
}

/**
 * The last step of the signed-in entry: the link opened before sign-in, else `home`. Render it
 * only once signed in, so a signed-out visit to the entry never consumes the link.
 */
export function HomeRedirect({ home }: { home: Href }) {
  const [target] = useState<Href>(() => {
    const pending = peekPendingLink();
    return pending ? routeFor(pending, hiddenModuleAt) : home;
  });
  useEffect(() => clearPendingLink(), []);
  return <Redirect href={target} />;
}

/**
 * Covers the app switcher snapshot (iOS sends "inactive" before taking it) on medical, pickup,
 * safeguarding and incident screens, and on every screen when the biometric lock is on.
 * shortcut: Android snapshots are taken before JS sees "background", so the cover may miss them
 * there; upgrade to FLAG_SECURE (expo-screen-capture) on those screens if QA sees one leak.
 */
export function PrivacyCover({
  signedIn,
  coverAll = false,
}: {
  signedIn: boolean;
  /** A shared desk with the academy's privacy cover on: every screen (row 4.40). */
  coverAll?: boolean;
}) {
  const pathname = usePathname();
  const { prefs } = useBiometrics();
  const [away, setAway] = useState(AppState.currentState !== "active");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setAway(s !== "active"));
    return () => sub.remove();
  }, []);
  if (!signedIn || !away || !needsPrivacyCover(pathname, !!prefs?.unlock || coverAll)) return null;
  return (
    <View
      className="absolute inset-0 items-center justify-center bg-background"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="privacyCover"
    >
      <View className="size-16 items-center justify-center rounded-full bg-accent-soft">
        <Icon as={LockKeyhole} size={30} />
      </View>
    </View>
  );
}
