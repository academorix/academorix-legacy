"use client";

/**
 * Typewriter: a line that types itself in when it meets the in-view rule (ui.md 5g.11 "Kit",
 * ACA-2385), one character a step (a quarter of --motion-quick), a little longer after a space or
 * the end of a sentence. Characters are what a reader sees (`graphemes`), so an Arabic letter keeps
 * its marks.
 *
 * - The whole line is in the HTML and read once by assistive tech; the typing is drawn over a
 *   hidden copy that holds the line's full size, so nothing around it moves.
 * - Plays once per page view by default; `replay` types it again each time it comes back into view
 *   (for a looped demo). Hover and focus do not hold it (a line being typed is not a control).
 * - Reduced motion, the server and no script: the whole line at once.
 *
 *   <Typewriter text={copy.prompt} />
 */
import { useEffect, useMemo, useRef, useState, type ElementType } from "react";

import { rectInFirstView } from "./enter-client";
import { useDemoInView, useLoop } from "./in-view";
import { graphemes, typeDelays, typedText } from "./motion-kit-core";
import { DURATION, TYPE_STEP_MS } from "./motion-tokens";

export function Typewriter({
  text,
  as: Tag = "span",
  lang,
  replay = false,
  first = DURATION.snap,
  step = TYPE_STEP_MS,
  className,
  caret = true,
}: {
  text: string;
  as?: ElementType;
  /** The language of the line (for the character breaks); the page's by default. */
  lang?: string;
  /** Type it again each time it comes back into view. */
  replay?: boolean;
  /** Before the first character (ms). */
  first?: number;
  /** One character (ms). */
  step?: number;
  className?: string;
  /** Show a caret while it types. */
  caret?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  const parts = useMemo(() => graphemes(text, lang), [text, lang]);
  const delays = useMemo(() => typeDelays(parts, step), [parts, step]);
  const demo = useDemoInView(ref, { hold: false });
  /** -1: the whole line, untouched (server, first window, reduced motion); 0…n: typed so far. */
  const [count, setCount] = useState(-1);
  const done = count >= parts.length;

  // Armed once the page is live: a line below the first window starts empty and types on entry; one
  // already on screen was painted whole and stays whole (the runtime's first-window rule).
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!rectInFirstView(el.getBoundingClientRect())) setCount(0);
  }, []);

  // Back in view: an unfinished line starts again; a finished one types again only on `replay`.
  const [round, setRound] = useState(demo.round);
  if (round !== demo.round) {
    setRound(demo.round);
    if (count >= 0 ? !done || replay : replay && demo.round > 1) setCount(0);
  }
  useLoop(demo, {
    first,
    // the wait before the next character (the loop reads it after each step)
    every: delays[Math.max(0, Math.min(parts.length - 1, count))] ?? step,
    steps: count < 0 || (done && !replay) ? 0 : parts.length,
    onStep: (n) => setCount(n),
  });

  // before the first entry (and under reduced motion) the line is whole: the settled frame
  const shown = demo.reduced || count < 0 ? text : typedText(parts, count);
  const typing = !demo.reduced && count >= 0 && !done;
  return (
    <Tag className={className ? `mk-type ${className}` : "mk-type"} lang={lang} ref={ref}>
      <span className="mk-type-full">{text}</span>
      <span aria-hidden="true" className="mk-type-shown" data-typing={typing ? "" : undefined}>
        {shown}
        {caret && typing ? <span className="mk-type-caret" /> : null}
      </span>
    </Tag>
  );
}
