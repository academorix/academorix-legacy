"use client";

import { useEffect, useState, type RefObject } from "react";

/** "dark" over a Night stage (or a dark page), "light" over a Paper stage, null: the page's theme. */
export type StageTone = "dark" | "light" | null;

/**
 * The tone of the stage drawn under the middle of a stuck bar (the header, or the product bar once
 * it pins), read from the nearest `.dark` / `.light` ancestor of what is under it. The stuck bar
 * takes that ground at about 85% with the blur, so it is never a grey film over an inverse stage
 * (PAGE-TYPES 11). `active` is false while the bar rests at the top of the page: nothing is read.
 */
export function useStageTone(ref: RefObject<HTMLElement | null>, active: boolean): StageTone {
  const [tone, setTone] = useState<StageTone>(null);
  // Resting again forgets the tone while rendering (React re-renders at once), so a bar that pins a
  // second time never starts on the old stage's tone.
  if (!active && tone !== null) setTone(null);
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      const bar = ref.current;
      if (!bar) return;
      const box = bar.getBoundingClientRect();
      const under = document
        .elementsFromPoint(window.innerWidth / 2, Math.max(1, box.top + box.height / 2))
        .find(
          (el) =>
            !bar.contains(el) &&
            el !== document.documentElement &&
            el !== document.body &&
            // The other bar (header or product bar) is never the stage: while both pass over the
            // same line, each reads the page under them (ACA-2301).
            !el.closest(".ld-header, .lk-pbar"),
        );
      // The tone belongs to the stage (the section or panel), never to a product frame drawn
      // inside it: a light frame in a Night panel must not turn the header light. A direct child
      // of main that is not a section (a `div.ov-next`) is its own stage.
      const host = under?.closest("section, main > *") ?? under;
      const stage = host?.closest(".dark, .light, [data-theme]");
      const next: StageTone = !stage
        ? null
        : stage.matches(".dark, [data-theme='dark']")
          ? "dark"
          : "light";
      setTone((prev) => (prev === next ? prev : next));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [ref, active]);
  return tone;
}
