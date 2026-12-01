import { clsx } from "clsx";

import { Mark } from "./mark";
import { useT } from "@/components/i18n/i18n";

import { AiMark } from "./ai-mark";

/**
 * The AI draft label (apps/academorix/help/src/internal/standards/ui.md, "Academorix AI", point 7): under anything Academorix
 * AI wrote for a person to send or save — "AI draft · check before sending" — with the mark at
 * caption size and, when the server metered it, the credits it used ("4 credits"). Muted words, the
 * mark in the AI ink; never a warning colour (it is a reminder, not an error).
 */
export function AiDraftLabel({ credits, className }: { credits?: number; className?: string }) {
  const t = useT();
  return (
    <p
      className={clsx(
        "inline-flex flex-wrap items-center gap-1.5 type-small text-muted",
        className,
      )}
      data-slot="ai-draft-label"
    >
      <AiMark size={12} />
      <span>{t("ai.draftLabel.text")}</span>
      {credits !== undefined ? (
        <>
          <Mark className="size-1 bg-current" />
          <span data-slot="ai-draft-credits">{t("ai.draftLabel.credits", { count: credits })}</span>
        </>
      ) : null}
    </p>
  );
}
