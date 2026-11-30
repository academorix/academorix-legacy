/*
 * The editor's flush: send what is drawn to the server until the server has it, one save at a time. Pure (the model type
 * is a parameter, the saving is passed in) so the rules are tested with promises, not a page.
 *
 *  - Callers that arrive while a save is running wait for it and then look again; two of them never start a save on the
 *    same draft version (that made the server answer "changed elsewhere" to a single person).
 *  - An open conflict, a failed save, or nothing left to send ends the flush; a draft that keeps changing is sent up to
 *    `MAX_ROUNDS` times, then the answer says whether the server has the latest.
 */

export const MAX_ROUNDS = 4;

export interface FlushDeps<M> {
  /** A conflict with the server's draft is open: nothing is sent until it is resolved. */
  conflict(): boolean;
  /** The model being drawn now; null before the venue is started. */
  present(): M | null;
  /** The model the server last accepted. */
  saved(): M | null;
  /** Send one model; true when the server took it. */
  save(model: M): Promise<boolean>;
}

export function createFlusher<M>(deps: FlushDeps<M>): () => Promise<boolean> {
  let inFlight: Promise<boolean> | null = null;
  return async function flush(): Promise<boolean> {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      // a loop, not an if: every caller that waited re-checks, so two never start a save on one version
      // oxlint-disable-next-line no-unmodified-loop-condition -- `inFlight` is reassigned by the save that is awaited, so the loop does end
      while (inFlight) await inFlight;
      if (deps.conflict()) return false;
      const present = deps.present();
      if (present === null || present === deps.saved()) return true;
      const run = deps.save(present);
      inFlight = run;
      let ok = false;
      try {
        ok = await run;
      } finally {
        if (inFlight === run) inFlight = null;
      }
      if (!ok) return false;
    }
    return deps.present() === deps.saved();
  };
}
