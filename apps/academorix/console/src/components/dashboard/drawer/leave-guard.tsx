import { useLeaveGuard as useSharedLeaveGuard, type LeaveGuard } from "@academorix/web-ui/overlays";

import { ConfirmDialog } from "../crud/confirm-dialog";

/*
 * The unsaved-changes guard for a full page editor that is not inside an overlay layer. The rules live
 * in `@academorix/web-ui/overlays` (`useLeaveGuard`); the console draws its prompt with its own
 * `ConfirmDialog` (the ⌘↵ key and the phone sheet under the new frame).
 */
export type { LeaveGuard };

export function useLeaveGuard(dirty: boolean): LeaveGuard {
  return useSharedLeaveGuard(dirty, ConfirmDialog);
}
