import type { BiometricKind, BiometricReason, BiometricResult } from "@academorix/identity";
import * as SecureStore from "expo-secure-store";
import { Button } from "heroui-native";
import { LockKeyhole } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState, Platform, Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { Title } from "@/src/components/ui/typography";

import { useT } from "../i18n/i18n";
import type { T } from "../../types/message.type";

import { PAYMENTS_KEY, UNLOCK_KEY } from "../../functions/biometric-keys.function";
import { noteDeskActivity } from "../../functions/desk-activity.function";
import { biometricGate } from "../../functions/identity.function";

/*
 * Face ID preferences + the two uses of the BiometricGate:
 * - app unlock (opt-in): after the app has been in the background for LOCK_AFTER_MS, a cover
 *   hides the screen until Face ID (or the passcode) succeeds;
 * - payment re-auth (on by default when the phone has Face ID or a passcode): `confirmWithBiometrics`
 *   runs before a payment is sent. The server still decides; this only proves the phone's owner
 *   is holding it.
 */

const LOCK_AFTER_MS = 30_000;

export interface BiometricPrefs {
  unlock: boolean;
  payments: boolean;
}

async function readPrefs(): Promise<BiometricPrefs> {
  const [unlock, payments] = await Promise.all([
    SecureStore.getItemAsync(UNLOCK_KEY).catch(() => null),
    SecureStore.getItemAsync(PAYMENTS_KEY).catch(() => null),
  ]);
  return { unlock: unlock === "1", payments: payments !== "0" };
}

/** The stored preferences, for code outside React (the permission primer). */
export const readBiometricPrefs = readPrefs;

const listeners = new Set<(p: BiometricPrefs) => void>();

export async function setBiometricPref(key: keyof BiometricPrefs, on: boolean): Promise<void> {
  await SecureStore.setItemAsync(
    key === "unlock" ? UNLOCK_KEY : PAYMENTS_KEY,
    on ? "1" : "0",
  ).catch(() => undefined);
  const next = await readPrefs();
  listeners.forEach((l) => l(next));
}

export function useBiometrics() {
  const [prefs, setPrefs] = useState<BiometricPrefs | null>(null);
  const [kind, setKind] = useState<BiometricKind | null>(null);
  useEffect(() => {
    void readPrefs().then(setPrefs);
    void biometricGate.available().then(setKind);
    listeners.add(setPrefs);
    return () => void listeners.delete(setPrefs);
  }, []);
  return { prefs, kind };
}

/**
 * The method's name as the phone calls it: Face ID / Touch ID are Apple's product names (never
 * translated); Android says face unlock / fingerprint. `t` words everything but the product names.
 */
export function biometricName(kind: BiometricKind | null, t?: T, os: string = Platform.OS): string {
  const ios = os === "ios";
  if (kind === "device_credential") return t ? t("mobile.biometrics.passcode") : "your passcode";
  if (kind === "fingerprint")
    return ios ? "Touch ID" : t ? t("mobile.biometrics.fingerprint") : "fingerprint";
  if (kind === "iris") return t ? t("mobile.biometrics.iris") : "iris";
  return ios ? "Face ID" : t ? t("mobile.biometrics.faceUnlock") : "face unlock";
}

/**
 * Re-auth before a sensitive action. Resolves ok when the person has turned payment re-auth off
 * or the phone has nothing to check with (the server-side checks still apply).
 */
export async function confirmWithBiometrics(
  reason: BiometricReason,
  prompt: string,
): Promise<BiometricResult> {
  const prefs = await readPrefs();
  if (reason === "payment" && !prefs.payments) return { ok: true };
  if ((await biometricGate.available()) === "none") return { ok: true };
  return biometricGate.authenticate({ reason, prompt });
}

// Per JS runtime, not per mount: a remount of the root (session refresh, fonts) must not
// re-lock, and a cold start locks exactly once.
const runtime = {
  coldStartChecked: false,
  coldStartAwaitingSession: false,
  backgroundedAt: null as number | null,
  locked: false,
};

/**
 * Wraps the app: shows the lock cover when unlock is on and the app comes back after a while.
 * On a shared desk (row 4.40) the lock is always on, also locks after `desk.relockMs` without
 * a touch, and follows the academy's unlock method.
 */
export function BiometricLock({
  children,
  enabled,
  onSignOut,
  desk = { active: false, relockMs: LOCK_AFTER_MS, allowPasscode: true },
  required = false,
}: {
  children: ReactNode;
  enabled: boolean;
  /** "Sign in another way": ends the session, so a locked-out phone can still sign in again. */
  onSignOut?: () => Promise<void>;
  desk?: { active: boolean; relockMs: number; allowPasscode: boolean };
  /** Lock whatever the member's own setting says (staff persona, spec 054 Requirement 11.3). */
  required?: boolean;
}) {
  const [lockedState, setLockedState] = useState(runtime.locked);
  const setLocked = useCallback((v: boolean) => {
    runtime.locked = v;
    setLockedState(v);
  }, []);
  const locked = enabled && lockedState;
  const [kind, setKind] = useState<BiometricKind | null>(null);
  const t = useT();
  const prompting = useRef(false);
  const deskRef = useRef(desk);
  useEffect(() => {
    deskRef.current = desk;
  }, [desk]);
  const requiredRef = useRef(required);
  useEffect(() => {
    requiredRef.current = required;
  }, [required]);
  // Locks on return / launch: the member's own opt-in, or always on a shared desk / in staff mode.
  const shouldLock = useCallback(
    (p: BiometricPrefs) => p.unlock || deskRef.current.active || requiredRef.current,
    [],
  );

  const unlock = useCallback(async () => {
    if (prompting.current) return;
    prompting.current = true;
    const r = await biometricGate.authenticate({
      reason: "unlock",
      prompt: t("mobile.biometrics.unlockPrompt"),
      allowPasscode: deskRef.current.active ? deskRef.current.allowPasscode : undefined,
    });
    prompting.current = false;
    // A real unlock is use of the desk (its idle sign-out counts from here).
    if (r.ok) noteDeskActivity();
    if (r.ok || r.reason === "unavailable" || r.reason === "not_enrolled") setLocked(false);
  }, [setLocked, t]);

  useEffect(() => {
    void biometricGate.available().then(setKind);
    // Cold start counts as "coming back".
    if (!runtime.coldStartChecked) {
      runtime.coldStartChecked = true;
      void readPrefs().then((p) => {
        if (shouldLock(p)) setLocked(true);
        // The session (and so `required`) usually loads after the prefs: decide on its first load.
        else runtime.coldStartAwaitingSession = true;
      });
    }
    const sub = AppState.addEventListener("change", (state) => {
      // The Face ID sheet itself sends the app inactive — only a real background counts.
      if (state === "background") runtime.backgroundedAt = Date.now();
      if (state === "active" && runtime.backgroundedAt !== null) {
        const away = Date.now() - runtime.backgroundedAt;
        runtime.backgroundedAt = null;
        const after = deskRef.current.active
          ? Math.min(LOCK_AFTER_MS, deskRef.current.relockMs)
          : LOCK_AFTER_MS;
        if (away >= after)
          void readPrefs().then((p) => {
            if (shouldLock(p)) setLocked(true);
          });
      }
    });
    return () => sub.remove();
  }, [setLocked, shouldLock]);

  // Cold start into staff mode locks too (Requirement 11.3), even though the persona arrives late.
  useEffect(() => {
    if (!enabled || !runtime.coldStartAwaitingSession) return;
    runtime.coldStartAwaitingSession = false;
    // oxlint-disable-next-line react/set-state-in-effect -- a cold start into staff mode locks once the persona arrives (Requirement 11.3); the lock is state other screens read
    if (required) setLocked(true);
  }, [enabled, required, setLocked]);

  // Shared desk: lock after the academy's idle time without a touch.
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deskIdle = enabled && desk.active && !lockedState;
  const touched = useCallback(() => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = deskIdle ? setTimeout(() => setLocked(true), desk.relockMs) : null;
  }, [deskIdle, desk.relockMs, setLocked]);
  useEffect(() => {
    touched();
    return () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
  }, [touched]);
  // A touch also restarts the desk's idle sign-out count (`SharedDeskIdleSignOut`).
  const onDeskTouch = useCallback(() => {
    noteDeskActivity();
    touched();
  }, [touched]);

  useEffect(() => {
    if (locked) void unlock();
  }, [locked, unlock]);

  return (
    <View className="flex-1" onTouchStart={deskIdle ? onDeskTouch : undefined}>
      {children}
      {locked ? (
        <View
          className="absolute inset-0 items-center justify-center gap-5 bg-background px-8"
          accessibilityViewIsModal
          testID="biometricLock.cover"
        >
          <View className="size-16 items-center justify-center rounded-full bg-accent-soft">
            <Icon as={LockKeyhole} size={30} />
          </View>
          <Title className="text-center">{t("mobile.biometrics.locked")}</Title>
          <Text className="text-center font-body text-sm text-muted">
            {t("mobile.biometrics.useToSee", { method: biometricName(kind, t) })}
          </Text>
          <Button
            size="lg"
            onPress={() => void unlock()}
            accessibilityLabel={t("mobile.biometrics.unlock")}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.settings.unlockWith", { method: biometricName(kind, t) })}
            </Button.Label>
          </Button>
          {onSignOut ? (
            <Button
              variant="ghost"
              testID="biometricLock.signOut"
              onPress={() =>
                void onSignOut().then(() => {
                  runtime.locked = false;
                  setLockedState(false);
                })
              }
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.biometrics.otherWay")}
              </Button.Label>
            </Button>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
