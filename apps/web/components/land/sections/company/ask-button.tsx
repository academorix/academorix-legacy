"use client";

import { buttonVariants, cn } from "@heroui/styles";

import { AiMark } from "../../brand/ai-mark";

/** The window event the site's help chat listens to for opening itself. */
export const HELP_OPEN_EVENT = "academorix:help-open";

/**
 * Opens the website's help chat (the floating launcher at the bottom end corner). Drawn only
 * while the help chat band's status is shipped; the chat itself decides whether it is on.
 */
export function AskButton({ children }: { children: string }) {
  return (
    <button
      className={cn(
        buttonVariants({ variant: "secondary", size: "lg" }),
        "h-12 gap-2 rounded-(--radius) px-5 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
      )}
      type="button"
      onClick={() => window.dispatchEvent(new CustomEvent(HELP_OPEN_EVENT))}
    >
      <AiMark className="size-4 text-(--ai-ink)" />
      {children}
    </button>
  );
}
