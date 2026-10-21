import { isApiError } from "@academorix/api";
import { useEffectiveSettings, useSaveSetting } from "@academorix/api/react";
import * as Crypto from "expo-crypto";
import * as Device from "expo-device";
import * as SecureStore from "expo-secure-store";
import { useEffect, useState } from "react";
import { AppState } from "react-native";

import { useI18n } from "./i18n";
import { useSession } from "./session";
import {
  NOT_A_DESK,
  deskDevices,
  sharedDeskPolicy,
  shiftEndBetween,
  withDeskDevice,
  type SharedDeskPolicy,
} from "./shared-desk-policy";
import { useToast } from "./toast";

/*
 * Shared-desk mode on this device (row 4.40, OD-7). The academy registers the device in its
 * `frontDesk.sharedDesk.devices` list (Settings → Shared desk, admins only — the server decides
 * via `editable`); the lock, privacy cover, end-of-shift sign-out and action allow-list then
 * follow the academy's values. The device id is a random install id, never a hardware id.
 */

const DEVICE_ID_KEY = "academorix.device.id";
const LAST_SEEN_KEY = "academorix.sharedDesk.lastSeen";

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
        onError: (e) =>
          toast.show({
            variant: "danger",
            label: isApiError(e) ? e.message : t("settings.fw.loadError"),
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
