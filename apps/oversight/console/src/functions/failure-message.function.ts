import { clock } from "./countdown.function.ts";
import type { WriteFailure } from "./write-failure.function";

/*
 * The words of a refused write, as catalogue keys, with no React (the node test runs this file as it
 * is). `lib/write-failure.ts` says WHAT a failure is; this says which sentence the person reads, so
 * the settings screens' toasts (`useWriteFail`) and the app's own announcer (`FailureHost`) never
 * disagree. A step-up refusal has no sentence: the step-up sheet is the answer.
 *
 *   key       the catalogue key of the sentence
 *   tryFirst  a key built at runtime for one reason of a refusal (`<prefix>last_holder`): used when the
 *             catalogue has it, else `key`
 *   values    what the sentence fills in (`time`: the wait as a clock)
 */

export interface FailureMessage {
  key: string;
  tryFirst?: string;
  values?: { time: string };
}

export function failureMessageOf(failure: WriteFailure | null, prefix = ""): FailureMessage | null {
  if (!failure) return null;
  switch (failure.kind) {
    case "step_up":
    case "second_factor":
      return null;
    case "not_available":
      return { key: "oversight.kit.error.not_available.title" };
    case "stale":
      return { key: "oversight.settings.error.aborted" };
    case "refused":
      return {
        key: "oversight.settings.error.failed_precondition",
        tryFirst: `${prefix}${failure.reason}`,
      };
    case "permission":
      return { key: "oversight.settings.error.permission_denied" };
    case "limited":
      return failure.retryAfterSeconds
        ? { key: "oversight.write.limitedFor", values: { time: clock(failure.retryAfterSeconds) } }
        : { key: "oversight.settings.error.resource_exhausted" };
    case "offline":
      return { key: "oversight.write.offline" };
    case "person":
      return { key: "oversight.person.refused" };
    case "fields":
      return { key: "oversight.settings.error.invalid_argument" };
    case "other":
      return { key: "oversight.settings.error.generic" };
  }
}

/**
 * The failures every screen says the same way and no screen has a better sentence for: the whole app
 * announces them (`FailureHost`), and the screen's own toast for the same failure stays quiet.
 *
 *   offline        nothing was sent
 *   limited        wait and press again
 *   not_available  a plain "Not available"
 *   step_up        the step-up sheet opens by itself: no toast says anything
 *   second_factor  the same sheet
 */
export function isAnnouncedEverywhere(failure: WriteFailure | null): boolean {
  return (
    failure !== null &&
    (failure.kind === "offline" ||
      failure.kind === "limited" ||
      failure.kind === "not_available" ||
      failure.kind === "step_up" ||
      failure.kind === "second_factor")
  );
}
