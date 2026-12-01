/*
 * The words the kit's parts say (the back arrow's name, "5 of 7", "About {label}"). The kit holds
 * no sentence of its own (AGENTS.md "Product-neutral"): each app mounts `ConsoleKitProvider` once,
 * above every screen, with the words from its own catalogue in the active language.
 */
import { createContext, useContext, type ReactNode } from "react";

/** Every word a kit part speaks, in the app's active language. */
export interface ConsoleKitText {
  /** The name of a sub-page's back arrow ("Back"). */
  back: string;
  /** The name of the record pager's group ("Previous and next record"). */
  pagerLabel: string;
  /** The pager's previous button ("Previous record"). */
  pagerPrevious: string;
  /** The pager's next button ("Next record"). */
  pagerNext: string;
  /** Where the record sits in the list ("5 of 7"), numbers in the language's own digits. */
  pagerPosition(index: number, total: number): string;
  /** The name of an inline help button ("About {label}"). */
  helpAbout(label: string): string;
  /** The heading of the help card's "what it changes" part. */
  helpChanges: string;
  /** The heading of the help card's example. */
  helpExample: string;
  /** The help card's "Learn more" action. */
  helpLearnMore: string;
  /** The name of a lock button ("Why {label} is not available"). */
  lockedWhy(label: string): string;
}

const TextContext = createContext<ConsoleKitText | null>(null);

/**
 * Hands the kit's parts their words. Mount it once, inside the app's language provider and above
 * every screen; pass a value that only changes when the language does.
 *
 * @param props.text - the words, from the app's catalogue
 * @param props.children - the app
 */
export function ConsoleKitProvider({
  text,
  children,
}: {
  text: ConsoleKitText;
  children: ReactNode;
}) {
  return <TextContext.Provider value={text}>{children}</TextContext.Provider>;
}

/**
 * The words of the nearest `ConsoleKitProvider`.
 *
 * @returns the app's words for the kit
 * @throws when no provider is mounted above the caller, so a missing provider shows in the first run
 *   of the screen instead of as a blank button name
 */
export function useKitText(): ConsoleKitText {
  return requireKitText(useContext(TextContext));
}

/**
 * The provider's value, or a clear error when there is none (kept free of React for the tests).
 *
 * @param text - what the context holds
 * @returns the words
 * @throws when `text` is null
 */
export function requireKitText(text: ConsoleKitText | null): ConsoleKitText {
  if (!text) {
    throw new Error(
      "@academorix/console-kit: mount ConsoleKitProvider (with the app's words) above this screen.",
    );
  }
  return text;
}
