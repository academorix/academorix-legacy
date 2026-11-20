import { useEffectiveSettings, useSaveSetting } from "@academorix/api/react";
import type { SettingKey } from "@academorix/api";
import { useCallback, useMemo, useState } from "react";

import { mergeDismissed, readFlag, readList } from "./ui-state-model";

/*
 * UI state persisted as user-scope settings (spec 049, tracker S.28). Each hook reads
 * from `useEffectiveSettings("user")`, merges with localStorage (the optimistic cache),
 * and writes back through `useSaveSetting()`. The server value wins once loaded.
 */

/**
 * Read and write a boolean UI flag from user-scope settings.
 * Returns the merged value (optimistic local + server) and a `set` function.
 */
export function useUiFlag(key: SettingKey) {
  const settings = useEffectiveSettings("user");
  const save = useSaveSetting();
  const [local, setLocal] = useState<boolean | null>(null);

  const serverValue = settings.data ? readFlag(settings.data.entries, key) : null;
  const value = local !== null ? local : (serverValue ?? false);

  const set = useCallback(
    (v: boolean) => {
      setLocal(v);
      save.mutate({ scope: "user", key, value: v }, { onError: () => undefined });
    },
    [key, save],
  );

  return useMemo(() => ({ value, set }), [value, set]);
}

/**
 * Read and append to a string-list UI value from user-scope settings.
 * Returns the merged list (optimistic local + server) and an `add` function.
 */
export function useUiList(key: SettingKey) {
  const settings = useEffectiveSettings("user");
  const save = useSaveSetting();
  const [local, setLocal] = useState<string[] | null>(null);

  // One array per answer (readList builds a new one each call), so `add` and the result keep
  // their identity between renders.
  const serverValue = useMemo(
    () => (settings.data ? readList(settings.data.entries, key) : null),
    [settings.data, key],
  );
  const value = useMemo(() => (local !== null ? local : (serverValue ?? [])), [local, serverValue]);

  const add = useCallback(
    (id: string) => {
      const next = mergeDismissed(value, id);
      setLocal(next);
      save.mutate({ scope: "user", key, value: next }, { onError: () => undefined });
    },
    [key, save, value],
  );

  return useMemo(() => ({ value, add }), [value, add]);
}
