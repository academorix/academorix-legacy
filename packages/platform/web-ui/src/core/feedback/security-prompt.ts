import { isSecondFactorRequired } from "./errors";

/*
 * The security enrolment prompt's switch (row 20.7). Connecting Stripe, payouts and exports are
 * refused for an account without a passkey or two-step verification; wherever that refusal
 * lands (`notify.apiError`, a failed mutation, an inline ErrorState) the console opens one
 * dialog with the enrolment cards instead of a generic error. Plain module state so non-React
 * code can open it; `SecondFactorPromptHost` (mounted once in app/root.tsx) renders it.
 */

type Listener = () => void;
const listeners = new Set<Listener>();
let open = false;

const emit = () => {
  for (const l of listeners) l();
};

export function openSecurityPrompt(): void {
  if (open) return;
  open = true;
  emit();
}

export function closeSecurityPrompt(): void {
  if (!open) return;
  open = false;
  emit();
}

/** For `useSyncExternalStore`. */
export const securityPromptStore = {
  subscribe: (l: Listener) => {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
  isOpen: () => open,
};

/** Opens the prompt when `e` is the second-factor refusal; true means "handled, show no error". */
export function promptSecurityFor(e: unknown): boolean {
  if (!isSecondFactorRequired(e)) return false;
  openSecurityPrompt();
  return true;
}
