import { useEffectiveSettings, useSaveSetting } from "@academorix/api/react";
import {
  EDITOR_PANELS_KEY,
  parseEditorPanels,
  stringifyEditorPanels,
  type EditorPanelsPref,
} from "@academorix/domain";
import { useEffect, useRef, useState } from "react";

import {
  getWorkRailPinned,
  onWorkRailPinned,
  requestWorkRailPin,
} from "@/components/platform/work-surface";

/*
 * Each person's panels follow them to every browser (sites revamp wave 16, rule W7): the rail
 * pinned or folded, the page list and the aside open or closed, and their widths, kept in the
 * user-scope setting `website.editor.panels` (one JSON text, at most 400 characters; the helpers
 * and the shape are in `@academorix/domain` `site-editor-panels.ts`).
 *
 * localStorage stays the FAST FIRST PAINT and the fallback: the panels render from this browser's
 * memory at once, and when the setting arrives the person's saved choice is applied once on top.
 * A change is written back after a short pause and once more when the editor closes. A setting
 * that cannot be read or written (offline, a refused write) never blocks the editor and never
 * says anything: it is a layout preference, and this browser still remembers it.
 */

/** One panel as the work-surface kit reports it. */
interface PanelMemory {
  chosen: boolean;
  width: number;
  setChosen: (open: boolean) => void;
  setWidth: (width: number) => void;
}

/**
 * Set in this browser while a change has not reached the server (cleared on a successful write).
 * A reload inside that window must keep what this browser shows, not the older saved choice.
 */
const UNSENT_KEY = "academorix.website.editor.panel.unsent";

function readUnsent(): boolean {
  try {
    return window.localStorage.getItem(UNSENT_KEY) === "1";
  } catch {
    return false;
  }
}

function writeUnsent(on: boolean): void {
  try {
    if (on) window.localStorage.setItem(UNSENT_KEY, "1");
    else window.localStorage.removeItem(UNSENT_KEY);
  } catch {
    /* storage blocked: the server's copy is all there is */
  }
}

/** How long a change waits before it is written (a drag changes the width many times). */
const SAVE_AFTER_MS = 800;

export function useEditorPanelMemory(start: PanelMemory, end: PanelMemory): void {
  const settings = useEffectiveSettings("user");
  const save = useSaveSetting();
  const entry = settings.data?.entries.find((e) => e.key === EDITOR_PANELS_KEY) ?? null;
  const [rail, setRail] = useState<boolean | null>(() => getWorkRailPinned());
  useEffect(() => onWorkRailPinned(setRail), []);

  const startRef = useRef(start);
  const endRef = useRef(end);

  // What this browser shows now, as the text that would be stored.
  const current: EditorPanelsPref = {
    start: start.chosen,
    end: end.chosen,
    startWidth: start.width,
    endWidth: end.width,
    ...(rail === null ? {} : { rail }),
  };
  const json = stringifyEditorPanels(current);
  const currentRef = useRef(current);
  // The refs follow the latest render once it is committed (declared before the effects that read
  // them, so those always see this render's values), never by being written while rendering.
  useEffect(() => {
    startRef.current = start;
    endRef.current = end;
    currentRef.current = current;
  });

  // The saved choice is applied once, when it first arrives; it is then the baseline, so applying
  // it never writes it back.
  const applied = useRef(false);
  const [ready, setReady] = useState(false);
  const lastSaved = useRef<string | null>(null);
  const loadedValue = entry ? entry.value : undefined;
  const loaded = entry !== null;
  useEffect(() => {
    if (!loaded || applied.current) return;
    applied.current = true;
    const pref = parseEditorPanels(loadedValue);
    setReady(true);
    if (readUnsent()) {
      // This browser changed them after the last write got through: its choice is the newer one
      // and goes up next; the server's older choice is not applied over it.
      lastSaved.current = stringifyEditorPanels(pref);
      return;
    }
    lastSaved.current = stringifyEditorPanels({ ...currentRef.current, ...pref });
    if (typeof pref.start === "boolean") startRef.current.setChosen(pref.start);
    if (typeof pref.end === "boolean") endRef.current.setChosen(pref.end);
    if (typeof pref.startWidth === "number") startRef.current.setWidth(pref.startWidth);
    if (typeof pref.endWidth === "number") endRef.current.setWidth(pref.endWidth);
    if (typeof pref.rail === "boolean") requestWorkRailPin(pref.rail);
  }, [loaded, loadedValue]);

  // A change is written after a pause; closing the editor writes what is waiting.
  const version = entry?.rowVersion;
  const editable = entry?.editable ?? false;
  const pending = useRef<string | null>(null);
  const write = useRef<(text: string) => void>(() => undefined);
  useEffect(() => {
    write.current = (text) => {
      if (!editable || text === lastSaved.current) return;
      save.mutate(
        { scope: "user", key: EDITOR_PANELS_KEY, value: text, expectedVersion: version },
        {
          onSuccess: () => {
            lastSaved.current = text;
            writeUnsent(false);
          },
        },
      );
    };
  });
  useEffect(() => {
    // `ready` is the state twin of `applied`: it turns true in the same commit that applies the saved choice.
    if (!ready || json === lastSaved.current) {
      pending.current = null;
      if (ready) writeUnsent(false);
      return;
    }
    pending.current = json;
    if (editable) writeUnsent(true);
    const id = setTimeout(() => {
      pending.current = null;
      write.current(json);
    }, SAVE_AFTER_MS);
    return () => clearTimeout(id);
  }, [json, ready, editable]);
  useEffect(
    () => () => {
      if (pending.current) write.current(pending.current);
    },
    [],
  );
}
