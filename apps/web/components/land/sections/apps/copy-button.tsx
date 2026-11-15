"use client";

/** Copies a checksum; the icon turns into a tick and "Copied" is said for screen readers. */
import { Check, Copy } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useState } from "react";

export function CopyButton({
  value,
  label,
  copied,
}: {
  value: string;
  /** The button's name ("Copy the SHA-256 checksum of …"). */
  label: string;
  copied: string;
}) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => setDone(false), 2000);
    return () => window.clearTimeout(t);
  }, [done]);
  return (
    <>
      <Button
        isIconOnly
        aria-label={label}
        className="size-8 min-w-8 rounded-(--radius)"
        size="sm"
        variant="ghost"
        onPress={() => {
          void navigator.clipboard?.writeText(value).then(
            () => setDone(true),
            () => setDone(false),
          );
        }}
      >
        {done ? (
          <Check aria-hidden="true" className="size-4 text-success" />
        ) : (
          <Copy aria-hidden="true" className="size-4" />
        )}
      </Button>
      <span aria-live="polite" className="sr-only">
        {done ? copied : ""}
      </span>
    </>
  );
}
