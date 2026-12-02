import {
  EMPTY_TOURS,
  mergeSeen,
  validateToursValue,
  type SeenMap,
  type SeenRecord,
  type ToursValue,
} from "@academorix/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useSyncExternalStore } from "react";

import { isApiError } from "../errors";
import { newIdempotencyKey } from "../idempotency";
import type { EffectiveSettingEntry } from "../platform/settings-fw";
import { useApi } from "./api-context";
import { settingsFwKeys, useEffectiveSettings } from "./settings-fw";

/*
 * Walkthrough "seen" state (spec 053): the user-scope settings `tours.seen` and
 * `tours.autoplay`. A local per-user store (the app's `ToursStore`) is the offline fallback and
 * the optimistic copy; the server value is merged in with `mergeSeen`, so the order devices
 * sync in never makes a story due again. A failed write stays `dirty` locally and is retried by
 * `sync()`; a stale `expectedVersion` re-reads, merges and retries once.
 */

export interface LocalTours {
  value: ToursValue;
  /** Not yet written to the server. */
  dirty: boolean;
}

/** The app's per-user local copy (console: localStorage, mobile: SecureStore). */
export interface ToursStore {
  subscribe(listener: () => void): () => void;
  /** Must return the same object until the value changes (useSyncExternalStore). */
  get(): LocalTours;
  set(next: LocalTours): void;
}

const SEEN_KEY = "tours.seen" as const;
const AUTOPLAY_KEY = "tours.autoplay" as const;
const find = (entries: readonly EffectiveSettingEntry[] | undefined, key: string) =>
  entries?.find((e) => e.key === key);

/** A server value as a ToursValue (an invalid or missing one counts as nothing seen). */
function parse(value: unknown): ToursValue {
  return validateToursValue(value) === null ? (value as ToursValue) : EMPTY_TOURS;
}

export function useTours(store: ToursStore) {
  const api = useApi();
  const qc = useQueryClient();
  const user = useEffectiveSettings("user");
  const local = useSyncExternalStore(store.subscribe, store.get, store.get);
  const entries = user.data?.entries;
  const seenEntry = find(entries, SEEN_KEY);
  const autoplayEntry = find(entries, AUTOPLAY_KEY);

  const seen = useMemo<SeenMap>(
    () => mergeSeen(parse(seenEntry?.value).seen, local.value.seen),
    [seenEntry?.value, local.value.seen],
  );
  const autoplay = typeof autoplayEntry?.value === "boolean" ? autoplayEntry.value : true;

  /** Write `next` (already merged with the server's copy) with merge-and-retry on a conflict. */
  const write = useCallback(
    async function writeSeen(
      next: SeenMap,
      expectedVersion: number | undefined,
      retry = true,
    ): Promise<void> {
      try {
        await api.putSetting({
          idempotencyKey: newIdempotencyKey(),
          scope: "user",
          key: SEEN_KEY,
          value: { v: 1, seen: next } satisfies ToursValue,
          ...(expectedVersion !== undefined ? { expectedVersion } : {}),
        });
        store.set({ value: { v: 1, seen: next }, dirty: false });
        void qc.invalidateQueries({ queryKey: settingsFwKeys.effective("user") });
      } catch (e) {
        if (retry && (isApiError(e, "aborted") || isApiError(e, "failed_precondition"))) {
          const fresh = find((await api.effectiveSettings("user")).entries, SEEN_KEY);
          return writeSeen(mergeSeen(next, parse(fresh?.value).seen), fresh?.rowVersion, false);
        }
        throw e;
      }
    },
    [api, qc, store],
  );

  /** Push the local copy to the server; a failure leaves it dirty (nothing is shown). */
  const sync = useCallback(async () => {
    const current = store.get();
    if (!current.dirty) return;
    try {
      await write(
        mergeSeen(parse(seenEntry?.value).seen, current.value.seen),
        seenEntry?.rowVersion,
      );
    } catch {
      /* stays dirty; the next sync retries */
    }
  }, [seenEntry, store, write]);

  const markSeen = useCallback(
    async (id: string, version: number, outcome: SeenRecord["outcome"]) => {
      const next = mergeSeen(seen, { [id]: { version, outcome, at: new Date().toISOString() } });
      store.set({ value: { v: 1, seen: next }, dirty: true });
      try {
        await write(next, seenEntry?.rowVersion);
      } catch {
        /* stays dirty */
      }
    },
    [seen, seenEntry?.rowVersion, store, write],
  );

  const setAutoplay = useCallback(
    async (enabled: boolean) => {
      await api.putSetting({
        idempotencyKey: newIdempotencyKey(),
        scope: "user",
        key: AUTOPLAY_KEY,
        value: enabled,
        ...(autoplayEntry ? { expectedVersion: autoplayEntry.rowVersion } : {}),
      });
      await qc.invalidateQueries({ queryKey: settingsFwKeys.effective("user") });
    },
    [api, autoplayEntry, qc],
  );

  /** Forget every record, here and on the server, so each story shows again. */
  const resetAll = useCallback(async () => {
    store.set({ value: EMPTY_TOURS, dirty: false });
    if (seenEntry?.overridden)
      await api.resetSetting({
        idempotencyKey: newIdempotencyKey(),
        scope: "user",
        key: SEEN_KEY,
        expectedVersion: seenEntry.rowVersion,
      });
    await qc.invalidateQueries({ queryKey: settingsFwKeys.effective("user") });
  }, [api, qc, seenEntry, store]);

  return {
    /** The server's answer has arrived (or failed): decisions before this would flash a story. */
    ready: !user.isPending,
    seen,
    autoplay,
    dirty: local.dirty,
    markSeen,
    setAutoplay,
    resetAll,
    sync,
  };
}
