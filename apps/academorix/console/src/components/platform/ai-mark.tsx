import {
  AI_MARK_BALL,
  AI_MARK_BARS,
  AI_MARK_LEAN,
  AI_MARK_VIEWBOX,
} from "@academorix/brand/ai-mark";
import { clsx } from "clsx";
import { createElement } from "react";

import { useT } from "@/components/i18n/i18n";

/**
 * The Academorix AI mark (`@academorix/brand/ai-mark`; rule in apps/academorix/docs/src/internal/standards/ui.md, "Academorix
 * AI"): three slanted speed bars trailing a ball. The console's one wrapper: no screen draws the
 * mark itself, and no screen uses a stock sparkle for AI.
 *
 * - Colour: `--ai-ink` from `@academorix/brand/ai.css` (grass-volt on Paper, Volt on Night). It
 *   stays Academorix lime inside an academy, like the logo.
 * - `working`: the bars streak towards the ball while a request runs (`.ai-thinking`). The ball
 *   stays. Under reduced motion the mark is still; the words beside it carry the state.
 * - Mirrored in right-to-left layouts.
 * - Decorative by default (beside the word "AI" or an action's words). Pass `alone` when the mark
 *   is the only thing that says "AI": it is then an image named "Academorix AI".
 * - Size: at least 16 px on its own; 12 px only inline beside caption text.
 */
export function AiMark({
  size = 16,
  working = false,
  alone = false,
  className,
}: {
  size?: number;
  working?: boolean;
  alone?: boolean;
  className?: string;
}) {
  const t = useT();
  return (
    <svg
      {...(alone ? { role: "img", "aria-label": t("console.ai.mark") } : { "aria-hidden": true })}
      className={clsx(
        "inline-block shrink-0 fill-current text-(--ai-ink) rtl:-scale-x-100",
        working && "ai-thinking",
        className,
      )}
      data-slot="ai-mark"
      data-working={working || undefined}
      height={size}
      // Inline, so a HeroUI Button's own `svg` size rule does not resize the mark.
      style={{ width: size, height: size }}
      viewBox={AI_MARK_VIEWBOX}
      width={size}
    >
      <g className="ai-mark-bars" transform={AI_MARK_LEAN}>
        {AI_MARK_BARS.map((bar, i) => createElement(bar.tag, { key: i, ...bar.attrs }))}
      </g>
      {createElement(AI_MARK_BALL.tag, AI_MARK_BALL.attrs)}
    </svg>
  );
}

/**
 * The mark as an icon component (`ComponentType<SVGProps>`) for registries that take one (the
 * settings list, nav). Decorative: the row's words say "AI".
 */
export function AiMarkIcon({ className }: { className?: string }) {
  return <AiMark className={className} size={16} />;
}
