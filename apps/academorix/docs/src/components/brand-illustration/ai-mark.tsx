import {
  AI_MARK_BALL,
  AI_MARK_BARS,
  AI_MARK_LEAN,
  AI_MARK_VIEWBOX,
} from "@academorix/brand/ai-mark";
import { createElement } from "react";

/**
 * The Academorix AI mark (`@academorix/brand/ai-mark`; apps/academorix/docs/src/internal/standards/ui.md, "Academorix AI"): three
 * slanted speed bars trailing a ball, never a sparkle. Decorative beside the words it marks, so
 * hidden from assistive tech. Without a `className` (the header's "Ask the Assistant") its colour
 * (`--ai-ink`), size and the mirror in Arabic live in the help stylesheet (`.help-ai`); with one
 * (the Help Centre Assistant's parts, ACA-2732) the caller sizes it, the colour is `--ai-ink`
 * (`@academorix/brand/ai.css`) and it mirrors right to left. `working` streaks the bars while the
 * Assistant looks through the pages (still under reduced motion, ai.css).
 */
export function AiMark({ className, working = false }: { className?: string; working?: boolean }) {
  const look =
    className === undefined
      ? "help-ai"
      : `shrink-0 fill-current text-(--ai-ink) rtl:-scale-x-100 ${className}`;
  return (
    <svg
      aria-hidden="true"
      className={working ? `${look} ai-thinking` : look}
      focusable="false"
      viewBox={AI_MARK_VIEWBOX}
    >
      <g className="ai-mark-bars" transform={AI_MARK_LEAN}>
        {AI_MARK_BARS.map((bar, i) => createElement(bar.tag, { key: i, ...bar.attrs }))}
      </g>
      {createElement(AI_MARK_BALL.tag, AI_MARK_BALL.attrs)}
    </svg>
  );
}
