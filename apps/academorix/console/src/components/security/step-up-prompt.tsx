import { useSyncExternalStore } from "react";

import { ConfirmItsYou } from "@/components/dashboard/security/confirm-its-you";
import { stepUpPrompt } from "@/functions/step-up-prompt";

/*
 * The API client's "Confirm it's you" (ACA-2769, lib/step-up-prompt.ts): mounted once in the console
 * gate, shown while a request refused with `step_up_required` waits. Proving a factor sends the
 * request again; closing it returns the refusal to the screen that made it.
 */
export function StepUpPrompt() {
  const open = useSyncExternalStore(
    stepUpPrompt.subscribe,
    stepUpPrompt.isOpen,
    stepUpPrompt.isOpen,
  );
  return (
    <ConfirmItsYou
      isOpen={open}
      onConfirmed={() => stepUpPrompt.answer(true)}
      onOpenChange={(next) => {
        if (next) return;
        // On success the dialog closes and THEN reports it, in the same tick: the yes wins.
        queueMicrotask(() => stepUpPrompt.answer(false));
      }}
    />
  );
}
