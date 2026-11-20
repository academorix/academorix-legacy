import { useMe } from "@academorix/api/react";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

import { deleteUnderlay, loadUnderlay, saveUnderlay } from "./underlay-db";
import { fromRecord, toRecord, underlayKey } from "./underlay-record";
import type { Underlay } from "./types";

/*
 * The tracing underlay with a copy in this browser (E3), so a reload, a crash or a second tab finds the picture,
 * its scale, its place, its strength and whether it shows exactly as left. The copy is the browser's own
 * database, keyed by academy, person and venue; it is never uploaded and never part of the venue. Saved 500 ms
 * after the last change, removed at once when the person removes the underlay. With no storage (a private window,
 * a full disk) the underlay lives in memory and `keep` says so, once, in plain words.
 */

const SAVE_DELAY_MS = 500;

/** `off`: nothing to keep; `kept`: the copy is current; `failed`: the copy could not be written (memory only). */
export type UnderlayKeep = "off" | "kept" | "failed";

/** The panel reads this to show its plain line without every layer passing a prop. */
export const UnderlayKeepContext = createContext<UnderlayKeep>("off");
export const useUnderlayKeep = () => useContext(UnderlayKeepContext);

interface Held {
  key: string | null;
  value: Underlay | null;
}

export function useStoredUnderlay(venueId: string): {
  underlay: Underlay | null;
  setUnderlay(next: Underlay | null): void;
  keep: UnderlayKeep;
} {
  const me = useMe();
  const key = underlayKey(me.data?.activeTenantId, me.data?.user.id, venueId);
  const [held, setHeld] = useState<Held>({ key: null, value: null });
  const [keep, setKeep] = useState<UnderlayKeep>("off");
  // the underlay shown belongs to the key it was made under: a change of venue or person never carries it over
  const underlay = held.key === key ? held.value : null;

  const touched = useRef<string | null>(null); // the key the person has set or removed an underlay for
  const restored = useRef<Underlay | null>(null); // what was just read back: it is already stored
  const known = useRef(new Set<string>()); // object URLs made for pictures, revoked once not shown
  const pending = useRef<{ key: string; value: Underlay } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setUnderlay = useCallback(
    (next: Underlay | null) => {
      touched.current = key;
      if (next?.src) known.current.add(next.src);
      setHeld({ key, value: next });
    },
    [key],
  );

  // read the copy for this venue when the editor opens (once the session says whose it is)
  useEffect(() => {
    if (!key) return;
    let live = true;
    void loadUnderlay(key).then((raw) => {
      if (!live || touched.current === key) return;
      const stored = fromRecord(raw);
      if (!stored) return;
      let src: string | null = null;
      if (stored.kind === "image" && stored.blob) {
        try {
          src = URL.createObjectURL(stored.blob);
        } catch {
          return;
        }
        known.current.add(src);
      }
      const value: Underlay = { ...stored, src };
      restored.current = value;
      setHeld({ key, value });
      setKeep("kept");
    });
    return () => {
      live = false;
    };
  }, [key]);

  const write = useCallback((k: string, value: Underlay) => {
    const record = toRecord(value, Date.now());
    if (!record) {
      setKeep("failed");
      return;
    }
    void saveUnderlay(k, record).then((ok) => setKeep(ok ? "kept" : "failed"));
  }, []);

  // keep the copy current: save after a quiet half second, remove at once
  useEffect(() => {
    if (!key || held.key !== key) return;
    if (!underlay) {
      pending.current = null;
      if (touched.current === key) {
        setKeep("off");
        void deleteUnderlay(key);
      }
      return;
    }
    if (underlay === restored.current) return;
    pending.current = { key, value: underlay };
    timer.current = setTimeout(() => {
      timer.current = null;
      const p = pending.current;
      pending.current = null;
      if (p) write(p.key, p.value);
    }, SAVE_DELAY_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [key, held.key, underlay, write]);

  // leaving the page or the editor inside the quiet half second still saves what was last done
  useEffect(() => {
    const flush = () => {
      const p = pending.current;
      if (!p) return;
      pending.current = null;
      write(p.key, p.value);
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [write]);

  // object URLs: let go of every one that is no longer the picture shown, and all of them on leaving
  const shown = underlay?.src ?? null;
  useEffect(() => {
    for (const u of known.current) {
      if (u !== shown) {
        URL.revokeObjectURL(u);
        known.current.delete(u);
      }
    }
  }, [shown]);
  useEffect(() => {
    const urls = known.current;
    return () => {
      for (const u of urls) URL.revokeObjectURL(u);
      urls.clear();
    };
  }, []);

  return { underlay, setUnderlay, keep };
}
