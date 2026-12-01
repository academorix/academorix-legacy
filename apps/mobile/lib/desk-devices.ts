import AsyncStorage from "@react-native-async-storage/async-storage";
import type { DeviceConfigs, DeviceKey } from "@academorix/peripherals";
import { useEffect, useSyncExternalStore } from "react";

import { MOBILE_DESK_DEVICES_KEY, withSavedDevice } from "@/peripherals";

/*
 * This phone's saved desk device settings (ACA-2792 waves h4 and h5): the JSON under `MOBILE_DESK_DEVICES_KEY`, read
 * once from AsyncStorage and shared by every screen, so turning a device on in one place (the Tap to Pay set-up)
 * reaches `useDeskPeripherals` everywhere at once. Device-local settings only (no personal data, no secret); the
 * academy's Ops switches are the server's and never stored here. Until the first read finishes, `null` (every device
 * off).
 */

let saved: string | null = null;
let loaded = false;
const listeners = new Set<() => void>();

const emit = () => {
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The saved settings JSON, shared across screens; null until read (every device off). */
export function useSavedDeskDevices(): string | null {
  useEffect(() => {
    if (loaded) return;
    loaded = true;
    AsyncStorage.getItem(MOBILE_DESK_DEVICES_KEY).then(
      (text) => {
        saved = text;
        emit();
      },
      () => undefined,
    );
  }, []);
  return useSyncExternalStore(
    subscribe,
    () => saved,
    () => null,
  );
}

/** Saves `device`'s setting on this phone and tells every screen; rejects when storage fails. */
export async function saveDeskDevice<K extends DeviceKey>(
  device: K,
  config: DeviceConfigs[K],
): Promise<void> {
  const current = loaded ? saved : await AsyncStorage.getItem(MOBILE_DESK_DEVICES_KEY);
  const next = withSavedDevice(current, device, config);
  await AsyncStorage.setItem(MOBILE_DESK_DEVICES_KEY, next);
  saved = next;
  loaded = true;
  emit();
}
