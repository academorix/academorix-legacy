import { isolate } from "@academorix/i18n";

/**
 * Words a member wrote (a post, a comment, a live comment), ready to show in either layout
 * direction. Each line is wrapped in a first-strong isolate, so an English sentence inside the
 * Arabic layout (or an Arabic one inside the English layout) keeps its own direction: without it
 * the closing full stop or "!" jumps to the wrong end of the line. For display only — never for a
 * value sent back to the server or an accessibility label.
 */
export function memberText(text: string): string {
  return text
    .split("\n")
    .map((line) => (line.trim() ? isolate(line) : line))
    .join("\n");
}
