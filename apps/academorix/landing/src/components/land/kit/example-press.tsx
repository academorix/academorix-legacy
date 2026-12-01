"use client";

/**
 * The working-picture pieces for a HAND-BUILT product picture (ui.md "Frames": every product picture
 * on the landing, captured or hand-built, answers a press). A captured `LiveShot` gets the same
 * behaviour from the page's layer (./live-frame-client); a picture drawn by a component uses these:
 *
 * - `ExamplePress`: something that looks pressable and has no behaviour of its own in the example (a
 *   button, a link, a select). A real React Aria button: every state (`data-hovered` on hover devices,
 *   `data-pressed`, `data-focus-visible`); a press answers with the note.
 * - `useExampleNote` + `ExampleNote`: the note itself, "Example screen: nothing here is saved or
 *   sent." (the frames' own words, `siteSettings.land.frames.hint`, in English, Arabic or Russian), a
 *   `role="status"` line over the foot of the picture for 2.4 s (`.ld-fc-hint`, src/styles/land/live-frame.css).
 * - `useIdleReset`: a picture a visitor changed goes back to its first state after 20 s untouched.
 *
 * LOCAL STATE ONLY: nothing here is fetched, saved or sent.
 */
import { cn } from "@heroui/styles";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { Button } from "react-aria-components";

import { copyLocale } from "@/src/functions/i18n/locale.function";
import { frameWords, type FrameWords } from "@/src/functions/marketing/live-frame-words.function";

import { useSiteCopyOptional } from "#components/site/site-copy";

/** How long the note stays (as the frames' layer). */
export const NOTE_MS = 2400;
/** A picture a visitor changed returns to its first state after this long untouched. */
export const IDLE_RESET_MS = 20_000;

/** The frames' words for this page (the settings win, then the page's language, then English). */
export function useExampleWords(): FrameWords {
  const copy = useSiteCopyOptional();
  const frames = (copy?.settings.land as { frames?: Partial<FrameWords> } | undefined)?.frames;
  return frameWords(frames, copyLocale(copy?.locale));
}

/** The note's state: `show()` puts it up for `NOTE_MS`; a second press starts its time again. */
export function useExampleNote(): { text: string; show: (text?: string) => void } {
  const words = useExampleWords();
  const [note, setNote] = useState({ text: "", at: 0 });
  useEffect(() => {
    if (!note.text) return;
    const t = window.setTimeout(() => setNote({ text: "", at: 0 }), NOTE_MS);
    return () => window.clearTimeout(t);
  }, [note]);
  const show = useCallback(
    (text?: string) => setNote({ text: text ?? words.hint, at: performance.now() }),
    [words.hint],
  );
  return { text: note.text, show };
}

/** The note over the foot of the picture (its positioned ancestor). Always in the tree, so it is announced. */
export function ExampleNote({ text, top }: { text: string; top?: boolean }) {
  return (
    <span
      aria-live="polite"
      className={cn("ld-fc-hint", text && "is-on")}
      role="status"
      style={top ? { insetBlock: "12px auto" } : undefined}
    >
      {text}
    </span>
  );
}

/**
 * A control of the example that does nothing here: it keeps the picture's own look (`className`)
 * and answers a press with the note (`onNote`).
 */
export function ExamplePress({
  className,
  children,
  label,
  keys,
  onNote,
}: {
  className?: string;
  children: ReactNode;
  /** A name when the visible text is not one (an icon), else the text names it. */
  label?: string;
  /** The key the control answers to in the real product (`aria-keyshortcuts`, e.g. "Escape"). */
  keys?: string;
  onNote: () => void;
}) {
  return (
    <Button
      aria-keyshortcuts={keys}
      aria-label={label}
      className={cn("ld-ex-press", className)}
      onPress={onNote}
    >
      {children}
    </Button>
  );
}

/**
 * Calls `reset` once the picture has been `dirty` and untouched for `IDLE_RESET_MS`; never while it
 * is `held` (the pointer or the focus on it). `beat` changes with every change, restarting the clock.
 */
export function useIdleReset(dirty: boolean, held: boolean, beat: number, reset: () => void) {
  useEffect(() => {
    if (!dirty || held || beat < 0) return;
    const t = window.setTimeout(reset, IDLE_RESET_MS);
    return () => window.clearTimeout(t);
  }, [dirty, held, beat, reset]);
}
