import {
  useDeskBranch,
  useEffectiveSettings,
  useKioskAutoSignOutMinutes,
  useSaveSetting,
} from "@academorix/api/react";
import { kioskIdleState } from "@academorix/domain";
import { useActiveScope } from "@academorix/tenancy";
import * as Crypto from "expo-crypto";
import * as Device from "expo-device";
import * as SecureStore from "expo-secure-store";
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";

import {
  deskActivityRestored,
  lastDeskActivity,
  noteDeskActivity,
  restoreDeskActivity,
} from "../../functions/desk-activity.function";
import { useI18n } from "../i18n/i18n";
import { useSession } from "../session/session";
import {
  NOT_A_DESK,
  deskDevices,
  sharedDeskPolicy,
  shiftEndBetween,
  withDeskDevice,
  type SharedDeskPolicy,
} from "../../functions/shared-desk-policy.function";
import { useToast } from "../../functions/toast.function";

/*
 * Shared-desk mode on this device (row 4.40, OD-7). The academy registers the device in its
 * `frontDesk.sharedDesk.devices` list (Settings → Shared desk, admins only — the server decides
 * via `editable`); the lock, privacy cover, end-of-shift sign-out and action allow-list then
 * follow the academy's values. The device id is a random install id, never a hardware id.
 */

const DEVICE_ID_KEY = "academorix.device.id";
const LAST_SEEN_KEY = "academorix.sharedDesk.lastSeen";
const LAST_ACTIVITY_KEY = "academorix.sharedDesk.lastActivity";

let deviceId: Promise<string | null> | null = null;

function readDeviceId(): Promise<string | null> {
  deviceId ??= SecureStore.getItemAsync(DEVICE_ID_KEY)
    .then(async (id) => {
      if (id) return id;
      const fresh = Crypto.randomUUID();
      await SecureStore.setItemAsync(DEVICE_ID_KEY, fresh);
      return fresh;
    })
    .catch(() => null);
  return deviceId;
}

export function useDeviceId(): string | null {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => void readDeviceId().then(setId), []);
  return id;
}

/** This device's shared-desk policy (off unless the academy registered it). */
export function useSharedDesk(): SharedDeskPolicy {
  const { status } = useSession();
  const id = useDeviceId();
  const set = useEffectiveSettings(status === "signedIn" ? "user" : null);
  return status === "signedIn" ? sharedDeskPolicy(set.data?.entries, id) : NOT_A_DESK;
}

/** Settings → "This is a shared desk device": the academy-level list entry for this device. */
export function useSharedDeskRegistration() {
  const { t } = useI18n();
  const { toast } = useToast();
  const id = useDeviceId();
  const set = useEffectiveSettings("tenant");
  const save = useSaveSetting();
  const entry = set.data?.entries.find((e) => e.key === "frontDesk.sharedDesk.devices");
  const policy = sharedDeskPolicy(set.data?.entries, id);
  const toggle = (on: boolean) => {
    if (!entry || !id) return;
    const name = Device.deviceName ?? Device.modelName ?? "Device";
    save.mutate(
      {
        scope: "tenant",
        key: "frontDesk.sharedDesk.devices",
        value: withDeskDevice(deskDevices(entry.value), { id, name }, on),
        expectedVersion: entry.rowVersion,
      },
      {
        // A lost connection is not the engine's own English line: the label alone says it.
        onError: (e) =>
          toastFailure(toast, t("mobile.feedback.wentWrong"), e, {
            fallback: t("mobile.offline.needsConnection"),
          }),
      },
    );
  };
  const minutes = set.data?.entries.find(
    (e) => e.key === "frontDesk.sharedDesk.idleRelockMinutes",
  )?.value;
  return {
    policy,
    relockMinutes: typeof minutes === "number" ? minutes : 2,
    editable: !!entry?.editable && !!id,
    toggle,
    saving: save.isPending,
  };
}

/**
 * Signs a shared desk out after the academy's `frontDesk.kiosk.autoSignOutMinutes` without a
 * touch (spec 057 V.28; the desk branch's value when it overrides the academy's). It runs
 * beside the idle relock: the lock covers the screen after a couple of minutes, this ends the
 * session. Checked every 15 s, on return to the foreground and on launch — the last use is
 * kept, so a desk left unused while the app was closed still signs out. Mounted for every
 * session state: signing out (by anyone, any way) forgets the kept time, so the next person
 * starts a fresh count.
 */
export function SharedDeskIdleSignOut() {
  const { active } = useSharedDesk();
  const { status, signOut } = useSession();
  const signedIn = status === "signedIn";
  const { selectable } = useActiveScope();
  const { branchId } = useDeskBranch(selectable, signedIn && active);
  const minutes = useKioskAutoSignOutMinutes(branchId, signedIn && active);

  // Signing out forgets the kept time; signing in (not a cold start into a session) is use.
  const wasSignedOut = useRef(false);
  useEffect(() => {
    if (status === "signedOut") {
      wasSignedOut.current = true;
      void SecureStore.deleteItemAsync(LAST_ACTIVITY_KEY).catch(() => undefined);
    } else if (status === "signedIn" && wasSignedOut.current) {
      wasSignedOut.current = false;
      noteDeskActivity();
    }
  }, [status]);

  useEffect(() => {
    if (!signedIn || !active) return;
    let stopped = false;
    const check = async () => {
      if (!deskActivityRestored())
        restoreDeskActivity(
          Number(await SecureStore.getItemAsync(LAST_ACTIVITY_KEY).catch(() => null)),
        );
      if (stopped) return;
      if (kioskIdleState(lastDeskActivity(), Date.now(), minutes).state === "expired") {
        stopped = true;
        await SecureStore.deleteItemAsync(LAST_ACTIVITY_KEY).catch(() => undefined);
        noteDeskActivity();
        await signOut();
        return;
      }
      await SecureStore.setItemAsync(LAST_ACTIVITY_KEY, String(lastDeskActivity())).catch(
        () => undefined,
      );
    };
    void check();
    const timer = setInterval(() => void check(), 15_000);
    const sub = AppState.addEventListener("change", (s) => s === "active" && void check());
    return () => {
      stopped = true;
      clearInterval(timer);
      sub.remove();
    };
  }, [signedIn, active, minutes, signOut]);
  return null;
}

/**
 * Signs a shared desk out once the academy's end-of-shift time passes — checked every 30 s, on
 * return to the foreground and on launch (the last check is kept, so a shift end missed while
 * the app was closed still signs out).
 */
export function SharedDeskShiftEnd() {
  const { shiftEnd, active } = useSharedDesk();
  const { signOut } = useSession();
  useEffect(() => {
    if (!active || !shiftEnd) return;
    let stopped = false;
    const check = async () => {
      const now = Date.now();
      const last = Number(await SecureStore.getItemAsync(LAST_SEEN_KEY).catch(() => null)) || now;
      await SecureStore.setItemAsync(LAST_SEEN_KEY, String(now)).catch(() => undefined);
      if (!stopped && shiftEndBetween(shiftEnd, last, now)) {
        await SecureStore.deleteItemAsync(LAST_SEEN_KEY).catch(() => undefined);
        await signOut();
      }
    };
    void check();
    const timer = setInterval(() => void check(), 30_000);
    const sub = AppState.addEventListener("change", (s) => s === "active" && void check());
    return () => {
      stopped = true;
      clearInterval(timer);
      sub.remove();
    };
  }, [active, shiftEnd, signOut]);
  return null;
}
