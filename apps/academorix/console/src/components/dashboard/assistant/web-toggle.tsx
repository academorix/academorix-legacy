import { CircleCheck, Globe } from "@gravity-ui/icons";
import { ToggleButton } from "@heroui/react";

import { useT } from "@/components/i18n/i18n";

/*
 * "Search the web" on the assistant's prompt input (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md
 * item 11; apps/academorix/docs/src/internal/standards/ui.md "Assistant answers"). Shown only while the server says
 * `features.webSearch`; the server decides again on every question. While pressed, the next
 * question goes alone to the web search (no record on screen, no earlier messages, nothing
 * changed), so the hint under it says so. Pressed state is the button's `aria-pressed`, shown by
 * the tick icon as well as the colour.
 */

export function WebToggle({
  selected,
  isDisabled,
  onChange,
}: {
  selected: boolean;
  isDisabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  const t = useT();
  const Icon = selected ? CircleCheck : Globe;
  return (
    <ToggleButton
      className="min-h-11 gap-1.5 sm:min-h-8"
      data-testid="assistant-web-toggle"
      isDisabled={isDisabled}
      isSelected={selected}
      size="sm"
      variant="ghost"
      onChange={onChange}
    >
      <Icon aria-hidden className="size-4" />
      {t("console.assistant.web.toggle")}
    </ToggleButton>
  );
}
