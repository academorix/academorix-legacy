import { aiNotForRole, isDeniedAssistantKind } from "@academorix/api";
import { useAssistantAvailability } from "@academorix/api/react";
import { useCallback } from "react";

import { AiAction } from "@/components/platform/ai-action";
import { AiNotForRole } from "@/components/platform/ai-not-for-role";
import { useT } from "@/components/i18n/i18n";

import { useOptionalAssistant } from "./assistant-context";
import { handoffLabel } from "./handoff-model";

/*
 * "Hand to the Assistant" (console revamp R1-29, board `AiHandoff`): the same action in every
 * place a page offers it (a record's More menu, a list's bulk bar, a notice, a create form). It
 * opens the one assistant panel, sends the page's prompt at once and names the work in the
 * panel's "Working on" strip; the person keeps working and the Assistant hands back a draft they
 * confirm (the server-built approval card). It never acts on its own.
 *
 * What it may never be handed: medical and safeguarding records (the kind is refused here, and
 * the context registry and the server refuse them again), deletions and money above a limit (the
 * server answers "I can't do this one" and changes nothing). Where the server says AI is not for
 * the person's role, the entry point is the muted "not available" line (ui.md point 10).
 */

export interface HandToAssistantRequest {
  /** What the Assistant is asked to do ("Remind these five families about their overdue invoices"). */
  prompt: string;
  /** The work in a few words, for "Working on: …" ("5 overdue invoices"). */
  label: string;
  /** The kind of record the work is about; a medical or safeguarding kind is never handed over. */
  kind?: string | null;
}

/**
 * For a menu item or a bulk-bar button that cannot be an `AiAction` (a HeroUI `Dropdown` item):
 * returns the hand-off, or `null` when there is no assistant here or the kind may never be handed.
 * The caller still hides the item when the server says AI is not for the role.
 */
export function useHandToAssistant(): ((req: HandToAssistantRequest) => void) | null {
  const assistant = useOptionalAssistant();
  const open = assistant?.open;
  const hand = useCallback(
    (req: HandToAssistantRequest) => {
      if (!open || isDeniedAssistantKind(req.kind)) return;
      const label = handoffLabel(req.label);
      open({ prompt: req.prompt, send: true, handoff: label ? { label } : undefined });
    },
    [open],
  );
  return open ? hand : null;
}

/** The hand-off as an AI action (the AI edge, never a filled button), beside the area's one Volt action. */
export function HandToAssistant({
  prompt,
  label,
  kind,
  action,
  size,
  className,
  "data-testid": testId = "hand-to-assistant",
}: HandToAssistantRequest & {
  /** The action's words; "Hand to the Assistant" by default ("Fix these 8 rows", "Fill this for me"). */
  action?: string;
  size?: "sm" | "md";
  className?: string;
  "data-testid"?: string;
}) {
  const t = useT();
  const assistant = useOptionalAssistant();
  const hand = useHandToAssistant();
  const availability = useAssistantAvailability(!!assistant);
  if (!assistant || !hand || isDeniedAssistantKind(kind)) return null;
  if (aiNotForRole(availability.data)) return <AiNotForRole className={className} />;
  if (availability.data?.available === false) return null;
  return (
    <AiAction
      action={action ?? t("console.assistant.handoff.action")}
      className={className}
      data-testid={testId}
      size={size}
      onPress={() => hand({ prompt, label, kind })}
    />
  );
}
