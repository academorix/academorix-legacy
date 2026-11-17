"use client";

import { Check, Copy } from "@gravity-ui/icons";
import { buttonVariants, cn } from "@heroui/styles";
import { useEffect, useState } from "react";

/**
 * Copies `text` to the clipboard. The button keeps its size; after a copy it says `copied` with a
 * tick for two seconds (read out through the live region).
 */
export function CopyButton({ text, copy, copied }: { text: string; copy: string; copied: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => setDone(false), 2000);
    return () => window.clearTimeout(t);
  }, [done]);
  return (
    <button
      className={cn(
        buttonVariants({ variant: "outline", size: "sm" }),
        "gap-1.5 rounded-(--radius) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
      )}
      type="button"
      onClick={() => {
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
    </button>
  );
}
