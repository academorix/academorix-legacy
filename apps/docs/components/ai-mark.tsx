import {
  AI_MARK_BALL,
  AI_MARK_BARS,
  AI_MARK_LEAN,
  AI_MARK_VIEWBOX,
} from "@academorix/brand/ai-mark";
import { createElement } from "react";

/**
 * The Academorix AI mark (`@academorix/brand/ai-mark`; docs/standards/ui.md, "Academorix AI"): three
 * slanted speed bars trailing a ball, never a sparkle. Decorative beside the words it marks
 * ("Explain this page", "Hand off to your Assistant"); its colour (`--ai-ink`), size and the mirror
 * in Arabic live in the help stylesheet (`.help-ai`).
 */
export function AiMark() {
  return (
    <svg aria-hidden="true" className="help-ai" focusable="false" viewBox={AI_MARK_VIEWBOX}>
      <g transform={AI_MARK_LEAN}>
        {AI_MARK_BARS.map((bar, i) => createElement(bar.tag, { key: i, ...bar.attrs }))}
      </g>
      {createElement(AI_MARK_BALL.tag, AI_MARK_BALL.attrs)}
    </svg>
  );
}
