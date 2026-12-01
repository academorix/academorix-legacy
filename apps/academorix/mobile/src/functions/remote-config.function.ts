import { memberModules, type MemberConfig, type ModuleKey } from "@academorix/api";
import * as Application from "expo-application";
import Constants from "expo-constants";
import { File, Paths } from "expo-file-system";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";

import { createConfigStore } from "./config-store.function";

/*
 * Remote config on the mobile app (spec 042): the Cached Config in the backup-excluded cache
 * directory (config-store.ts), the live module set `moduleOn` reads (src/functions/config.function.ts) and the
 * maintenance gate the http client asks (src/functions/live.function.ts).
 */

export const APP_PLATFORM: "ios" | "android" = Platform.OS === "ios" ? "ios" : "android";

/** The native build's version (what the stores compare); the Expo config's in Expo Go. */
export const APP_VERSION: string =
  Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? "0.0.0";

export const configStore = createConfigStore({
  read(name) {
    const f = new File(Paths.cache, name);
    return f.exists ? f.textSync() : null;
  },
  write(name, text) {
    const f = new File(Paths.cache, name);
    f.write(text);
  },
  remove(name) {
    const f = new File(Paths.cache, name);
    if (f.exists) f.delete();
  },
});

// --- live state ------------------------------------------------------------------------------

let modules: ReadonlySet<ModuleKey> | null = memberModules(configStore.member()?.payload);
let version = 0;
let maintenance: string | null = null;
const listeners = new Set<() => void>();

export const liveModules = (): ReadonlySet<string> | null => modules;

export function setLiveMember(config: MemberConfig | null): void {
  const next = memberModules(config);
  const same =
    next === modules ||
    (next !== null &&
      modules !== null &&
      next.size === modules.size &&
      [...next].every((k) => modules!.has(k)));
  if (same) return;
  modules = next;
  version++;
  for (const l of listeners) l();
}

/** Re-render on a module-set change (tabs, the coming-soon redirect). */
export function useLiveModulesVersion(): number {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => version,
  );
}

export const maintenanceBlock = (): string | null => maintenance;

export function setMaintenance(status: { state: string; message: string | null } | null): void {
  maintenance = status?.state === "maintenance" ? (status.message ?? "") : null;
}

/** Sign-out (6.5): drop the Member Config, keep the Bootstrap Config. */
export function forgetMemberConfig(): void {
  configStore.clearMember();
  setLiveMember(null);
}
