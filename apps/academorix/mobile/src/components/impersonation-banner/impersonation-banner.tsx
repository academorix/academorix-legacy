import { useExitSupportSession, useSupportSession } from "@academorix/api/react";
import * as Haptics from "@/src/functions/haptics.function";
import { Button, useThemeColor } from "heroui-native";
import { Headset, ShieldAlert } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, Alert, Text, View } from "react-native";
import {
  SafeAreaInsetsContext,
  useSafeAreaInsets,
  type EdgeInsets,
} from "react-native-safe-area-context";

import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { analytics } from "@/src/components/analytics/analytics";
import { useI18n } from "@/src/components/i18n/i18n";
import { useSession } from "@/src/components/session/session";
import { formatCountdown, onSupportSessionEnded } from "@/src/functions/support-session.function";

/**
 * The Impersonation Banner (spec 046, criteria 3.2, 3.8, 8.3). While an operator's support
 * session is open it sits above every screen: the member's name, a live countdown to the grant's
 * expiry and "Exit". It cannot be dismissed. While it shows, analytics drops session replay and
 * tags every event `impersonated: true`.
 *
 * `SupportFrame` wraps the root stack: the banner takes the status-bar inset and the screens below
 * see a zero top inset, so nothing is padded twice. It also ends the session when the server
 * answers "support access ended" (revoked / expired, 2.5) or the countdown reaches zero.
 */
export function SupportFrame({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { status, support, me, endSupportSession } = useSession();
  const insets = useSafeAreaInsets();
  const active = support && status === "signedIn";
  const marker = useSupportSession({ enabled: active });
  const actingFor = active ? (marker.data?.actingFor ?? null) : null;
  const ending = useRef(false);

  useEffect(() => {
    analytics.setImpersonated(active);
    if (active) ending.current = false;
    return () => analytics.setImpersonated(false);
  }, [active]);

  /** Drop the token, go to sign-in and say why — once, whichever signal arrives first. */
  const endedByServer = useCallback(() => {
    if (ending.current) return;
    ending.current = true;
    // Signed out: the root stack's guards take the app back to sign-in.
    void endSupportSession().then(() => Alert.alert(t("support.banner.ended")));
  }, [endSupportSession, t]);

  useEffect(
    () => (active ? onSupportSessionEnded(endedByServer) : undefined),
    [active, endedByServer],
  );

  if (!active) return children;
  // From the first screen (3.8): the member's name from `me` until the marker answers.
  const name = actingFor?.memberName ?? (me ? `${me.user.firstName} ${me.user.lastName}` : "");
  const inner: EdgeInsets = { ...insets, top: 0 };
  return (
    <View className="flex-1 bg-background">
      <ImpersonationBanner
        topInset={insets.top}
        name={name}
        expiresAt={actingFor?.expiresAt ?? null}
        sessionId={actingFor?.sessionId ?? null}
        special={actingFor?.special ?? false}
        onExpired={endedByServer}
        onExited={() => {
          ending.current = true;
        }}
      />
      <SafeAreaInsetsContext.Provider value={inner}>
        <View className="flex-1">{children}</View>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

function ImpersonationBanner({
  topInset,
  name,
  expiresAt,
  sessionId,
  special,
  onExpired,
  onExited,
}: {
  topInset: number;
  name: string;
  expiresAt: string | null;
  sessionId: string | null;
  special: boolean;
  onExpired: () => void;
  onExited: () => void;
}) {
  const { t, format } = useI18n();
  const { endSupportSession } = useSession();
  const exit = useExitSupportSession();
  const fg = useThemeColor("warning-foreground");
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!expiresAt) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [expiresAt]);

  const expired = !!expiresAt && new Date(expiresAt).getTime() <= now;
  useEffect(() => {
    if (expired) onExpired();
  }, [expired, onExpired]);

  const onExit = async () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onExited();
    try {
      if (sessionId) await exit.mutateAsync(sessionId);
    } catch {
      // Already ended server-side, or offline: the token is dropped locally either way.
    }
    await endSupportSession();
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    AccessibilityInfo.announceForAccessibility(t("support.banner.ended"));
  };

  const text = t("support.banner.text", { name });
  const time = expiresAt
    ? t("support.banner.countdown", {
        time: formatCountdown(expiresAt, now, (n, o) => format.number(n, o)),
      })
    : null;

  return (
    <View className="bg-warning px-4 pb-2.5" style={{ paddingTop: topInset + 6 }}>
      <View className="flex-row items-center gap-3">
        <View
          accessible
          accessibilityRole="summary"
          accessibilityLabel={[text, time, special ? t("support.banner.special") : null]
            .filter(Boolean)
            .join(". ")}
          className="flex-1 gap-0.5"
        >
          <View className="flex-row items-center gap-1.5">
            <Icon as={Headset} size={16} rawColor={fg} strokeWidth={2.25} />
            <Text
              className="flex-1 font-body-semibold text-sm text-warning-foreground"
              numberOfLines={2}
            >
              {text}
            </Text>
          </View>
          <View className="flex-row flex-wrap items-center gap-x-3 gap-y-0.5">
            {time ? (
              <Text
                className="font-body text-xs text-warning-foreground"
                style={{ fontVariant: ["tabular-nums"] }}
              >
                {time}
              </Text>
            ) : null}
            {special ? (
              <View className="flex-row items-center gap-1">
                <Icon as={ShieldAlert} size={12} rawColor={fg} strokeWidth={2.25} />
                <Text className="font-body-semibold text-xs text-warning-foreground">
                  {t("support.banner.special")}
                </Text>
              </View>
            ) : null}
          </View>
        </View>
        <Button
          size="sm"
          variant="secondary"
          isDisabled={exit.isPending}
          onPress={() => void onExit()}
          accessibilityLabel={t("support.banner.exit")}
        >
          {exit.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">{t("support.banner.exit")}</Button.Label>
        </Button>
      </View>
    </View>
  );
}
