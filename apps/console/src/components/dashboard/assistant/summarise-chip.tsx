import { Button } from "@heroui/react";
import { clsx } from "clsx";

import { AiMark } from "@/components/platform/ai-mark";
import { useT } from "@/lib/i18n";

import { useOptionalAssistant } from "./assistant-context";

/*
 * "✨ Summarise" — opens the assistant on the record the page registered with
 * `useAssistantContext`, and asks `prompt` (the chat streams the answer).
 */
export function SummariseChip({
  prompt,
  label,
  className,
}: {
  prompt: string;
  label?: string;
  className?: string;
}) {
  const t = useT();
  const assistant = useOptionalAssistant();
  if (!assistant) return null;
  const text = label ?? t("console.assistant.summarise");
  return (
    <Button
      aria-label={t("console.assistant.summariseWith", { label: text })}
      className={clsx("min-h-11 gap-1.5 rounded-full sm:min-h-8", className)}
      data-testid="summarise-chip"
      size="sm"
      variant="secondary"
      onPress={() => assistant.open({ prompt, send: true })}
    >
      <AiMark size={14} />
      {text}
    </Button>
  );
}
