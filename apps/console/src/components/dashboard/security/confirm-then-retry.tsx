import { useMySecurity } from "@academorix/api/react";
import { useCallback, useRef, useState, type ReactNode } from "react";

import { ConfirmItsYou } from "./confirm-its-you";
import {
  confirmThenRetry,
  isConfirmDeclined,
  refusalKey,
  refusalRoute,
} from "./confirm-then-retry-model";

/*
 * A factor change that identity may refuse until this session proves a factor (ACA-2432): run it,
 * and on that refusal open "Confirm it's you" (an authenticator or backup code, the server's
 * step-up, which marks this session), then run it once more. Render `dialog` once in the card.
 * `message` turns a refusal that is NOT handled that way into its line (passkey only: sign in with
 * the passkey; a stale session: sign in again), or null; a closed dialog says nothing.
 * `onSignInAgain` (ACA-2437): the dialog also offers signing in again with a factor, then coming
 * back; choosing it closes the dialog as a no.
 */
export function useConfirmThenRetry(opts: { onSignInAgain?: () => void } = {}): {
  run: <T>(reason: string, action: () => Promise<T>) => Promise<T>;
  message: (e: unknown) => ReturnType<typeof refusalKey> | "declined";
  dialog: ReactNode;
} {
  const factors = useMySecurity().data;
  const [reason, setReason] = useState<string | null>(null);
  const answer = useRef<((ok: boolean) => void) | null>(null);

  const settle = useCallback((ok: boolean) => {
    const resolve = answer.current;
    answer.current = null;
    setReason(null);
    resolve?.(ok);
  }, []);

  const run = useCallback(
    <T,>(why: string, action: () => Promise<T>) =>
      confirmThenRetry(action, {
        route: (e) => refusalRoute(e, factors),
        confirm: () =>
          new Promise<boolean>((resolve) => {
            answer.current = resolve;
            setReason(why);
          }),
      }),
    [factors],
  );

  const message = useCallback(
    (e: unknown) => (isConfirmDeclined(e) ? "declined" : refusalKey(refusalRoute(e, factors))),
    [factors],
  );

  const { onSignInAgain } = opts;
  const dialog = (
    <ConfirmItsYou
      isOpen={reason !== null}
      reason={reason ?? ""}
      onConfirmed={() => settle(true)}
      onOpenChange={(open) => {
        if (open) return;
        // On success the dialog closes and THEN reports it, in the same tick: the yes wins, and a
        // close on its own (Cancel, Escape) answers no.
        queueMicrotask(() => settle(false));
      }}
      onSignInAgain={
        onSignInAgain
          ? () => {
              settle(false);
              onSignInAgain();
            }
          : undefined
      }
    />
  );

  return { run, message, dialog };
}
