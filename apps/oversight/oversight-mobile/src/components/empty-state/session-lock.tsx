import type { BiometricKind, BiometricResult } from "@academorix/identity";
import { useSession } from "@academorix/oversight-api/react";
import * as Haptics from "expo-haptics";
import { Button, useThemeColor } from "heroui-native";
import { Fingerprint, LockKeyhole, ScanFace, type LucideIcon } from "lucide-react-native";
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState, Platform, StyleSheet, Text, View } from "react-native";
import { FullWindowOverlay } from "react-native-screens";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PersonAvatar } from "@/src/components/person-avatar/person-avatar";
import { phoneBiometricGate } from "@/src/functions/device/biometrics";
import { FLAGS } from "@/src/functions/flags";
import { useI18n, type AppKey } from "@/src/components/i18n/i18n";
import {
  INITIAL_LOCK,
  isCovered,
  lockApplies,
  lockReducer,
  triesLeft,
  unlockMethod,
  type LockState,
  type UnlockMethod,
} from "@/src/functions/session-lock";

/*
 * The biometric lock (ACA-1325, M0; board OversightSignInStates, frames 5 and 6), behind the flag
 * `oversight-mobile.biometricUnlock` (off in production, lib/flags.ts). It wraps the app's stack and
 * covers it whole while locked, while the app is away (the app switcher's picture) and before the
 * phone has said what it unlocks with. The rules are `lib/session-lock.ts`; this file is the screen
 * and the phone's prompt. The cover sits in a full-window overlay on iOS, so a sheet open when the
 * app left is covered too.
 */

const FLAG_ON = FLAGS["oversight-mobile.biometricUnlock"];

const UNLOCK_WITH: Record<UnlockMethod, AppKey> = {
  faceId: "oversight.mobile.unlock.with.faceId",
  touchId: "oversight.mobile.unlock.with.touchId",
  face: "oversight.mobile.unlock.with.face",
  fingerprint: "oversight.mobile.unlock.with.fingerprint",
  passcode: "oversight.mobile.unlock.with.passcode",
  other: "oversight.mobile.unlock.with.other",
};

const FAILED_TITLE: Record<UnlockMethod, AppKey> = {
  faceId: "oversight.mobile.unlock.failed.faceId",
  touchId: "oversight.mobile.unlock.failed.touchId",
  face: "oversight.mobile.unlock.failed.face",
  fingerprint: "oversight.mobile.unlock.failed.fingerprint",
  passcode: "oversight.mobile.unlock.failed.other",
  other: "oversight.mobile.unlock.failed.other",
};

const RETRY: Record<UnlockMethod, AppKey> = {
  faceId: "oversight.mobile.unlock.retry.faceId",
  touchId: "oversight.mobile.unlock.retry.touchId",
  face: "oversight.mobile.unlock.retry.face",
  fingerprint: "oversight.mobile.unlock.retry.fingerprint",
  passcode: "oversight.mobile.unlock.retry.other",
  other: "oversight.mobile.unlock.retry.other",
};

const ICON: Record<UnlockMethod, LucideIcon> = {
  faceId: ScanFace,
  face: ScanFace,
  touchId: Fingerprint,
  fingerprint: Fingerprint,
  passcode: LockKeyhole,
  other: LockKeyhole,
};

/**
 * Wraps the app: renders it as it is when the lock does not apply, and covers it with the unlock
 * screen when it does.
 *
 * @param props.children - The app's stack.
 */
export function SessionLock({ children }: { children: ReactNode }) {
  const session = useSession();
  const signedIn = Boolean(session.data);
  const { t } = useI18n();
  const gate = useMemo(
    () =>
      phoneBiometricGate({
        cancel: t("oversight.mobile.unlock.cancel"),
        fallback: t("oversight.mobile.unlock.usePasscode"),
      }),
    [t],
  );
  const [kind, setKind] = useState<BiometricKind | null>(null);
  const [lock, dispatch] = useReducer(lockReducer, INITIAL_LOCK);
  const [active, setActive] = useState(AppState.currentState === "active");
  const firstRead = useRef(true);
  const prompting = useRef(false);
  const applies = lockApplies(FLAG_ON, kind);

  // What the phone can unlock with, asked once (a passcode set later is read on the next launch).
  useEffect(() => {
    if (!FLAG_ON) return;
    let cancelled = false;
    void gate.available().then((k) => {
      if (!cancelled) setKind(k);
    });
    return () => {
      cancelled = true;
    };
  }, [gate]);

  // The session's answers: the first one since the app opened locks a kept session.
  useEffect(() => {
    if (!applies || session.isPending) return;
    dispatch({ type: "session", signedIn, firstRead: firstRead.current });
    firstRead.current = false;
  }, [applies, session.isPending, signedIn]);

  // Away and back: the time away decides; the cover shows the moment the app leaves.
  useEffect(() => {
    if (!applies) return;
    const sub = AppState.addEventListener("change", (next) => {
      const now = Date.now();
      setActive(next === "active");
      dispatch(next === "active" ? { type: "visible", at: now } : { type: "hidden", at: now });
    });
    return () => sub.remove();
  }, [applies]);

  const unlock = useCallback(async () => {
    if (prompting.current) return;
    prompting.current = true;
    try {
      const authority = session.data?.authority.shortName ?? "";
      const result: BiometricResult = await gate.authenticate({
        reason: "unlock",
        prompt: t("oversight.mobile.unlock.prompt", { authority }),
        allowPasscode: true,
      });
      dispatch({ type: "result", result });
      if (result.ok) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      else if (result.reason !== "cancelled")
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      prompting.current = false;
    }
  }, [gate, session.data, t]);

  // "Look at your phone to unlock it": the prompt opens by itself once each time the app locks.
  const asked = lock.phase === "locked" && (lock.failures > 0 || lock.lastFailure !== null);
  useEffect(() => {
    if (applies && active && lock.phase === "locked" && !asked) void unlock();
  }, [applies, active, lock.phase, asked, unlock]);

  const covered = isCovered({ flagOn: FLAG_ON, signedIn, kind, lock, active });
  if (!FLAG_ON) return children;

  const cover = !covered ? null : lock.phase === "locked" && kind && kind !== "none" ? (
    <UnlockScreen kind={kind} lock={lock} onUnlock={() => void unlock()} />
  ) : (
    <BlankCover />
  );
  return (
    <View style={styles.fill}>
      <View
        accessibilityElementsHidden={covered}
        importantForAccessibility={covered ? "no-hide-descendants" : "auto"}
        style={styles.fill}
      >
        {children}
      </View>
      {cover ? (
        Platform.OS === "ios" ? (
          <FullWindowOverlay>{cover}</FullWindowOverlay>
        ) : (
          <View style={StyleSheet.absoluteFill}>{cover}</View>
        )
      ) : null}
    </View>
  );
}

/** The cover while the app is away or the phone has not answered: the ground, nothing else. */
function BlankCover() {
  const { t } = useI18n();
  return (
    <View
      accessibilityLabel={t("oversight.mobile.unlock.hidden")}
      accessible
      className="bg-background"
      style={StyleSheet.absoluteFill}
    />
  );
}

/**
 * Frames 5 and 6: who is signed in, the one action to unlock, the passcode, and what happened when
 * the face or finger was not recognised (an icon in the danger tone and the words, never colour
 * alone).
 */
function UnlockScreen({
  kind,
  lock,
  onUnlock,
}: {
  kind: BiometricKind;
  lock: LockState;
  onUnlock: () => void;
}) {
  const { t, td, text } = useI18n();
  const session = useSession().data;
  const insets = useSafeAreaInsets();
  const [muted, danger] = useThemeColor(["muted", "danger"]);
  const method = unlockMethod(kind, Platform.OS);
  const Icon = ICON[method];
  const failed = lock.lastFailure !== null && lock.lastFailure !== "cancelled";
  const left = triesLeft(lock);
  const authority = session?.authority.shortName ?? "";

  const title = failed
    ? t(FAILED_TITLE[method])
    : t("oversight.mobile.unlock.title", { authority });
  const body = !failed
    ? t("oversight.mobile.unlock.body")
    : lock.lastFailure === "unavailable" || lock.lastFailure === "not_enrolled"
      ? t("oversight.mobile.unlock.unavailableBody")
      : left === 0 || method === "passcode"
        ? t("oversight.mobile.unlock.passcodeBody")
        : t("oversight.mobile.unlock.failedBody", { count: left });

  return (
    <View
      className="bg-background px-6"
      style={[
        StyleSheet.absoluteFill,
        { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 24 },
      ]}
    >
      <View className="w-full max-w-[460px] flex-1 gap-6 self-center">
        <Text className="font-body-semibold text-sm uppercase text-accent-soft-foreground">
          {t("oversight.mobile.unlock.brand", { authority })}
        </Text>
        <View className="items-center gap-4 pt-6">
          <View
            className={
              failed
                ? "size-20 items-center justify-center rounded-full bg-danger-soft"
                : "size-20 items-center justify-center rounded-full bg-surface"
            }
          >
            <Icon color={failed ? danger : muted} size={40} />
          </View>
          <Text
            accessibilityLiveRegion="polite"
            accessibilityRole="header"
            className="text-center font-heading-bold text-2xl text-foreground"
          >
            {title}
          </Text>
          <Text className="text-center font-body text-base text-muted">{body}</Text>
        </View>

        {session ? (
          <View accessible className="flex-row items-center gap-3 rounded-xl bg-surface p-4">
            <PersonAvatar picture={session.official.picture} seed={session.official.id} size="md" />
            <View className="flex-1 gap-0.5">
              <Text className="font-heading text-base text-foreground">
                {text(session.official.name)}
              </Text>
              <Text className="font-body text-sm text-muted">
                {t("oversight.mobile.unlock.who", {
                  role: td(`oversight.role.${session.official.role}`, session.official.role),
                })}
              </Text>
            </View>
          </View>
        ) : null}

        <View className="mt-auto gap-3">
          <Button
            accessibilityHint={t("oversight.mobile.unlock.hint")}
            size="lg"
            variant="primary"
            onPress={onUnlock}
          >
            <Button.Label>
              {t(failed && method !== "passcode" ? RETRY[method] : UNLOCK_WITH[method])}
            </Button.Label>
          </Button>
          {method !== "passcode" ? (
            <Button size="lg" variant="ghost" onPress={onUnlock}>
              <Button.Label>{t("oversight.mobile.unlock.usePasscode")}</Button.Label>
            </Button>
          ) : null}
          <Text className="text-center font-body text-xs text-muted">
            {t("oversight.mobile.unlock.footer")}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
