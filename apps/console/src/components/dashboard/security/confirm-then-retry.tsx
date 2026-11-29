import { stableErrorCode } from "@academorix/api";
import { useCallback, useRef, useState, type ReactNode } from "react";

import { ConfirmItsYou } from "./confirm-its-you";
import {
  confirmThenRetry,
  isConfirmDeclined,
  refusalKey,
  refusalRoute,
} from "./confirm-then-retry-model";

/*
 * A factor change identity may refuse until this session proves a factor (ACA-2432, ACA-2437,
 * fresh since ACA-2769): run it, and on that refusal open "Confirm it's you" (the shared second
 * step: a passkey on this session, an authenticator or backup code, or the emailed code where it
 * counts; the server's step-up marks this session), then run it once more. Render `dialog` once in
 * the card. `message` turns a refusal that is NOT handled that way into its line (an act the
 * mailbox can't confirm: turn on a factor first; a stale session: sign in again), or null; a closed
 * dialog says nothing.
 */
export function useConfirmThenRetry(): {
  run: <T>(reason: string, action: () => Promise<T>) => Promise<T>;
  message: (e: unknown) => ReturnType<typeof refusalKey> | "declined";
  dialog: ReactNode;
} {
  const [reason, setReason] = useState<string | null>(null);
  const answer = useRef<((ok: boolean) => void) | null>(null);

  const settle = useCallback((ok: boolean) => {
    const resolve = answer.current;
    answer.current = null;
    setReason(null);
    resolve?.(ok);
  }, []);

  const route = useCallback((e: unknown) => refusalRoute(e, stableErrorCode(e)), []);

  const run = useCallback(
    <T,>(why: string, action: () => Promise<T>) =>
      confirmThenRetry(action, {
        route,
        confirm: () =>
          new Promise<boolean>((resolve) => {
            answer.current = resolve;
            setReason(why);
          }),
      }),
    [route],
  );

  const message = useCallback(
    (e: unknown) => (isConfirmDeclined(e) ? "declined" : refusalKey(route(e))),
    [route],
  );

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
    />
  );

  return { run, message, dialog };
}
