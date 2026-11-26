"use client";

import { Check, Copy } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useState } from "react";

/**
 * Copies `text` to the clipboard. The button keeps its size; after a copy it says `copied` with a
 * tick for two seconds (read out through the live region).
 */
export function CopyButton({
  text,
  copy,
  copied,
  label,
  context,
}: {
  text: string;
  copy: string;
  copied: string;
  /** A name that says what is copied ("Copy legal@academorix.com"), when "Copy" alone is unclear. */
  label?: string;
  /** Read after the words when several copy buttons share them ("Volt": "Copy HEX, Volt"). */
  context?: string;
}) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => setDone(false), 2000);
    return () => window.clearTimeout(t);
  }, [done]);
  return (
    <Button
      aria-label={label}
      size="sm"
      variant="secondary"
      onPress={() => {
        void navigator.clipboard?.writeText(text).then(
          () => setDone(true),
          () => setDone(false),
        );
      }}
    >
      {done ? (
        <Check aria-hidden="true" className="size-3.5" />
      ) : (
        <Copy aria-hidden="true" className="size-3.5" />
      )}
      <span aria-live="polite">{done ? copied : copy}</span>
      {context ? <span className="sr-only">, {context}</span> : null}
    </Button>
  );
}
