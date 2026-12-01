/*
 * The pure rules of `MessageScreen` (src/components/ui/message-screen.tsx), kept out of the component so
 * they are tested without rendering. No React, no native imports.
 *
 * A message screen is the whole-screen shell around `Empty`: a centred drawing, a title, one sentence
 * and at most one action ("off", "no access", "not found", "not open yet"). The rules here decide
 * which shell is drawn, which visual wins, whether an action shows and what the shell's classes are.
 * When the message shows and what it says stay with the screen.
 */

/**
 * `scroll`  a `Screen` (large-title header friendly, pull to refresh) holding the message;
 * `plain`   a flex-1 background view (a gate that replaces the whole route);
 * `note`    a small drawing over a centred muted sentence with one quiet button (a link that cannot
 *           be opened).
 */
export type MessageShell = "scroll" | "plain" | "note";

/** The shell a message gets when the screen does not pick one: the scrolling `Screen`. */
export const messageShell = (shell?: MessageShell): MessageShell => shell ?? "scroll";

/** The visual that is drawn. `Empty` takes the first of illustration, pictogram, icon. */
export type MessageVisual = "illustration" | "pictogram" | "icon" | "none";

/**
 * Which visual wins: a brand illustration, else a pictogram, else an icon, else none. The same order
 * `Empty` uses, so the screen draws exactly what a hand-written `Empty` drew.
 */
export function messageVisual(input: {
  illustration?: unknown;
  pictogram?: unknown;
  icon?: unknown;
}): MessageVisual {
  if (input.illustration) return "illustration";
  if (input.pictogram) return "pictogram";
  if (input.icon) return "icon";
  return "none";
}

export type MessageActionInput = {
  label?: string;
  onPress?: (() => void) | undefined;
  testID?: string;
};

/**
 * An action shows only when it has both its words and its handler (the same rule `Empty` applies), so a
 * half-built action never draws a dead button.
 */
export function messageHasAction(action: MessageActionInput | undefined): boolean {
  return !!action && !!action.label && typeof action.onPress === "function";
}

/** The header title: set only when it has words (an empty string leaves the header alone). */
export const messageHeaderTitle = (headerTitle?: string): string | undefined =>
  headerTitle ? headerTitle : undefined;

/**
 * The classes of the shell. `scroll` is drawn by `Screen`, which owns its own classes, so only the
 * extra ones come back (for its content container); `plain` and `note` add the screen's extras last.
 */
export function messageShellClass(shell: MessageShell, extra = ""): string {
  const base =
    shell === "plain"
      ? "flex-1 bg-background"
      : shell === "note"
        ? "flex-1 items-center justify-center gap-4 bg-background px-6"
        : "";
  return [base, extra].filter(Boolean).join(" ");
}

/** The sentence of a note: centred, muted, base size. */
export const MESSAGE_NOTE_CLASS = "text-center font-body text-base text-muted";

/**
 * The quiet second action sits under the message, centred and padded like the note a locked screen puts
 * there (the same 32 / 40 padding), so it never crowds the drawing.
 */
export const MESSAGE_SECONDARY_CLASS = "items-center px-8 pb-10";

/** Maestro selector of the second action: its own, else the screen's selector plus `.secondary`. */
export const messageSecondaryTestID = (testID: string, own?: string): string =>
  own ?? `${testID}.secondary`;
