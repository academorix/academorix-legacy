import { aiThinkingMotion } from "@academorix/brand/ai-states";
import { clsx } from "clsx";

import { useT } from "@/components/i18n/i18n";

import { AiMark } from "./ai-mark";
import { useAiReducedMotion } from "./ai-motion";

/**
 * Academorix AI is thinking (apps/academorix/help/src/internal/standards/ui.md, "Academorix AI", point 8): the AI mark with its
 * bars sprinting one after another, and the words ("Thinking…" by default) so the state never
 * rests on motion alone. Still under reduced motion. A polite live region: a screen reader hears
 * the words once.
 */
export function AiThinking({ label, className }: { label?: string; className?: string }) {
  const t = useT();
  const motion = aiThinkingMotion(useAiReducedMotion());
  return (
    <span
      aria-live="polite"
      className={clsx("inline-flex items-center gap-1.5 type-small text-muted", className)}
      data-motion={motion}
      data-slot="ai-thinking"
      role="status"
    >
      <AiMark size={16} working={motion === "sprint"} />
      <span>{label ?? t("ai.status.thinking")}</span>
    </span>
  );
}
