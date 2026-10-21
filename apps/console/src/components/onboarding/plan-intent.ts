import { isAcademyPlanId, isSelfServePlan, type AcademyPlanId } from "@academorix/domain";

/*
 * The plan a visitor picked on the pricing page (`/sign-up?plan=pro`), kept on this browser so
 * the onboarding plan step can pre-select it after sign-up and email verification. A convenience
 * only: the trial is the same whatever is kept here, and the plan is bought later in Checkout.
 */

const KEY = "academorix.console.plan-intent";

export function rememberPlanIntent(plan: string | null): void {
  if (!plan || !isSelfServePlan(plan)) return;
  try {
    window.localStorage.setItem(KEY, plan);
  } catch {
    /* blocked storage: the step falls back to the most popular plan */
  }
}

export function readPlanIntent(): AcademyPlanId | null {
  try {
    const v = window.localStorage.getItem(KEY);
    return isAcademyPlanId(v) && isSelfServePlan(v) ? v : null;
  } catch {
    return null;
  }
}
