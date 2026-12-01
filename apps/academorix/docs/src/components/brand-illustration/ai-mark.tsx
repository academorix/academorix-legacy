import {
  AI_MARK_BALL,
  AI_MARK_BARS,
  AI_MARK_LEAN,
  AI_MARK_VIEWBOX,
} from "@academorix/brand/ai-mark";
import { createElement } from "react";

/**
 * The Academorix AI mark in the Help Centre (ACA-2732): three slanted speed bars trailing a ball
 * (`@academorix/brand/ai-mark`; apps/academorix/docs/src/internal/standards/ui.md "Academorix AI"), never a sparkle. Decorative
 * beside the words it marks, so hidden from assistive tech; mirrored right to left. Its colour is
 * `--ai-ink` (`@academorix/brand/ai.css`). `working` streaks the bars while the Assistant looks
 * through the pages (still under reduced motion, ai.css).
 */
export function AiMark({
  className = "",
  working = false,
}: {
  className?: string;
  working?: boolean;
}) {
  return (
    <svg
      aria-hidden="true"
      className={`shrink-0 fill-current text-(--ai-ink) rtl:-scale-x-100 ${working ? "ai-thinking" : ""} ${className}`}
      viewBox={AI_MARK_VIEWBOX}
    >
      <g className="ai-mark-bars" transform={AI_MARK_LEAN}>
        {AI_MARK_BARS.map((bar, i) => createElement(bar.tag, { key: i, ...bar.attrs }))}
      </g>
      {createElement(AI_MARK_BALL.tag, AI_MARK_BALL.attrs)}
    </svg>
  );
}
