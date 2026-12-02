import type { BootstrapConfig, Cached, MemberConfig } from "@academorix/api";

/*
 * The mobile Cached Config (spec 042, Requirement 6), independent of where the bytes live so the
 * rules are testable in node: `remote-config.ts` backs it with files in the app's CACHE
 * directory (iOS `Library/Caches`, Android `cacheDir`), which neither iCloud nor Android Auto
 * Backup includes (6.6) — no new native module needed (expo-sqlite isn't in the app).
 *
 *   bootstrap   the last Bootstrap Config + when it was received (6.1); kept on sign-out (6.5)
 *   member      the last Member Config + when; deleted on sign-out (6.5); only served for the
 *               academy it belongs to
 *   notice      when the daily "update available" notice was last shown (1.5)
 *
 * A corrupt or unreadable file is "nothing cached": the app renders defaults, never crashes.
 */

export interface ConfigFiles {
  read(name: string): string | null;
  write(name: string, text: string): void;
  remove(name: string): void;
}

const BOOTSTRAP = "academorix-config-bootstrap.json";
const MEMBER = "academorix-config-member.json";
const NOTICE = "academorix-config-notice.json";

export function createConfigStore(files: ConfigFiles) {
  const get = <T>(name: string): T | null => {
    try {
      const raw = files.read(name);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  };
  const put = (name: string, value: unknown) => {
    try {
      files.write(name, JSON.stringify(value));
    } catch {
      // storage full / unavailable: the next start fetches instead
    }
  };
  const drop = (name: string) => {
    try {
      files.remove(name);
    } catch {
      // already gone
    }
  };
  return {
    bootstrap: () => get<Cached<BootstrapConfig>>(BOOTSTRAP),
    saveBootstrap: (payload: BootstrapConfig, now = Date.now()) =>
      put(BOOTSTRAP, { payload, storedAt: now } satisfies Cached<BootstrapConfig>),
    /** The cached Member Config — for `tenantId` only, when one is given. */
    member(tenantId?: string | null): Cached<MemberConfig> | null {
      const m = get<Cached<MemberConfig>>(MEMBER);
      if (!m) return null;
      if (tenantId && m.payload.academy?.id !== tenantId) return null;
      return m;
    },
    saveMember: (payload: MemberConfig, now = Date.now()) =>
      put(MEMBER, { payload, storedAt: now } satisfies Cached<MemberConfig>),
    /** Sign-out: the Member Config goes, the Bootstrap Config stays (6.5). */
    clearMember: () => drop(MEMBER),
    lastNotice: () => get<number>(NOTICE),
    markNotice: (now = Date.now()) => put(NOTICE, now),
  };
}

export type ConfigStore = ReturnType<typeof createConfigStore>;
