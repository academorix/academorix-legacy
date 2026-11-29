import { mergeSeen, type SeenRecord, type ToursValue } from "@academorix/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import { isApiError } from "../core/errors";
import { newIdempotencyKey } from "../core/idempotency";
import { useApi } from "./api-context";
import { settingsFwKeys, useEffectiveSettings } from "./settings-fw";

/*
 * Walkthrough tours (spec 053): what a person has seen and whether tours autoplay. Stored per
 * person in the user-scope settings `tours.seen` / `tours.autoplay` (identity settings), with an
 * optional device store as the offline fallback — the two are merged on read (6.4).
 */

/** Device-side copy of the Seen Records, keyed by the signed-in person (cleared on sign-out). */
export interface DeviceToursStore {
  get(): Promise<ToursValue["seen"]>;
  set(seen: ToursValue["seen"]): Promise<void>;
  clear(): Promise<void>;
}

const localKey = (userId?: string) => ["tours", "local", userId ?? null] as const;
/** The signed-in person's id from the cached `me` read (keys the device copy per user). */
const useUserId = () =>
  (useQueryClient().getQueryData(["me"]) as { user?: { id?: string } } | undefined)?.user?.id;
const EMPTY: ToursValue["seen"] = {};

const asSeen = (v: unknown): ToursValue["seen"] => {
  const seen = (v as Partial<ToursValue> | null)?.seen;
  return seen && typeof seen === "object" ? seen : EMPTY;
};

export function useDeviceTours(local?: DeviceToursStore) {
  const userId = useUserId();
  const settings = useEffectiveSettings("user");
  const device = useQuery({
    queryKey: localKey(userId),
    queryFn: () => local!.get(),
    enabled: !!local,
    gcTime: 0,
  });
  const entries = settings.data?.entries;
  const server = entries?.find((e) => e.key === "tours.seen");
  const autoplay = entries?.find((e) => e.key === "tours.autoplay")?.value;
  const serverValue = server?.value;
  // Stable identity: story triggers depend on it.
  const seen = useMemo(
    () => mergeSeen(device.data ?? EMPTY, asSeen(serverValue)),
    [device.data, serverValue],
  );
  return {
    /** Merged server + device records. */
    seen,
    /** Defaults to on while settings are unavailable; a Story the device marks seen still stays seen. */
    autoplay: autoplay !== false,
    /** Both sources answered (or failed): safe to decide whether a Story is Due. */
    ready: (!local || !device.isPending) && !settings.isPending,
  };
}

function useWriteSeen(local?: DeviceToursStore) {
  const api = useApi();
  const qc = useQueryClient();
  /** Read, merge and write the server copy; re-read and retry once on a version conflict. */
  const sync = async (change: (current: ToursValue["seen"]) => ToursValue["seen"]) => {
    for (let attempt = 0; ; attempt++) {
      const fresh = await api.effectiveSettings("user");
      const entry = fresh.entries.find((e) => e.key === "tours.seen");
      try {
        await api.putSetting({
          scope: "user",
          key: "tours.seen",
          value: { v: 1, seen: change(asSeen(entry?.value)) } satisfies ToursValue,
          expectedVersion: entry?.rowVersion,
          idempotencyKey: newIdempotencyKey(),
        });
        return;
      } catch (e) {
        if (attempt > 0 || !isApiError(e, "aborted")) throw e;
      }
    }
  };
  const done = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: settingsFwKeys.all }),
      qc.invalidateQueries({ queryKey: ["tours", "local"] }),
    ]);
  return { sync, done, local };
}

/** Record a completed / skipped Story: device first, then the server (a failure keeps the device copy). */
export function useMarkStorySeen(local?: DeviceToursStore) {
  const { sync, done } = useWriteSeen(local);
  return useMutation({
    mutationFn: async (input: {
      storyId: string;
      version: number;
      outcome: SeenRecord["outcome"];
    }) => {
      const rec: SeenRecord = {
        version: input.version,
        outcome: input.outcome,
        at: new Date().toISOString(),
      };
      const mine = { [input.storyId]: rec };
      const device = local ? mergeSeen(await local.get(), mine) : mine;
      if (local) await local.set(device);
      // Merge the whole device store so records from earlier failed writes sync once the network is back.
      await sync((current) => mergeSeen(current, device)).catch(() => undefined);
    },
    onSettled: done,
  });
}

/** Make every Story (or one) Due again. */
export function useResetTours(local?: DeviceToursStore) {
  const { sync, done } = useWriteSeen(local);
  return useMutation({
    mutationFn: async (input: { storyId?: string } = {}) => {
      const drop = (seen: ToursValue["seen"]) => {
        if (!input.storyId) return {};
        const { [input.storyId]: _gone, ...rest } = seen;
        return rest;
      };
      if (local) {
        if (input.storyId) await local.set(drop(await local.get()));
        else await local.clear();
      }
      await sync(drop);
    },
    onSettled: done,
  });
}

export function useSetToursAutoplay() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (enabled: boolean) => {
      const fresh = await api.effectiveSettings("user");
      const entry = fresh.entries.find((e) => e.key === "tours.autoplay");
      await api.putSetting({
        scope: "user",
        key: "tours.autoplay",
        value: enabled,
        expectedVersion: entry?.rowVersion,
        idempotencyKey: newIdempotencyKey(),
      });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: settingsFwKeys.all }),
  });
}
