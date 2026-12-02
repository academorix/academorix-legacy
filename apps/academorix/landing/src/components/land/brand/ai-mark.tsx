import {
  AI_MARK_BALL,
  AI_MARK_BARS,
  AI_MARK_LEAN,
  AI_MARK_VIEWBOX,
} from "@academorix/brand/ai-mark";
import { cn } from "@heroui/styles";
import { createElement } from "react";

/**
 * The Academorix AI mark on the site: three slanted speed bars trailing a ball
 * (`@academorix/brand/ai-mark`; apps/academorix/docs/src/internal/standards/ui.md, "Academorix AI"), never a sparkle. Decorative
 * beside the word it marks ("Beta", "Ask Academorix AI"), so hidden from assistive tech; mirrored
 * in right-to-left layouts. Colour comes from the caller's `text-(--ai-*)` token (`--ai-ink` on the
 * page, `--ai-on-volt` on a volt badge). `working` streaks the bars (`ai.css`, still under reduced
 * motion).
 */
export function AiMark({ className, working = false }: { className?: string; working?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      className={cn("shrink-0 fill-current rtl:-scale-x-100", working && "ai-thinking", className)}
      viewBox={AI_MARK_VIEWBOX}
    >
      <g className="ai-mark-bars" transform={AI_MARK_LEAN}>
        {AI_MARK_BARS.map((bar, i) => createElement(bar.tag, { key: i, ...bar.attrs }))}
      </g>
      {createElement(AI_MARK_BALL.tag, AI_MARK_BALL.attrs)}
    </svg>
  );
}
