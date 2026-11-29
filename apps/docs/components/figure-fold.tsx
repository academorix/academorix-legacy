"use client";

import { useState, type ReactNode } from "react";

/**
 * The help figure's own element (ui.md "Help figure"), able to fold on a phone (redraw
 * HelpPhoneArticle): under 48 rem a figure outside the Console / App segment shows "Show the
 * picture" in its place until the reader asks for it; inside the segment it stays open, because the
 * segment is already the reader's choice. Wider screens never fold (the button is hidden there by
 * the help stylesheet), and the server always sends the capture, so nothing loads late.
 */
export function FigureFold({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <figure className="help-figure" data-open={open || undefined}>
      {open ? null : (
        <button
          aria-expanded={false}
          className="help-show"
          type="button"
          onClick={() => setOpen(true)}
        >
          {label}
        </button>
      )}
      {children}
    </figure>
  );
}
