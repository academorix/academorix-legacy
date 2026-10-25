import {
  memberModules,
  type BootstrapConfig,
  type Cached,
  type MemberConfig,
  type ModuleKey,
} from "@academorix/api";
import { useSyncExternalStore } from "react";

import pkg from "../../package.json";

/*
 * Remote config on the console (spec 042) — the browser side of the Cached Config and the live
 * state the rest of the console reads synchronously:
 *
 *   - Cached Config in localStorage (6.7): the last Bootstrap Config, and the last Member Config
 *     per academy, each with the time received; the installed PWA and the browser share it. The
 *     PWA precaches the shell only, never these payloads.
 *   - the live module set (5.5): `moduleOn` (lib/config.ts) asks `liveModules()`, so a changed
 *     Member Config re-gates the navigation without a reload; `useLiveModulesVersion` re-renders
 *     the components that gate on it.
 *   - the maintenance gate (1.3): `maintenanceBlock()` feeds `createHttpClient({ blocked })`.
 *
 * Storage can throw (private mode, blocked site data): every access is guarded and the console
 * renders without it.
 */

export const APP_VERSION: string = pkg.version;

const BOOTSTRAP_KEY = "academorix.config.bootstrap";
const MEMBER_KEY = (tenantId: string) => `academorix.config.member.${tenantId}`;
const LAST_TENANT_KEY = "academorix.config.member.last";
const NOTICE_KEY = "academorix.config.update-notice";

function read<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full or blocked: the next start fetches instead
  }
}

function remove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export const cachedBootstrap = () => read<Cached<BootstrapConfig>>(BOOTSTRAP_KEY);

export const storeBootstrap = (payload: BootstrapConfig, now = Date.now()) =>
  write(BOOTSTRAP_KEY, { payload, storedAt: now } satisfies Cached<BootstrapConfig>);

/** The last academy's Member Config (the session's academy isn't known before `me`). */
export function cachedMember(tenantId?: string | null): Cached<MemberConfig> | null {
  const id = tenantId ?? read<string>(LAST_TENANT_KEY);
  return id ? read<Cached<MemberConfig>>(MEMBER_KEY(id)) : null;
}

export function storeMember(payload: MemberConfig, now = Date.now()): void {
  const id = payload.academy?.id;
  if (!id) return;
  write(MEMBER_KEY(id), { payload, storedAt: now } satisfies Cached<MemberConfig>);
  write(LAST_TENANT_KEY, id);
}

/** Sign-out: forget every academy's Member Config; the Bootstrap Config stays. */
export function clearMemberCaches(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k?.startsWith("academorix.config.member.")) keys.push(k);
    }
    for (const k of keys) remove(k);
  } catch {
    // ignore
  }
}

export const lastUpdateNotice = () => read<number>(NOTICE_KEY);
export const markUpdateNotice = (now = Date.now()) => write(NOTICE_KEY, now);

// --- live state ------------------------------------------------------------------------------

let modules: ReadonlySet<ModuleKey> | null = memberModules(cachedMember()?.payload);
let modulesVersion = 0;
let maintenance: string | null = null;
const listeners = new Set<() => void>();

/** The enabled module set from the latest Member Config (null = not known: build defaults). */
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
  modulesVersion++;
  for (const l of listeners) l();
}

/** Re-render on a module-set change (navigation, route gates). */
export function useLiveModulesVersion(): number {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => modulesVersion,
  );
}

let hostAcademy: string | null = null;
let tabAcademy: string | null = null;

/**
 * This tab's academy (`ten_…`) for `X-Tenant-Hint` (ADR 0014 §5): the one the page's host names
 * (`<slug>.` or a custom domain, resolved by the Bootstrap Config), else the one this tab
 * entered (CXF-001). The session row's active academy is shared by every tab, so without the hint a
 * switch in one tab would move another tab's writes to the new academy.
 */
export const hostTenantHint = (): string | null => hostAcademy ?? tabAcademy;

/** The academy this tab shows (from its tenancy snapshot); null when signed out. */
export function setTabAcademy(id: string | null): void {
  tabAcademy = id;
}

export function setHostAcademy(id: string | null): void {
  hostAcademy = id;
}

/** The maintenance message while the platform is in maintenance ("" = default text), else null. */
export const maintenanceBlock = (): string | null => maintenance;

export function setMaintenance(status: BootstrapConfig["status"] | null): void {
  maintenance = status?.state === "maintenance" ? (status.message ?? "") : null;
}
