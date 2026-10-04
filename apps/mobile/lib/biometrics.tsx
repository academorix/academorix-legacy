import type { BiometricKind, BiometricReason, BiometricResult } from "@academorix/identity";
import * as SecureStore from "expo-secure-store";
import { Button } from "heroui-native";
import { LockKeyhole } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Title } from "@/components/ui/typography";

import { useT } from "./i18n";
import type { T } from "./message";

import { biometricGate } from "./identity";

/*
 * Face ID preferences + the two uses of the BiometricGate:
 * - app unlock (opt-in): after the app has been in the background for LOCK_AFTER_MS, a cover
 *   hides the screen until Face ID (or the passcode) succeeds;
 * - payment re-auth (on by default when the phone has Face ID or a passcode): `confirmWithBiometrics`
 *   runs before a payment is sent. The server still decides; this only proves the phone's owner
 *   is holding it.
 */

const UNLOCK_KEY = "academorix.biometric.unlock";
const PAYMENTS_KEY = "academorix.biometric.payments";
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

/** `t` is needed only for the passcode wording; Face ID / Touch ID are product names. */
export function biometricName(kind: BiometricKind | null, t?: T): string {
  if (kind === "face") return "Face ID";
  if (kind === "fingerprint") return "Touch ID";
  if (kind === "device_credential" && t) return t("mobile.biometrics.passcode");
  if (kind === "device_credential") return "your passcode";
  return "Face ID";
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
const runtime = { coldStartChecked: false, backgroundedAt: null as number | null, locked: false };

/** Wraps the app: shows the lock cover when unlock is on and the app comes back after a while. */
export function BiometricLock({ children, enabled }: { children: ReactNode; enabled: boolean }) {
  const [lockedState, setLockedState] = useState(runtime.locked);
  const setLocked = useCallback((v: boolean) => {
    runtime.locked = v;
    setLockedState(v);
  }, []);
  const locked = enabled && lockedState;
  const [kind, setKind] = useState<BiometricKind | null>(null);
  const t = useT();
  const prompting = useRef(false);

  const unlock = useCallback(async () => {
    if (prompting.current) return;
    prompting.current = true;
    const r = await biometricGate.authenticate({
      reason: "unlock",
      prompt: t("mobile.biometrics.unlockPrompt"),
    });
    prompting.current = false;
    if (r.ok || r.reason === "unavailable" || r.reason === "not_enrolled") setLocked(false);
  }, [setLocked, t]);

  useEffect(() => {
    void biometricGate.available().then(setKind);
    // Cold start counts as "coming back".
    if (!runtime.coldStartChecked) {
      runtime.coldStartChecked = true;
      void readPrefs().then((p) => {
        if (p.unlock) setLocked(true);
      });
    }
    const sub = AppState.addEventListener("change", (state) => {
      // The Face ID sheet itself sends the app inactive — only a real background counts.
      if (state === "background") runtime.backgroundedAt = Date.now();
      if (state === "active" && runtime.backgroundedAt !== null) {
        const away = Date.now() - runtime.backgroundedAt;
        runtime.backgroundedAt = null;
        if (away >= LOCK_AFTER_MS)
          void readPrefs().then((p) => {
            if (p.unlock) setLocked(true);
          });
      }
    });
    return () => sub.remove();
  }, [setLocked]);

  useEffect(() => {
    if (locked) void unlock();
  }, [locked, unlock]);

  return (
    <View className="flex-1">
      {children}
      {locked ? (
        <View
          className="absolute inset-0 items-center justify-center gap-5 bg-background px-8"
          accessibilityViewIsModal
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
        </View>
      ) : null}
    </View>
  );
}
