/*
 * Undoing a half-made Boost advert on Meta (ACA-1521, ACA-2630). Pure: the caller hands the Graph
 * delete. A launch makes a campaign, an ad set, a creative and an ad, in that order; when a step
 * fails (or the launch was stopped) everything already made is deleted, newest first, so a child is
 * never left behind its parent and nothing half-made can spend. A creative lives in the ad account,
 * not under the campaign, so deleting the campaign alone would leave it. Every delete is tried: one
 * that Meta refuses never stops the rest.
 */

/** What a Boost launch makes on Meta, in the order it makes them. */
export type MetaMadeKind = "campaign" | "adset" | "adcreative" | "ad";

/** One object a launch made on Meta. */
export interface MetaMade {
  /** Which step made it. */
  kind: MetaMadeKind;
  /** Meta's id of the object. */
  id: string;
}

/**
 * Delete what a launch made, newest first (ad, creative, ad set, campaign), best effort.
 *
 * @param made - The objects in the order the launch made them.
 * @param remove - Deletes one object by id on Meta (a Graph `DELETE /{id}`); may throw or reject.
 * @returns The ids in the order a delete was asked for (every one, refused or not).
 */
export async function undoMetaMade(
  made: readonly MetaMade[],
  remove: (id: string) => Promise<unknown>,
): Promise<string[]> {
  const asked: string[] = [];
  for (const m of [...made].reverse()) {
    asked.push(m.id);
    try {
      await remove(m.id);
    } catch {
      // Best effort: the next object is still deleted.
    }
  }
  return asked;
}
