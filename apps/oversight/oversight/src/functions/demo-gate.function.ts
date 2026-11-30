import { useBetaAccess } from "@academorix/oversight-api/react";

import { isDemo } from "./mode.function";

/**
 * Whether the demo's invitation-code gate is up (the Demo menu's "invitation code" switch). Read by the gate in
 * `app.tsx`, which shows the code page in place of the sign-in while it is locked.
 *
 * `useBetaAccess` asks the demo host's `getBetaAccess`, so a production build never calls it: the choice is made
 * once, here, from the build's constant, and the hook it does not choose is unreferenced and dropped. Both
 * values are hooks of the same shape, so the gate calls one of them on every render, in the same order.
 */
function useCodeGateLocked(): boolean {
  return useBetaAccess().data?.gate === "locked";
}

const neverLocked = (): boolean => false;

export const useDemoGateLocked: () => boolean = isDemo ? useCodeGateLocked : neverLocked;
