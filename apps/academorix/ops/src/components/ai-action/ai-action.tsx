import { Button } from "@heroui/react";

import { useI18n } from "@/components/i18n/i18n";

import { AiMark } from "../ai-mark/ai-mark";

/**
 * An AI action in the ops console (apps/academorix/help/src/internal/standards/ui.md "Academorix AI", point 3): the brand AI
 * mark, the action in words and a small "AI" tag, on a surface-coloured button inside the 1.5 px
 * AI edge (`.ai-edge`, `@academorix/brand/ai.css`). Never a filled button: it sits beside the
 * page's one primary action. The accessible name says what it does and that AI does it; while
 * it runs the button is pending and the words say so (colour is never the only signal).
 */
export function AiAction({
  action,
  onPress,
  isPending = false,
  isDisabled = false,
}: {
  action: string;
  onPress: () => void;
  isPending?: boolean;
  isDisabled?: boolean;
}) {
  const { t } = useI18n();
  return (
    <span className="ai-edge inline-flex rounded-(--radius)">
      <Button
        aria-label={t("ops.ai.assist.withAi", { action })}
        className="gap-2 rounded-(--radius)"
        isDisabled={isDisabled}
        isPending={isPending}
        size="sm"
        variant="secondary"
        onPress={onPress}
      >
        <AiMark className={isPending ? "ai-thinking" : undefined} height={14} width={14} />
        {action}
        <span className="rounded-control border border-separator px-1 text-[10px] font-semibold">
          {t("ops.ai.assist.tag")}
        </span>
      </Button>
    </span>
  );
}
