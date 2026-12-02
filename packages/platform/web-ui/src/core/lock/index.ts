/*
 * @academorix/web-ui/lock: the session lock of the console and Ops (ui.md "Lock screen (console and
 * Ops)", CTO 27 Nov 2026). One lock screen, one lock state shared by every tab, one idle timer.
 */
export { clearSensitiveQueries, isSensitiveQuery } from "./clear-sensitive";
export { useClearSensitiveOnLock, useIdleLock, useLockShortcut, useLocked } from "./hooks";
export {
  CONSOLE_IDLE_LOCK_MINUTES,
  idleExpired,
  isLockShortcut,
  OPS_IDLE_LOCK_MINUTES,
  watchIdle,
} from "./idle";
export { LockGate } from "./lock-gate";
export { LockScreen, type LockCodeFieldProps, type LockScreenPerson } from "./lock-screen";
export {
  SecondFactorPanel,
  UnlockNoticeLine,
  WAY_NAME_KEY,
  type SecondFactorPanelProps,
} from "./second-factor-panel";
export { OtherWays } from "./other-ways";
export {
  createSessionLock,
  learnLockSession,
  LOCK_CHANNEL_NAME,
  LOCK_SETTLE_MS,
  openLockChannel,
  type LockChannel,
  type LockReason,
  type SessionLockStore,
} from "./lock-store";
export {
  canUseCode,
  createUnlockFlow,
  hasFallback,
  isPasskeyNotUsed,
  otherWays,
  unlockNoticeOf,
  waysOf,
  type UnlockActions,
  type UnlockFactors,
  type UnlockMode,
} from "./unlock-flow";
export { useSessionLock, type SessionLockOptions } from "./use-session-lock";
export { unlockFactorsOf, type FactorAction, type SecurityFactsLike } from "./factors";
export { useUnlockActions, type UnlockActionsOptions } from "./use-unlock-actions";
export { getPasskeyAssertion, passkeysUsableHere } from "./webauthn";
