import type { Persona } from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import * as Notifications from "expo-notifications";
import { Redirect, usePathname, useRouter, type Href } from "expo-router";
import { LockKeyhole } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { setHiddenInRecents } from "@/modules/privacy-screen";

import { api } from "../../functions/api.function";
import { useBiometrics } from "../biometrics/biometrics";
import {
  clearPendingLink,
  hideInRecents,
  needsPrivacyCover,
  notificationTarget,
  peekPendingLink,
  planNotificationTap,
  rememberLink,
  rememberTap,
  routeFor,
  takePendingTap,
  type NotificationTarget,
  type RouteTarget,
  type TapPlan,
} from "../../functions/deep-link.function";
import * as Haptics from "../../functions/haptics.function";
import { hiddenModuleAt } from "../../functions/modules.function";
import { PERSONAS } from "../../functions/persona.function";
import { useSession, type Status } from "../session/session";

/**
 * A path from a push, a link or the pending-link store as an expo-router `Href`. It is only known at
 * run time, so the generated typed routes (`.expo/types/router.d.ts`) can't name it; without them
 * `Href` is any string and this is a no-op. The server re-checks every read behind the route.
 */
function hrefOf(target: RouteTarget): Href {
  return target as Href;
}

/**
 * Notification taps (spec 050, 16.4; spec 054 10.2): opens the push's `data.deepLink`, or "Coming
 * soon" when its module is off, after switching to the academy and persona the push names when
 * the member holds them. A tap that starts the app from closed arrives as the last response once
 * JS runs; a tap while signed out is kept and resumed after sign-in (see `HomeRedirect`).
 */
export function NotificationTaps({ status }: { status: Status }) {
  if (Platform.OS === "web") return null;
  return <NotificationTapsNative status={status} />;
}

function NotificationTapsNative({ status }: { status: Status }) {
  const response = Notifications.useLastNotificationResponse();
  const open = useOpenNotificationTarget();
  // The opener changes with the session (persona, academy); a tap is handled once, by the latest.
  const openRef = useRef(open);
  const handled = useRef<string | null>(null);
  useEffect(() => {
    openRef.current = open;
  }, [open]);
  useEffect(() => {
    if (!response || status === "loading") return;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const id = response.notification.request.identifier;
    if (handled.current === id) return;
    handled.current = id;
    Notifications.clearLastNotificationResponse();
    const target = notificationTarget(response.notification.request.content.data);
    if (status === "signedIn") void openRef.current(target);
    else {
      // The path resumes after sign-in (`HomeRedirect`); the academy and persona with it.
      rememberLink(target.path);
      rememberTap(target);
    }
  }, [response, status]);
  // A tap kept while signed out: once signed in, switch academy / persona if it asks for one.
  useEffect(() => {
    if (status !== "signedIn") return;
    const kept = takePendingTap();
    if (kept) void openRef.current(kept, { onlyWhenSwitching: true });
  }, [status]);
  return null;
}

/**
 * Opens a notification target (spec 054 Requirement 10.2, row 15.12). The membership check reads
 * `/identity/me` fresh (a cached list may still name an academy the member has left; offline, the
 * session's copy), then `planNotificationTap` decides: switch academy through the tenancy
 * provider (`identity.switchTenant`, which checks the membership again), enter the persona that
 * owns the screen, and open the record on top of that persona's home. A refused switch opens the
 * inbox with no detail. The server re-checks every read behind the record.
 */
function useOpenNotificationTarget() {
  const router = useRouter();
  const { me, persona, reload, setPersona } = useSession();
  const { switchTenant } = useTenant();
  return useCallback(
    async (target: NotificationTarget, opts?: { onlyWhenSwitching?: boolean }) => {
      const fresh = await api.me().catch(() => me);
      const plan: TapPlan = fresh
        ? planNotificationTap(target, fresh, persona)
        : { tenantId: null, persona: null, path: target.path };
      const switching = plan.tenantId !== null || plan.persona !== null;
      if (opts?.onlyWhenSwitching && !switching) return;
      let landed: Persona | null = persona;
      try {
        if (plan.tenantId) {
          await switchTenant(plan.tenantId);
          landed = await reload(plan.persona);
        } else if (plan.persona) {
          await setPersona(plan.persona);
          landed = plan.persona;
        }
      } catch {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        router.push("/notifications");
        return;
      }
      // The persona the screen needs was not granted there (a staff push for an academy where the member
      // holds no staff role): their own home with the inbox on top, never the record.
      if (plan.persona && landed !== plan.persona) {
        if (router.canDismiss()) router.dismissAll();
        if (landed) router.replace(PERSONAS[landed].root);
        router.push("/notifications");
        return;
      }
      const href = hrefOf(routeFor(plan.path, hiddenModuleAt));
      if (!switching || !landed) {
        router.push(href);
        return;
      }
      // A new academy or persona: its home underneath, the record on top (back returns home).
      if (router.canDismiss()) router.dismissAll();
      router.replace(PERSONAS[landed].root);
      if (plan.path !== PERSONAS[landed].root) router.push(href);
    },
    [router, me, persona, reload, setPersona, switchTenant],
  );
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
    return pending ? hrefOf(routeFor(pending, hiddenModuleAt)) : home;
  });
  useEffect(() => clearPendingLink(), []);
  return <Redirect href={target} />;
}

/**
 * Covers the app switcher snapshot on medical, pickup, safeguarding and incident screens, and on
 * every screen when the biometric lock is on. iOS sends "inactive" before taking the snapshot, so
 * the cover below is drawn in time. Android snapshots before JS sees "background", so while such
 * a screen is open the window is also kept out of recents natively (`modules/privacy-screen`).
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
  const hidden = hideInRecents(pathname, signedIn, !!prefs?.unlock || coverAll);
  useEffect(() => {
    void setHiddenInRecents(hidden);
  }, [hidden]);
  // Leaving the tree (the root layout unmounting) shows the app in recents again.
  useEffect(() => () => void setHiddenInRecents(false), []);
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
