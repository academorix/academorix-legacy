/*
 * A table's memory (rows per page, hidden columns) as React state, read once and written through
 * on every change, under the prefix the app's `ConsoleKitProvider` names. Moved from
 * apps/oversight/oversight/src/components/kit-console/table-memory.ts (ACA-1292).
 */
import { useCallback, useState } from "react";

import { useKitSettings } from "../../kit-parts";
import { readMemory, writeMemory, type TableMemory } from "../table-memory";

/**
 * One table's memory and the way to change it.
 *
 * @param tableId - the table
 * @returns the memory and `remember(patch)`, which stores the patch over what is stored now
 */
export function useTableMemory(tableId: string) {
  const { tableMemoryPrefix: prefix } = useKitSettings();
  const [mem, setMem] = useState<TableMemory>(() => readMemory(prefix, tableId));
  const remember = useCallback(
    (patch: Partial<TableMemory>) =>
      setMem((m) => {
        // Two parts of one page may each hold this memory (the page's paging and the table's
        // columns): write over what is stored now, never over this copy's older picture of it.
        writeMemory(prefix, tableId, { ...readMemory(prefix, tableId), ...patch });
        return { ...m, ...patch };
      }),
    [prefix, tableId],
  );
  return [mem, remember] as const;
}
