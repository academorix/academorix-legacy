/*
 * The step logic the concern and the incident report share (both are short, calm, multi-step forms that
 * send once at the end). Pure: the screens keep what was typed in their own state, and these only decide
 * which step comes next, so going next or back can never touch the typed text.
 */

/** What Next does on `step`: stay (and show the problem) when this step has one, otherwise go on. */
export function nextStep(
  step: number,
  total: number,
  issueStep: number | null,
): { step: number; blocked: boolean } {
  if (issueStep === step) return { step, blocked: true };
  return { step: Math.min(step + 1, total), blocked: false };
}

/** What Back does: one step earlier, never before the first. */
export function previousStep(step: number): number {
  return Math.max(step - 1, 1);
}

/** Where a send that found a problem takes the person: the step it belongs to, else the first. */
export function stepForSubmitIssue(issueStep: number | null | undefined): number {
  return issueStep ?? 1;
}

/**
 * One send at a time. `begin()` is true for the first caller only, until `end()`: a second press (or a
 * retry fired while the photo is still uploading, before the request is pending) is ignored, so a
 * report or a concern is never sent twice.
 */
export function createSubmitGate(): {
  begin: () => boolean;
  end: () => void;
  isBusy: () => boolean;
} {
  let busy = false;
  return {
    begin: () => {
      if (busy) return false;
      busy = true;
      return true;
    },
    end: () => {
      busy = false;
    },
    isBusy: () => busy,
  };
}
