import { useSyncExternalStore } from "react";
import {
  ReduceMotion,
  ReducedMotionConfig,
  useReducedMotion as useSystemReducedMotion,
} from "react-native-reanimated";

/*
 * Reduce motion (spec 057 V.24): the member's `appearance.reduceMotion` (system | reduce | full,
 * applied by `PreferencesSync`) overrides the device setting. Every screen reads
 * `useReducedMotion` from here (`haptics.test.ts` checks it), and `MotionConfig` gives
 * Reanimated's own animations (layout entering / exiting, withTiming) the same answer.
 */

export type MotionPreference = "system" | "reduce" | "full";

let preference: MotionPreference = "system";
const listeners = new Set<() => void>();

export function setMotionPreference(next: MotionPreference) {
  if (next === preference) return;
  preference = next;
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const usePreference = () => useSyncExternalStore(subscribe, () => preference);

export const resolveReducedMotion = (p: MotionPreference, system: boolean) =>
  p === "system" ? system : p === "reduce";

export function useReducedMotion(): boolean {
  const system = useSystemReducedMotion();
  return resolveReducedMotion(usePreference(), system);
}

const MODE = {
  system: ReduceMotion.System,
  reduce: ReduceMotion.Always,
  full: ReduceMotion.Never,
} as const;

export function MotionConfig() {
  return <ReducedMotionConfig mode={MODE[usePreference()]} />;
}
