import {
  AI_MARK_BALL,
  AI_MARK_BARS,
  AI_MARK_LEAN,
  AI_MARK_VIEWBOX,
} from "@academorix/brand/ai-mark";
import { createElement, type SVGProps } from "react";

/**
 * The Academorix AI mark (`@academorix/brand/ai-mark`, apps/academorix/help/src/internal/standards/ui.md "Academorix AI") for
 * the ops console: three slanted speed bars trailing a ball, in the brand AI ink (`--ai-ink`),
 * mirrored right to left. Decorative: the words beside it (a nav label, a page title) say "AI".
 * Never a stock sparkle.
 */
export function AiMark({ className, ...rest }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      aria-hidden
      {...rest}
      className={`fill-current text-(--ai-ink) rtl:-scale-x-100 ${className ?? ""}`}
      data-slot="ai-mark"
      viewBox={AI_MARK_VIEWBOX}
    >
      <g transform={AI_MARK_LEAN}>
        {AI_MARK_BARS.map((bar, i) => createElement(bar.tag, { key: i, ...bar.attrs }))}
      </g>
      {createElement(AI_MARK_BALL.tag, AI_MARK_BALL.attrs)}
    </svg>
  );
}
