"use client";

/**
 * The editor's tools (the visual-editing overlay and the "Exit preview" pill), fetched only when a
 * draft is being edited. They pull in the whole visual-editing client (about 635 KB of script).
 * A client component imported statically by a server component is part of every route's scripts even
 * when it is never rendered, and `next/dynamic` still preloads its chunk, so they are loaded by a
 * plain `import()` after mount, and only when `editing`: a visitor's pages never ship them.
 */
import { useEffect, useState, type ComponentType } from "react";

export function DraftTools({ editing }: { editing: boolean }) {
  const [Tools, setTools] = useState<ComponentType | null>(null);
  useEffect(() => {
    if (!editing) return;
    let live = true;
    void import("./draft-only").then((m) => {
      if (live) setTools(() => m.DraftOnly);
    });
    return () => {
      live = false;
    };
  }, [editing]);
  return Tools ? <Tools /> : null;
}
