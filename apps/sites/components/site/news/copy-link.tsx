"use client";

import { useState, type ReactNode } from "react";

/*
 * "Copy link" under a post (canvas SiteNewsPost): copies the post's own address to the clipboard
 * and says "Link copied" (announced politely). Shown only once script runs and the clipboard is
 * there (the Email link beside it works without script). Nothing is stored, sent or measured.
 */
export function CopyLink({
  href,
  label,
  done,
  icon,
}: {
  href: string;
  label: string;
  done: string;
  /** The board's copy glyph, drawn by the server (`Ic`). */
  icon: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <button
        className="st-btn st-btn-sm st-btn-quiet w9-ncopy"
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(new URL(href, location.href).href).then(
            () => setCopied(true),
            () => setCopied(false),
          );
        }}
      >
        {icon}
        {copied ? done : label}
      </button>
      <span aria-live="polite" className="sr">
        {copied ? done : ""}
      </span>
    </>
  );
}
