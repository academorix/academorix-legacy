/*
 * "Confirm it's you" for the API client (ACA-2769). A request refused with `step_up_required` (an
 * act behind requireFresh: API keys, a factor reset, closing the academy) asks here; the dialog
 * (`StepUpPrompt`, mounted once in the console gate) shows, and the request is sent again once the
 * person proved a factor, or returned as refused when they closed it. Requests refused while the
 * dialog is open wait for the same answer (the transport asks once, packages/academorix/api
 * http/step-up.ts). `session_locked` is the lock screen's (lib/session-lock.ts), not this.
 *
 * No React: the store is a promise and a flag, so its order is tested on its own.
 */

type Listener = () => void;

export interface StepUpPromptStore {
  /** Open the dialog (or join the open one); true once a factor was proved, false when closed. */
  ask(): Promise<boolean>;
  /** The dialog's answer. The first answer wins; later ones do nothing. */
  answer(ok: boolean): void;
  /** Whether the dialog is open. */
  isOpen(): boolean;
  subscribe(listener: Listener): () => void;
}

export function createStepUpPrompt(): StepUpPromptStore {
  let resolve: ((ok: boolean) => void) | null = null;
  let pending: Promise<boolean> | null = null;
  const listeners = new Set<Listener>();
  const emit = () => {
    for (const l of listeners) l();
  };
  return {
    ask() {
      if (pending) return pending;
      pending = new Promise<boolean>((r) => {
        resolve = r;
      });
      emit();
      return pending;
    },
    answer(ok) {
      const r = resolve;
      if (!r) return;
      resolve = null;
      pending = null;
      emit();
      r(ok);
    },
    isOpen: () => pending !== null,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const stepUpPrompt = createStepUpPrompt();
