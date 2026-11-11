import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";

/*
 * Device flags for the first-run flow, one per person (TASKLIST 5.8): when "Skip for now" was
 * pressed on the verify-email screen, whether the checklist was hidden, whether the share-link
 * sheet was opened, whether this device confirmed an academy on the first run (spec 057 V.33),
 * whether this device saw the address unverified (the `email_verified` funnel step, row 20.16).
 * Timestamps only. Cleared on sign-out with the other per-user stores.
 */
export type FirstRunFlag =
  | "verifySkipped"
  | "checklistHidden"
  | "invited"
  | "academyPicked"
  | "verifyPending";
const FLAGS: readonly FirstRunFlag[] = [
  "verifySkipped",
  "checklistHidden",
  "invited",
  "academyPicked",
  "verifyPending",
];
const keyOf = (flag: FirstRunFlag, userId: string) => `academorix.firstrun.${flag}.${userId}`;

export async function getFirstRunFlag(flag: FirstRunFlag, userId: string): Promise<number | null> {
  const raw = await AsyncStorage.getItem(keyOf(flag, userId)).catch(() => null);
  return raw ? Number(raw) : null;
}

export const setFirstRunFlag = (flag: FirstRunFlag, userId: string) =>
  AsyncStorage.setItem(keyOf(flag, userId), String(Date.now())).catch(() => undefined);

export const clearFirstRunFlag = (flag: FirstRunFlag, userId: string) =>
  AsyncStorage.removeItem(keyOf(flag, userId)).catch(() => undefined);

export const clearFirstRun = (userId: string | null | undefined): Promise<void> =>
  userId
    ? Promise.all(
        FLAGS.map((f) => AsyncStorage.removeItem(keyOf(f, userId)).catch(() => undefined)),
      ).then(() => undefined)
    : Promise.resolve();

/** A flag's timestamp (null = not set, undefined = still reading); re-reads when the screen regains focus. */
export function useFirstRunFlag(flag: FirstRunFlag, userId: string | undefined) {
  const [value, setValue] = useState<number | null | undefined>(undefined);
  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      let live = true;
      void getFirstRunFlag(flag, userId).then((v) => live && setValue(v));
      return () => {
        live = false;
      };
    }, [flag, userId]),
  );
  return value;
}
