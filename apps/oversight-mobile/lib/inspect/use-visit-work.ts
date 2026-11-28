import { useCallback, useEffect, useMemo, useState } from "react";

import { useDataLayer, useOutbox } from "../data/provider";
import type { ActionCheck } from "./actions";
import { discardChange, loadVisit, performAction, type VisitRecords } from "./visit-store";
import { deriveVisitWork, type VisitWork } from "./work";

/*
 * A visit's work for the screens (M2, ACA-1329): the records the phone keeps for it, read again
 * whenever the outbox moves (an item sent, refused or discarded) or the phone pulls, and the actions
 * that keep a write on the phone and send it when they can. Works the same with no signal.
 */

export type VisitWorkStatus = "opening" | "ready" | "unavailable";

const EMPTY: VisitRecords = { pack: null, visit: null, entries: [] };

export function useVisitWork(inspectionId: string) {
  const { layer, status: layerStatus } = useDataLayer();
  const outbox = useOutbox();
  /** What was read, and for which reload and outbox state it was read. */
  const [records, setRecords] = useState<{
    id: string;
    readFor: { reloads: number; items: unknown };
    value: VisitRecords;
  } | null>(null);
  const [reloads, setReloads] = useState(0);
  const [syncing, setSyncing] = useState(false);
  // The device's day, for a date answer when the visit's own day is not on the phone.
  const [deviceToday] = useState(() => new Date().toISOString().slice(0, 10));

  useEffect(() => {
    if (!layer) return;
    let cancelled = false;
    // The outbox's items change when one is sent, refused or discarded: the visit is read again.
    const readFor = { reloads, items: outbox.items };
    void loadVisit(layer.store.db, inspectionId)
      .then((value) => {
        if (!cancelled) setRecords({ id: inspectionId, readFor, value });
      })
      .catch(() => {
        if (!cancelled) setRecords({ id: inspectionId, readFor, value: EMPTY });
      });
    return () => {
      cancelled = true;
    };
  }, [layer, inspectionId, reloads, outbox.items]);

  const value = records?.id === inspectionId ? records.value : null;
  const today = value?.visit?.row.date ?? deviceToday;
  const work: VisitWork | null = useMemo(
    () =>
      value
        ? deriveVisitWork({
            inspectionId,
            pack: value.pack,
            visit: value.visit,
            entries: value.entries,
            outbox: outbox.items,
            today,
          })
        : null,
    [value, inspectionId, outbox.items, today],
  );

  /** Keeps a planned action on the phone and sends it when it can. Answers false when it could not be kept. */
  const act = useCallback(
    async (check: ActionCheck): Promise<boolean> => {
      if (!layer || !check.ok) return false;
      try {
        await performAction(
          { db: layer.store.db, enqueue: (d) => layer.enqueue(d) },
          inspectionId,
          check.planned,
          Date.now(),
        );
        return true;
      } catch {
        return false;
      } finally {
        setReloads((n) => n + 1);
      }
    },
    [layer, inspectionId],
  );

  /** Downloads the pack and the visit again (`syncPull`). Answers false with no connection. */
  const download = useCallback(async (): Promise<boolean> => {
    if (!layer) return false;
    setSyncing(true);
    try {
      await layer.sync();
      return true;
    } catch {
      return false;
    } finally {
      setSyncing(false);
      setReloads((n) => n + 1);
    }
  }, [layer]);

  const status: VisitWorkStatus =
    layerStatus === "unavailable" ? "unavailable" : work ? "ready" : "opening";
  return {
    status,
    work,
    outbox,
    syncing,
    act,
    download,
    today,
    capturedAt: () => new Date().toISOString(),
  };
}

/** The outbox's own actions, with a discarded item's journal row going with it. */
export function useOutboxActions() {
  const { layer } = useDataLayer();
  return useMemo(
    () => ({
      ready: layer !== null,
      sendNow: async () => {
        if (layer) await layer.outbox.flush();
      },
      retry: async (id: string) => {
        if (layer) await layer.outbox.retry(id);
      },
      discard: async (id: string) => {
        if (layer) await discardChange(layer.store.db, layer.outbox, id);
      },
    }),
    [layer],
  );
}
