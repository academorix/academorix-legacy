/*
 * The "Confirm it's you" request, between the transport and the dialog. A sensitive operator
 * write is refused until the session proves a second factor again; the HTTP client then calls
 * `requestStepUp()` (see `lib/backend.ts`) and waits. The dialog (`components/step-up-dialog.tsx`)
 * shows while a request is pending and answers it: true once the factor was proved (the client
 * sends the same request again, with the same Idempotency-Key), false when the person closed it
 * (the write's own error is shown where it was started).
 *
 * One request at a time: writes refused while the dialog is open wait for the same answer.
 * No React here, so the store is tested on its own.
 */

type Listener = () => void;

export interface StepUpStore {
  /** Ask for a confirmation; resolves with the person's answer. */
  request(): Promise<boolean>;
  /** Whether a confirmation is being asked for (the dialog is open). */
  pending(): boolean;
  /** Answer the pending request, if any. */
  settle(confirmed: boolean): void;
  subscribe(listener: Listener): () => void;
}

export function createStepUpStore(): StepUpStore {
  let waiting: { promise: Promise<boolean>; resolve: (v: boolean) => void } | null = null;
  const listeners = new Set<Listener>();
  const emit = () => listeners.forEach((l) => l());
  return {
    request() {
      if (!waiting) {
        let resolve!: (v: boolean) => void;
        const promise = new Promise<boolean>((r) => (resolve = r));
        waiting = { promise, resolve };
        emit();
      }
      return waiting.promise;
    },
    pending: () => waiting !== null,
    settle(confirmed) {
      const w = waiting;
      if (!w) return;
      waiting = null;
      w.resolve(confirmed);
      emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The app's one store (the transport and the dialog share it). */
export const stepUp = createStepUpStore();

/*
 * The operator session was refused as locked or expired by a request (not by the session poll):
 * the shell re-reads the session at once, so its lock screen or the sign-in shows without
 * waiting for the next poll.
 */
const sessionListeners = new Set<Listener>();
export const onOperatorSessionRefused = (l: Listener): (() => void) => {
  sessionListeners.add(l);
  return () => sessionListeners.delete(l);
};
export const operatorSessionRefused = (): void => sessionListeners.forEach((l) => l());
