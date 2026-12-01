import { aiNotForRole } from "@academorix/api";
import { useAssistantAvailability } from "@academorix/api/react";

import { AiAction } from "@/components/platform/ai-action";
import { AiNotForRole } from "@/components/platform/ai-not-for-role";
import { useT } from "@/components/i18n/i18n";

import { useOptionalAssistant } from "./assistant-context";

/*
 * "Summarise" with Academorix AI — opens the assistant on the record the page registered with
 * `useAssistantContext`, and asks `prompt` (the chat streams the answer). An AiAction (the AI edge,
 * never a filled button): it sits beside the page's one Volt action, never replaces it.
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
  // Medical / safeguarding staff: the server's availability answer says AI is not for the role.
  const availability = useAssistantAvailability(!!assistant);
  if (!assistant) return null;
  if (aiNotForRole(availability.data)) return <AiNotForRole className={className} />;
  return (
    <AiAction
      action={label ?? t("console.assistant.summarise")}
      className={className}
      data-testid="summarise-chip"
      onPress={() => assistant.open({ prompt, send: true })}
    />
  );
}
