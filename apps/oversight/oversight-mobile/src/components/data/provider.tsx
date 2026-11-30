import { refreshOversight, useSession } from "@academorix/oversight-api/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { api } from "../../functions/api.function";
import type { OutboxSnapshot } from "../../functions/outbox/outbox.function";
import {
  signOutAndForget,
  type DataLayer,
  type DataLayerDeps,
  type SignOutResult,
} from "../../functions/data/layer.function";
import { cipherDatabaseHost, nativeSecrets } from "../../functions/data/native.function";
import { openPhoneDataLayer, type StoreKind } from "../../functions/data/services.function";
import { wipeStore } from "../../stores/data/store.store";

/*
 * The data layer for the screens: opened when the session has an official, closed when it has
 * none. The server's session decides, never a flag kept on the phone. The change feed (and a push,
 * which pokes it) refreshes the reads it names; a reset refreshes everything.
 */

export type DataLayerStatus = "closed" | "opening" | "open" | "unavailable";

interface DataLayerState {
  status: DataLayerStatus;
  layer: DataLayer | null;
  kind: StoreKind | null;
  deps: DataLayerDeps | null;
}

const CLOSED: DataLayerState = { status: "closed", layer: null, kind: null, deps: null };
const OPENING: DataLayerState = { ...CLOSED, status: "opening" };
const Context = createContext<DataLayerState>(CLOSED);

export function DataLayerProvider({ children, locale }: { children: ReactNode; locale: string }) {
  const session = useSession();
  const officialId = session.data?.official.id ?? null;
  const qc = useQueryClient();
  const [opened, setOpened] = useState<(DataLayerState & { officialId: string }) | null>(null);
  // The language a push is registered with; a change of language does not reopen the store.
  const localeRef = useRef(locale);
  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);

  useEffect(() => {
    if (!officialId) return;
    let cancelled = false;
    let layerOpened: DataLayer | null = null;
    let unsubscribe: (() => void) | null = null;
    void (async () => {
      try {
        const { layer, kind, deps } = await openPhoneDataLayer(officialId, localeRef.current);
        if (cancelled) {
          await layer.close();
          return;
        }
        layerOpened = layer;
        unsubscribe = layer.services.realtime.subscribe(({ changes, reset }) => {
          if (reset) void refreshOversight(qc, "all");
          else void refreshOversight(qc, [...new Set(changes.flatMap((c) => c.refresh))]);
        });
        setOpened({ officialId, status: "open", layer, kind, deps });
        // Best effort: the phone works from what it has, and asks again on the next launch.
        void layer.sync().catch(() => undefined);
        void layer.registerPush().catch(() => undefined);
      } catch {
        if (!cancelled) setOpened({ ...CLOSED, officialId, status: "unavailable" });
      }
    })();
    return () => {
      cancelled = true;
      unsubscribe?.();
      void layerOpened?.close();
      setOpened(null);
    };
  }, [officialId, qc]);

  const value: DataLayerState = !officialId
    ? CLOSED
    : opened && opened.officialId === officialId
      ? opened
      : OPENING;
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useDataLayer(): DataLayerState {
  return useContext(Context);
}

const EMPTY_OUTBOX: OutboxSnapshot = {
  ready: false,
  items: [],
  pending: 0,
  failed: 0,
  paused: null,
  offline: false,
  sending: false,
  nextDueAt: null,
};

/** The outbox as a screen reads it (what waits, what failed, whether it is offline or paused). */
export function useOutbox(): OutboxSnapshot {
  const { layer } = useDataLayer();
  const subscribe = useCallback(
    (listener: () => void) => (layer ? layer.outbox.subscribe(listener) : () => undefined),
    [layer],
  );
  const read = useCallback(() => (layer ? layer.outbox.snapshot() : EMPTY_OUTBOX), [layer]);
  return useSyncExternalStore(subscribe, read, read);
}

/**
 * Signing out from the phone: held while the outbox holds anything, then the push device is
 * stopped, the session ended and everything the phone kept is deleted with its key. Without an
 * open data layer (it could not open) it is the plain sign-out, then the file and key are deleted.
 */
export function useSignOutAndForget() {
  const { layer, deps } = useDataLayer();
  return useCallback(
    async (signOut: () => Promise<void>): Promise<SignOutResult> => {
      if (!layer || !deps) {
        await signOut();
        // Whatever an earlier launch kept goes too: the file and its key, so nothing is left behind.
        await wipeStore(cipherDatabaseHost, nativeSecrets).catch(() => undefined);
        return { done: true };
      }
      return signOutAndForget(layer, { ...deps, api }, signOut);
    },
    [layer, deps],
  );
}
