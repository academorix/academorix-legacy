import { useEffectiveSettings, useSaveSetting } from "@academorix/api/react";
import { validateTableLayouts } from "@academorix/domain";
import { useEffect, useRef } from "react";

import { notify } from "./notify";

import {
  mergeLayouts,
  readAllMemory,
  subscribeMemory,
  writeMemory,
} from "@/components/dashboard/crud/table-memory";
import type { TableMemory } from "@/components/dashboard/crud/table-memory";

/*
 * A person's table layouts (page size, columns, personal views) follow them across devices
 * (spec 056 S.29, tracker 5/6.3). After sign-in the console pulls the `tables.layouts`
 * user setting once and writes local changes back, debounced 1500 ms.
 *
 * Like PreferencesSync: useEffectiveSettings("user"), find tables.layouts, validate.
 * On first data: merge server tables into local, hydrate any changed tables (writes
 * triggered by hydration must not be sent back: hydrating ref). Subscribe to local changes;
 * debounce 1500 ms then save.mutate. Unsubscribe and clear timer on unmount.
 */

const TABLES_LAYOUTS_KEY = "tables.layouts";

export function TableLayoutSync({
  userId,
  tenantId,
}: {
  userId: string | null;
  tenantId: string | null;
}) {
  const user = useEffectiveSettings("user");
  const { mutate } = useSaveSetting();
  const hydrated = useRef(false);
  const hydrating = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A different person or academy starts clean: scope the memory, hydrate again.
  useEffect(() => {
    hydrated.current = false;
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- a different person or academy is the trigger
  }, [userId, tenantId]);

  // Hydrate from server once after sign-in
  useEffect(() => {
    if (!userId || !tenantId || hydrated.current || !user.data) return;
    hydrated.current = true;

    const entry = user.data.entries.find((e) => e.key === TABLES_LAYOUTS_KEY);
    if (!entry || !entry.value) return;

    const serverTables =
      validateTableLayouts(entry.value) === null
        ? (
            entry.value as {
              v: 1;
              tables: Record<string, TableMemory>;
            }
          ).tables
        : {};

    const localTables = readAllMemory();
    const merged = mergeLayouts(localTables, serverTables);

    // Write any tables that changed from the merge (hydrating = true prevents sending back)
    const tablesToWrite = Object.entries(merged).filter(([tableId, mem]) => {
      const localMem = localTables[tableId];
      if (!localMem) return true; // server-only table: hydrate it
      return JSON.stringify(localMem) !== JSON.stringify(mem);
    });

    if (tablesToWrite.length > 0) {
      hydrating.current = true;
      for (const [tableId, mem] of tablesToWrite) {
        writeMemory(tableId, mem);
      }
      hydrating.current = false;
    }
  }, [user.data, userId, tenantId]);

  // Subscribe to local changes and debounce save
  useEffect(() => {
    const unsub = subscribeMemory(() => {
      if (hydrating.current) return; // don't send back hydration writes
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        const allTables = readAllMemory();
        const limitedTables = Object.fromEntries(Object.entries(allTables).slice(0, 200));
        mutate(
          {
            scope: "user",
            key: TABLES_LAYOUTS_KEY,
            value: { v: 1, tables: limitedTables },
          },
          { onError: (e) => notify.apiError(e) },
        );
      }, 1500);
    });

    return () => {
      unsub();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [mutate]);

  return null;
}
