import { useMe } from "@academorix/api/react";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";

import { readStore, scopedKey, writeStore } from "./store";

/**
 * A choice the page remembers for the signed-in person in the active academy (the key follows both, read from
 * the session: never typed in). Until the session answers it reads and writes the plain key.
 */
export function useStored(base: string): [string | null, (value: string) => void] {
  const me = useMe();
  const key = scopedKey(base, me.data?.activeTenantId, me.data?.user.id);
  const stored = useMemo(() => readStore(key), [key]);
  const [changed, setChanged] = useState<{ key: string; value: string } | null>(null);
  const value = changed?.key === key ? changed.value : stored;
  const set = useCallback(
    (next: string) => {
      writeStore(key, next);
      setChanged({ key, value: next });
    },
    [key],
  );
  return [value, set];
}

/** Whether the browser says it is online (the page's stale line also reads it: queries pause offline). */
export function useOnline(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener("online", onChange);
      window.addEventListener("offline", onChange);
      return () => {
        window.removeEventListener("online", onChange);
        window.removeEventListener("offline", onChange);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}
