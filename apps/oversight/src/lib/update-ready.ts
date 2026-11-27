/*
 * "A new version is ready": the one place the page learns that a waiting worker can take over
 * (`lib/pwa.ts` `onUpdateReady`) and the one place the UI asks for it (`components/update-host.tsx`). A
 * plain store, no React, so the node test runs it as it is.
 */

type Listener = () => void;

let applyNow: (() => void) | null = null;
const listeners = new Set<Listener>();

/** Called by the registration when a new build is waiting; `apply` takes it over and reloads. */
export function announceUpdate(apply: () => void): void {
  applyNow = apply;
  for (const listener of listeners) listener();
}

/** The function that applies the waiting update, or `null` while none is waiting. */
export const pendingUpdate = (): (() => void) | null => applyNow;

export function subscribeUpdate(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** For a test: forget the waiting update and every listener. */
export function resetUpdate(): void {
  applyNow = null;
  listeners.clear();
}
