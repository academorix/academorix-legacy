/*
 * One submit at a time (ACA-2432). A six-digit field submits twice when the last digit lands:
 * its `onComplete`, and the form's Enter / button, both in the same render, where a `busy` state
 * still reads "not busy". A code is single-use on the server, so the second answer was a wrong-
 * code line after a sign-in that worked. Components keep one guard in a ref; it is synchronous,
 * so the second call sees the first at once.
 */

export interface SubmitGuard {
  /** Whether a run is in flight now. */
  readonly busy: boolean;
  /**
   * Run `work` unless a run is in flight; `undefined` (and `work` never called) when one is.
   * The guard is released when `work` settles, whether it resolved or threw (the error passes on).
   */
  run<T>(work: () => Promise<T>): Promise<T | undefined>;
}

export function createSubmitGuard(): SubmitGuard {
  let busy = false;
  return {
    get busy() {
      return busy;
    },
    async run(work) {
      if (busy) return undefined;
      busy = true;
      try {
        return await work();
      } finally {
        busy = false;
      }
    },
  };
}
