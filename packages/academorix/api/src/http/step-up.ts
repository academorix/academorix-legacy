import { stableCodeIn } from "@academorix/domain";

import type { UrlFetch } from "./retry";

/*
 * Step-up in the transport (ops auth hardening). A sensitive operator write is refused with 403
 * and the stable code `operator_step_up_required` until the session proves a second factor
 * again; an idle-locked operator session refuses every operator route with
 * `operator_session_locked`. Either way nothing ran, so once the person has confirmed, the SAME
 * request — same URL, same body, same Idempotency-Key — is sent again, once.
 *
 * The app supplies `confirm` (it opens its "Confirm it's you" dialog and resolves true once the
 * factor was proved, false when the person closed it). Requests refused while the dialog is open
 * wait for the same answer, so one confirmation releases them all. With no `confirm` the
 * refusal is returned as it came.
 */

export interface StepUpOptions {
  /** Ask the person to prove a second factor. Resolve true once proved, false to give up. */
  confirm(reason: "step_up" | "locked"): Promise<boolean>;
  /** The operator session passed its maximum age (`operator_session_expired`): sign in again. */
  onExpired?(): void;
}

export const STEP_UP_CODES: Readonly<Record<string, "step_up" | "locked">> = {
  operator_step_up_required: "step_up",
  // ACA-2769: a member's act behind requireFresh (lib/step-up.ts): API keys, a factor reset,
  // closing the academy. The app opens "Confirm it's you"; the same request is sent again.
  step_up_required: "step_up",
  operator_session_locked: "locked",
  // The member session lock (console and Ops, CTO 27 Nov 2026): the app shows its lock screen and,
  // once unlocked, the same request is sent again.
  session_locked: "locked",
};
export const SESSION_EXPIRED_CODE = "operator_session_expired";

/** The stable code of a 403 answer, read from a copy of the body (the original stays unread). */
export async function refusalCode(res: Response): Promise<string | undefined> {
  if (res.status !== 403) return undefined;
  try {
    const body: unknown = await res.clone().json();
    return stableCodeIn(
      body !== null && typeof body === "object" ? Reflect.get(body, "details") : undefined,
    );
  } catch {
    return undefined;
  }
}

export function stepUpFetch(inner: UrlFetch, opts: StepUpOptions | undefined): UrlFetch {
  if (!opts) return inner;
  let pending: Promise<boolean> | null = null;
  const confirmOnce = (reason: "step_up" | "locked"): Promise<boolean> => {
    pending ??= Promise.resolve()
      .then(() => opts.confirm(reason))
      .catch(() => false)
      .finally(() => {
        pending = null;
      });
    return pending;
  };
  return async (input, init) => {
    const res = await inner(input, init);
    const code = await refusalCode(res);
    if (code === SESSION_EXPIRED_CODE) {
      opts.onExpired?.();
      return res;
    }
    const reason = code ? STEP_UP_CODES[code] : undefined;
    if (!reason) return res;
    if (!(await confirmOnce(reason))) return res;
    await res.body?.cancel().catch(() => undefined);
    // Once: a second refusal (the factor was not accepted after all) goes back to the caller.
    return inner(input, init);
  };
}
