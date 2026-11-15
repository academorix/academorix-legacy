"use client";

import { buttonVariants, cn } from "@heroui/styles";
import type { MouseEvent } from "react";

import { AiMark } from "../../brand/ai-mark";

/**
 * The window event the site's help chat listens to for opening itself. The chat calls
 * `preventDefault()` on it when it opens; nobody does while the chat is off.
 */
export const HELP_OPEN_EVENT = "academorix:help-open";

/**
 * "Ask a question": opens the website's help chat (the floating launcher at the bottom end
 * corner). It is a real link to `href` (the help centre), so where the chat is off, or before it
 * has loaded, the press still goes somewhere useful; when the chat takes the event, the link
 * stays put and the chat opens.
 */
export function AskButton({ children, href }: { children: string; href?: string }) {
  function open(e: MouseEvent<HTMLAnchorElement>) {
    const ev = new CustomEvent(HELP_OPEN_EVENT, { cancelable: true });
    window.dispatchEvent(ev);
    if (ev.defaultPrevented || !href) e.preventDefault();
  }
  return (
    <a
      className={cn(
        buttonVariants({ variant: "secondary", size: "lg" }),
        "h-12 gap-2 rounded-(--radius) px-5 text-base whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
      )}
      data-cta="help-chat.open"
      href={href ?? "#"}
      onClick={open}
    >
      <AiMark className="size-4 text-(--ai-ink)" />
      {children}
    </a>
  );
}
