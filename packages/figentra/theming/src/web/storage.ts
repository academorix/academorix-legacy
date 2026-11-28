/*
 * Pre-paint storage (5.1, 5.7): the last Theme Output per academy, and which academy was active,
 * in localStorage — the same keys in a tab and in the installed PWA (the service worker never
 * caches them). The key prefix is the app's (factories, not literals).
 */

import { PREPAINT_VERSION, type PrePaintRecord } from "./vars";

export interface ThemeStorage {
  readonly activeKey: string;
  themeKey(tenantId: string): string;
  read(tenantId: string): PrePaintRecord | null;
  write(tenantId: string, record: PrePaintRecord): void;
  /** The academy the pre-paint script paints for (null = none signed in). */
  setActive(tenantId: string | null): void;
  active(): string | null;
  /**
   * Forget every academy's stored theme and the active pointer (sign-out: on a shared machine a
   * stored theme is another academy's brand). Never touches the member's mode preference.
   */
  clearAll(): void;
}

type KV = Pick<Storage, "getItem" | "setItem" | "removeItem"> &
  Partial<Pick<Storage, "key" | "length">>;

const safeStorage = (): KV | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

export function createThemeStorage(prefix: string, kv: KV | null = safeStorage()): ThemeStorage {
  const activeKey = `${prefix}.theme.active`;
  const themeKey = (id: string) => `${prefix}.theme.${id}`;
  const attempt = <T>(fn: () => T, fallback: T): T => {
    try {
      return kv ? fn() : fallback;
    } catch {
      return fallback; // storage blocked / full: the theme still applies for this visit
    }
  };
  return {
    activeKey,
    themeKey,
    read: (id) =>
      attempt(() => {
        const raw = kv!.getItem(themeKey(id));
        const r = raw ? (JSON.parse(raw) as PrePaintRecord) : null;
        return r && r.v === PREPAINT_VERSION ? r : null;
      }, null),
    write: (id, record) =>
      attempt(() => kv!.setItem(themeKey(id), JSON.stringify(record)), undefined),
    setActive: (id) =>
      attempt(() => (id ? kv!.setItem(activeKey, id) : kv!.removeItem(activeKey)), undefined),
    active: () => attempt(() => kv!.getItem(activeKey), null),
    clearAll: () =>
      attempt(() => {
        const own = `${prefix}.theme.`;
        const doomed: string[] = [activeKey];
        // Without key enumeration (a minimal store) only the active academy's record is known.
        if (kv!.key && typeof kv!.length === "number")
          for (let i = 0; i < kv!.length; i++) {
            const k = kv!.key(i);
            if (k && k.startsWith(own)) doomed.push(k);
          }
        else {
          const id = kv!.getItem(activeKey);
          if (id) doomed.push(themeKey(id));
        }
        for (const k of doomed) kv!.removeItem(k);
      }, undefined),
  };
}
