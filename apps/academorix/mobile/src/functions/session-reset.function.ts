/*
 * Everything this device holds for the person who is signed in, dropped in one place.
 *
 * Runs on sign-out, on every new sign-in (before the next person's `me` loads), on entering or
 * ending a support session, and after an academy switch. Kept free of React Native imports so
 * it is unit-tested in node (`session-reset.test.ts`); `session.tsx` wires the real pieces.
 *
 * What it clears:
 *   - the API client's per-person state: a pinned bearer, the tenancy snapshot and the cached
 *     short-lived JWT (which names the previous person — reusing it showed their data);
 *   - TanStack Query: in-flight queries are cancelled first (so a late response cannot land in
 *     the next person's cache), then every query and mutation is removed. The app has no
 *     persisted query cache — if one is ever added, it must be cleared here as well;
 *   - the image cache (memory + disk): private photos load through signed URLs;
 *   - the remote Member Config (the Bootstrap Config stays);
 *   - on sign-out only, the offline mutation queue (spec 054 11.6) and Match Day's per-fixture
 *     event queues (athlete ids and injury flags: src/functions/match-queue-store.function.ts);
 *   - the Desk board kept on the device for today (spec 054 OD-3, row 15.50);
 *   - idempotency keys held between screens (check-out and expense claim attempts: lib/request-keys.ts);
 *   - a phone camera's credential (camera-phone.function.ts): a phone handed to the next person is never still a camera.
 *
 * The session token in SecureStore is ended by `identity.signOut()` in the session provider.
 */

/** The subset of QueryClient this needs. */
export interface ResettableQueryClient {
  cancelQueries(): Promise<void>;
  clear(): void;
}

export interface SessionResetDeps {
  /** Forgets the API client's pinned token, tenancy snapshot and cached JWT. */
  forgetApiState: () => Promise<void> | void;
  queryClient: ResettableQueryClient;
  /** expo-image's caches; failures are ignored. */
  clearImageCache?: () => Promise<unknown> | unknown;
  /** Remote config: drop the Member Config. */
  forgetMemberConfig?: () => void;
  /** Close the realtime WebSocket (presence, Live Boards). */
  closeRealtime?: () => void;
  /**
   * Empties the offline queue (spec 054 11.6). Sign-out only: an academy switch or a support
   * session keeps the person's other lanes, paused until they come back.
   */
  wipeOfflineQueue?: () => Promise<unknown> | unknown;
  /** Match Day's offline event queues (src/functions/match-queue-store.function.ts). Sign-out only, like the above. */
  wipeMatchQueues?: () => Promise<unknown> | unknown;
  /** The Desk board kept on the device for today (spec 054 OD-3, row 15.50). Every reset. */
  wipeDeskBoard?: () => Promise<unknown> | unknown;
  /** An Android app-icon choice waiting for the background (src/functions/app-icon.function.ts). Every reset. */
  dropPendingAppIcon?: () => void;
  /** Idempotency keys kept between screens (check-out, expense claim): `request-keys.ts`. Every reset. */
  forgetRequestKeys?: () => void;
  /** A phone camera's credential in the secure store (`camera-phone.ts`, ACA-2830). Every reset. */
  forgetCameraCredential?: () => Promise<unknown> | unknown;
}

export async function resetPerUserState(deps: SessionResetDeps): Promise<void> {
  // Cancel before anything else so no in-flight request resolves into a cleared cache.
  await deps.queryClient.cancelQueries().catch(() => undefined);
  await Promise.resolve(deps.forgetApiState()).catch(() => undefined);
  deps.queryClient.clear();
  deps.forgetMemberConfig?.();
  deps.closeRealtime?.();
  await Promise.resolve()
    .then(() => deps.clearImageCache?.())
    .catch(() => undefined);
  await Promise.resolve()
    .then(() => deps.wipeOfflineQueue?.())
    .catch(() => undefined);
  await Promise.resolve()
    .then(() => deps.wipeMatchQueues?.())
    .catch(() => undefined);
  await Promise.resolve()
    .then(() => deps.wipeDeskBoard?.())
    .catch(() => undefined);
  try {
    deps.dropPendingAppIcon?.();
  } catch {
    // a store that cannot reset must not block the rest
  }
  try {
    deps.forgetRequestKeys?.();
  } catch {
    // a store that cannot reset must not block the rest
  }
  await Promise.resolve()
    .then(() => deps.forgetCameraCredential?.())
    .catch(() => undefined);
}
